import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { isLaborTaxable, laborTaxCode, TAXED_KINDS } from "../_shared/salesTax.ts";
import { jobTaxAddress, JOB_TAX_ADDRESS_SOURCE } from "../_shared/jobTaxAddress.ts";

/**
 * The sales tax the poster will ACTUALLY be charged — from Stripe, not from us.
 *
 * WHY THIS EXISTS
 * ---------------
 * Checkout used to quote tax from our own `parish_tax_rates` table while
 * `create-payment` let Stripe Tax compute the real number via
 * `automatic_tax: { enabled: true }`. Two implementations of one figure, and
 * they diverged exactly as you would expect: `parish_tax_rates` spelled two
 * parishes "De Soto" and "La Salle" while the ZIP table spelled them "DeSoto"
 * and "LaSalle", so the lookup missed, the miss read as a rate of zero, and
 * seven ZIP codes were QUOTED $0 tax on a charge Stripe then taxed at 10%.
 *
 * A quote that disagrees with the charge is worse than no quote. Owner decision
 * 2026-08-23: show Stripe's number, and stop maintaining a second one.
 *
 * WHAT IT DOES NOT DO: create anything. `tax.calculations` is a pricing
 * preview — it does not hold funds, does not appear on a statement, and is not
 * the thing that charges anyone. `create-payment` still owns the actual charge
 * and still computes its own tax through `automatic_tax`, so this function
 * being wrong or unreachable cannot mis-bill a poster; it can only mis-QUOTE
 * one, which is the failure the client's fallback below is written for.
 *
 * TAX_BEHAVIOR is "exclusive" here for the same reason create-payment pins it:
 * tax is ADDED to the line, never carved out of it. Inclusive would quote a
 * total that does not match the charge, and on the labor line it would carve
 * Louisiana sales tax out of the helper's payout.
 */
const TAX_BEHAVIOR = "exclusive" as const;


serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Cost gate. `tax.calculations.create` below is a BILLED Stripe Tax call, and
  // this endpoint used to run `verify_jwt = false` with no in-function auth and
  // no rate limit — an anonymous curl loop was one billable Stripe object per
  // iteration, with nothing to revoke (EF-1/MS-5, hole hunt 2026-09-15). Two
  // guards close it:
  //
  //   1. Rate limit FIRST, so an unauthenticated flood is refused before we
  //      touch anything expensive. Keyed per-JWT-subject (narrow) and per-IP
  //      (wide) by the shared limiter.
  //   2. Require a real signed-in user. The ONLY caller is useStripeSalesTax,
  //      reached exclusively from the `/post-job` checkout step, which is behind
  //      <ProtectedRoute> — so there is no legitimate anonymous caller to
  //      preserve. (The config.toml note weighed only information disclosure and
  //      assumed a pre-session quote; the actual client is always authenticated,
  //      so requiring auth costs nothing and removes the anonymous cost vector
  //      entirely.)
  const rl = await checkRateLimit(req, {
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: "calculate-tax",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return errorResponse("Not authenticated", 401, corsHeaders);
  const supabaseAuth = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: authData, error: authError } = await getUserTwoStep(supabaseAuth, authHeader);
  if (authError || !authData?.user) {
    return errorResponse("Not authenticated", 401, corsHeaders);
  }
  // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
  // the table (that gate cannot see the caller behind a service-role write).
  const unconfirmedEmail = refuseUnconfirmedEmail(authData.user, corsHeaders);
  if (unconfirmedEmail) return unconfirmedEmail;

  try {
    const key = Deno.env.get("STRIPE_SECRET_KEY");
    if (!key) return errorResponse("Stripe is not configured", 503, corsHeaders);

    const { budget, category, zip, taxKind: rawTaxKind, urgent, serviceFee } = await req.json();
    // The poster's taxed-kind answer on Post a Job (Q2083, owner Option 1);
    // anything but a known kind reads as none.
    const taxKind = typeof rawTaxKind === "string" && TAXED_KINDS.has(rawTaxKind) ? rawTaxKind : null;

    const budgetCents = Math.round(Number(budget || 0) * 100);
    if (!Number.isFinite(budgetCents) || budgetCents <= 0) {
      return errorResponse("A positive budget is required", 400, corsHeaders);
    }
    // Q2083 (b): the same job-site address create-payment charges with, so
    // preview == charge; a ZIP outside Louisiana has no honest answer either.
    const taxAddress = jobTaxAddress(zip);
    if (!taxAddress) {
      // No address, no jurisdiction, no honest answer. The client shows
      // "calculated at payment" rather than inventing one.
      return jsonResponse({ taxCents: null, reason: "no_address" }, 200, corsHeaders);
    }

    // JOB-094 (audit 12-03): the SAME lines create-payment's figureJobSiteTax
    // prices, each with the labor's code: the labor, the urgent bonus (Q1843,
    // owner 10-21: taxed like labor) and a poster-fee job's service fee. Each is
    // its own line so Stripe rounds the preview exactly as it rounds the charge.
    // The setup fee is never taxed and is never sent.
    const lineCents = (v: unknown) => {
      const c = Math.round(Number(v || 0) * 100);
      return Number.isFinite(c) && c > 0 ? c : 0;
    };
    const urgentCents = lineCents(urgent);
    const serviceFeeCents = lineCents(serviceFee);
    if (!isLaborTaxable(category, taxKind)) {
      return jsonResponse({ taxCents: 0, exempt: true }, 200, corsHeaders);
    }

    const stripe = new Stripe(key, { apiVersion: "2025-08-27.basil" });

    const calculation = await stripe.tax.calculations.create({
      currency: "usd",
      // JOB-094: figureJobSiteTax's lines, in its order, with its references.
      line_items: [
        {
          amount: budgetCents,
          reference: "labor",
          tax_behavior: TAX_BEHAVIOR,
          // Same code create-payment assigns the labor line, so the preview and
          // the charge are computed from identical inputs.
          tax_code: laborTaxCode(category, taxKind),
        },
        ...(urgentCents > 0 ? [{ amount: urgentCents, reference: "urgent_bonus", tax_behavior: TAX_BEHAVIOR, tax_code: laborTaxCode(category, taxKind) }] : []),
        ...(serviceFeeCents > 0 ? [{ amount: serviceFeeCents, reference: "service_fee", tax_behavior: TAX_BEHAVIOR, tax_code: laborTaxCode(category, taxKind) }] : []),
      ],
      customer_details: { address: taxAddress, address_source: JOB_TAX_ADDRESS_SOURCE },
      // Required for the `jurisdiction` field below to exist at all — see the
      // note there. Sub-list expansion, not a second API call.
      expand: ["line_items"],
    });

    return jsonResponse(
      {
        taxCents: calculation.tax_amount_exclusive,
        totalCents: calculation.amount_total,
        // Surfaced so the UI can name the jurisdiction it is quoting, the way
        // the old copy named the parish. CheckoutStep renders it as
        // "Sales tax (St. Tammany Parish)" when present.
        //
        // It read `calculation.tax_breakdown[0].jurisdiction` and was therefore
        // ALWAYS null: on a Tax Calculation the top-level `tax_breakdown[]`
        // entries carry only `amount`, `inclusive`, `taxable_amount`,
        // `taxability_reason` and `tax_rate_details`. `jurisdiction` (with the
        // human-readable `display_name`) exists only on the LINE ITEM
        // breakdown, which in turn is only returned when `line_items` is
        // expanded on the request above. `?.` swallowed both misses, so the
        // parish label silently never rendered and no error was ever logged.
        jurisdiction:
          calculation.line_items?.data?.[0]?.tax_breakdown?.[0]?.jurisdiction?.display_name ??
            null,
      },
      200,
      corsHeaders,
    );
  } catch (err) {
    // A failed PREVIEW must never block posting a job. The client treats any
    // non-200 as "unknown" and falls back to "+ tax, calculated at payment".
    console.error("calculate-tax:", err);
    return errorResponse("Could not calculate tax", 500, corsHeaders);
  }
});

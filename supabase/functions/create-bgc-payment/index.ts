import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { getAppUrl, buildRedirectUrl, isNativeRequest } from "../_shared/appUrl.ts";
import { NONTAXABLE_TAX_CODE } from "../_shared/salesTax.ts";
import { BGC_FEE_CENTS } from "../_shared/productPrices.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { withWalletCustomer, StripeCustomerUnavailable } from "../_shared/stripeCustomer.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

/**
 * The purchase is OFF while the screening provider has no accounts.
 *
 * This function charges LIVE MONEY. Its counterpart, `verification-webhook`,
 * 401s without CHECKR_WEBHOOK_SECRET / CERTIFICIAL_WEBHOOK_SECRET — so a
 * helper can be charged for a check whose RESULT can never be recorded, and
 * they sit at "in progress" forever with no badge and no refund path.
 *
 * This is the ENFORCEMENT point, not the card in the app. The card hides the
 * button (BackgroundCheckCard), but an edge function is callable directly with
 * any signed-in token, so hiding a button stops nobody who has already seen
 * the endpoint. Flip both to `true` together when the provider accounts exist.
 *
 * The rest of the function is untouched: pricing, Stripe session, metadata and
 * the success path all stay, so this is a switch, not a removal.
 *
 * NOTE: `verification-webhook` ALSO serves Stripe Identity via
 * STRIPE_IDV_WEBHOOK_SECRET, which works and is unaffected. Nothing here
 * touches the IDV path.
 */
const BGC_PURCHASE_ENABLED = false;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (!BGC_PURCHASE_ENABLED) {
    // 503, not 403: this is "temporarily unavailable", which is exactly what
    // it is, and it is the status a client should never treat as the user's
    // fault. The message is the one the helper reads.
    return new Response(
      JSON.stringify({
        error: "Background checks are paused right now — we're switching screening providers. Nothing has been charged.",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 503 },
    );
  }

  // Same Stripe-cost + abuse logic as create-boost-payment.
  const rl = await checkRateLimit(req, {
    windowMs: 60_000,
    maxRequests: 5,
    keyPrefix: "create-bgc-payment",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
  );

  // Expected, user-facing failures must return their own status + message so
  // the client can show the real reason instead of a generic non-2xx error.
  const fail = (status: number, message: string) =>
    new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status,
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return fail(401, "Please sign in to start a background check.");
    const token = authHeader.replace("Bearer ", "");
    const { data, error: authErr } = await getUserTwoStep(supabaseClient, token);
    if (authErr) console.error("[create-bgc-payment] auth.getUser error:", authErr.message);
    const user = data.user;
    // Native callers ask for a return URL the app can intercept; absent/false
    // keeps the plain web URL, so an older client is unaffected.
    const isNative = isNativeRequest(await req.json().catch(() => ({})));
    if (!user?.email) return fail(401, "Your session expired — sign in again to continue.");
    // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
    // the table (that gate cannot see the caller behind a service-role write).
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
    );

    // Don't let a helper pay twice. Block if a check is already in progress or
    // already passed.
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("background_check_status")
      .eq("user_id", user.id)
      .maybeSingle();

    // A dropped error here defaults bgcStatus to "none" and lets the checkout
    // proceed even when the user may be "pending" or "verified" — bypassing the
    // duplicate-payment guards below on a transient DB read failure.
    if (profileErr) {
      return fail(500, "Could not verify your account status. Please try again in a moment.");
    }
    const bgcStatus = (profile?.background_check_status ?? "none") as string;
    if (bgcStatus === "pending") {
      return fail(409, "Your background check is already in progress.");
    }
    if (bgcStatus === "verified") {
      return fail(409, "You're already background-checked.");
    }

    // Stripe mode (owner 2026-10-12): a test account pays on the TEST key, everyone
    // else on the live key; decided from the caller's own row, never the body.
    const stripeMode = await stripeModeForParties(supabaseAdmin, [user.id]);
    const stripe = new Stripe(stripeSecretKeyFor(stripeMode), {
      apiVersion: "2025-08-27.basil",
    });

    // One wallet (Q2139, owner 2026-10-18 "verify ONCE, use EVERYWHERE"): the member's
    // one Stripe customer for this mode (_shared/stripeCustomer.ts), never a customer
    // found by email (an address can belong to someone else's old customer).

    const session = await withWalletCustomer(supabaseAdmin, stripe, user, stripeMode, (customerId, walletRetry) => stripe.checkout.sessions.create({
      customer: customerId,
      // automatic_tax needs a tax location. An existing Stripe Customer with no
      // address made Stripe refuse the session (customer_tax_location_invalid,
      // proved on create-pro-checkout 2026-09-06), so save the one Checkout
      // collects (ME-043).
      customer_update: { address: "auto" as const },
      // Q2084 (owner: never eat a fee): card only (Apple Pay and Google Pay ride on
      // card), never the account default list (Klarna, Afterpay, Affirm, Cash App,
      // Amazon Pay cost more than the card fee covers), and dollars only.
      payment_method_types: ["card"],
      adaptive_pricing: { enabled: false },
      line_items: [{
        price_data: {
          currency: "usd",
          tax_behavior: "exclusive",
          product_data: {
            name: "Background check verification",
            description:
              "One-time background screening to earn your Background-Checked badge on Helpr.",
            // Platform service — not subject to LA sales tax.
            tax_code: NONTAXABLE_TAX_CODE,
          },
          unit_amount: BGC_FEE_CENTS,
        },
        quantity: 1,
      }],
      mode: "payment",
      automatic_tax: { enabled: true },
      payment_intent_data: {
        metadata: {
          kind: "background_check",
          user_id: user.id,
        },
      },
      success_url: buildRedirectUrl(`/profile?bgc=success`, isNative),
      cancel_url: buildRedirectUrl(`/profile?bgc=cancelled`, isNative),
      metadata: {
        kind: "background_check",
        user_id: user.id,
      },
    }, {
      // v2: the wallet customer and payment methods changed the request (Q2084).
      idempotencyKey: `bgc:v2:${user.id}${walletRetry ? ":new-wallet" : ""}`,
    }), { adoptTagged: true });

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    if (error instanceof StripeCustomerUnavailable) {
      console.error(`[create-bgc-payment] ${error.message}`);
      return fail(503, "Something went wrong starting your background check. Please try again.");
    }
    console.error("[create-bgc-payment] error:", error);
    return fail(500, "Something went wrong starting your background check. Please try again.");
  }
});

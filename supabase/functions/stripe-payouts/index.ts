import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { isUnusableConnectAccountError } from "../_shared/stripeAccountUsable.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { isPayoutId, payoutDetail } from "./payoutDetail.ts";

interface PayoutSummary {
  connected: boolean;
  payouts_enabled: boolean;
  available: { amount: number; currency: string }[];
  pending: { amount: number; currency: string }[];
  instant_available?: { amount: number; currency: string }[];
  payouts: PayoutRow[];
  /** FTUD-273: Stripe has older payouts than this page; ask again with `payouts_after` = the last id. */
  payouts_has_more?: boolean;
}

interface PayoutRow {
  id: string;
  amount: number;
  currency: string;
  status: string;
  arrival_date: number;
  method: string;
  created: number;
  description: string | null;
}

/** One page of payouts (Stripe's page size); FTUD-273's "Show older payouts" asks for the next one. */
const PAYOUT_PAGE = 20;

/**
 * FTU-1339: the tax CSV and the 1099-K year-to-date total were built from the last 20 payouts (about a month on a
 * daily schedule), so "Total Net Payouts" for a tax year left out everything older. `{ payouts_year: 2026 }` reads
 * every payout of the caller's own account that arrives in that year, Stripe's largest page at a time. The range
 * reaches a day past each end (Stripe stamps arrival_date at midnight UTC; the client files each payout under that
 * UTC day's year, src/lib/bankDays.ts) and the client keeps only that year. YEAR_PAGE_CAP pages of 100 is far past a year of daily
 * payouts; a year that does not end inside it answers complete: false, and the client refuses to call it a total.
 */
const YEAR_PAGE = 100;
const YEAR_PAGE_CAP = 20;
const FIRST_PAYOUT_YEAR = 2024;

const payoutRow = (p: Stripe.Payout): PayoutRow => ({
  id: p.id,
  amount: p.amount,
  currency: p.currency,
  status: p.status,
  arrival_date: p.arrival_date,
  method: p.method,
  created: p.created,
  description: p.description,
});

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? ""
    );
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? ""
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing Authorization header" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await getUserTwoStep(supabaseClient, token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401,
      });
    }
    const user = userData.user;
    // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
    // the table (that gate cannot see the caller behind a service-role write).
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    // Board 177: `{ payout_id }` asks for ONE payout's lines (payoutDetail.ts).
    // Only the id comes from the body; the account it is read on is the
    // caller's own, from their profile row below.
    const body = await req.json().catch(() => ({})) as { payout_id?: unknown; payouts_after?: unknown };
    const wantsDetail = body && typeof body === "object" && "payout_id" in body;
    // FTUD-273 (first-time-user audit 12-11): history stopped at 20. `{ payouts_after: "po_..." }` asks for the next
    // page of the caller's OWN payouts, older than that one (Stripe's starting_after, on the caller's account only).
    const wantsOlder = !wantsDetail && body && typeof body === "object" && "payouts_after" in body;
    const payoutsAfter = wantsOlder ? body.payouts_after : null;
    if (wantsOlder && !isPayoutId(payoutsAfter)) {
      return new Response(JSON.stringify({ error: "That payout couldn't be found." }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400,
      });
    }
    // FTU-1339: `{ payouts_year: <year> }` asks for every payout of the caller's own account in that year.
    const wantsYear = !wantsDetail && !wantsOlder && body && typeof body === "object" && "payouts_year" in body;
    const payoutsYear = wantsYear ? Number((body as { payouts_year?: unknown }).payouts_year) : NaN;
    if (wantsYear && !(Number.isInteger(payoutsYear) && payoutsYear >= FIRST_PAYOUT_YEAR && payoutsYear <= new Date().getUTCFullYear() + 1)) {
      return new Response(JSON.stringify({ error: "Pick a year to export." }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400,
      });
    }
    const payoutId = wantsDetail ? body.payout_id : null;
    if (wantsDetail) {
      if (!isPayoutId(payoutId)) {
        return new Response(JSON.stringify({ error: "That payout couldn't be found." }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400,
        });
      }
    }

    // Look up Stripe Connect account from profile.
    // maybeSingle: zero rows → { data: null, error: null } (valid "not connected"
    // state); only a real DB failure sets error. This keeps the profileErr guard
    // from firing on expected missing-profile cases while still catching transient
    // read failures.
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("stripe_account_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileErr) {
      console.error("[stripe-payouts] profile read failed:", profileErr);
      return new Response(
        JSON.stringify({ error: "Could not load your payout account right now. Please try again in a moment." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 },
      );
    }
    const accountId = profile?.stripe_account_id;

    const empty: PayoutSummary = {
      connected: false,
      payouts_enabled: false,
      available: [],
      pending: [],
      payouts: [],
    };

    if (!accountId) {
      if (wantsDetail) {
        return new Response(JSON.stringify({ error: "That payout couldn't be found." }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 404,
        });
      }
      if (wantsOlder) {
        return new Response(JSON.stringify({ payouts: [], has_more: false }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (wantsYear) {
        return new Response(JSON.stringify({ year: payoutsYear, payouts: [], complete: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify(empty), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Stripe mode (owner 2026-10-12): a test account runs on the TEST key, everyone
    // else on the live key; decided from the caller's own row, never the body.
    // "read": this function only reads the account, its balance and payouts, so
    // a test-looking account still sees its own earnings (owner Q4, 2026-10-25).
    const stripe = new Stripe(stripeSecretKeyFor(await stripeModeForParties(supabaseAdmin, [user.id], { kind: "read" })), {
      apiVersion: "2025-08-27.basil",
    });

    if (wantsDetail && isPayoutId(payoutId)) {
      try {
        const detail = await payoutDetail(stripe, supabaseAdmin, user.id, accountId, payoutId);
        return new Response(JSON.stringify(detail), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200,
        });
      } catch (detailErr) {
        // A payout that is not on this account (resource_missing), or an
        // account Stripe will not serve, is "not found" to the caller, not an
        // outage. The shared classifier decides, so a live object read with a
        // test key stays a misconfiguration (rethrown, a 500), never a quiet 404.
        if (isUnusableConnectAccountError(detailErr)) {
          console.warn(`[stripe-payouts] payout ${payoutId} not readable on ${user.id}'s account:`, detailErr instanceof Error ? detailErr.message : detailErr);
          return new Response(JSON.stringify({ error: "That payout couldn't be found." }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 404,
          });
        }
        throw detailErr;
      }
    }

    if (wantsOlder && isPayoutId(payoutsAfter)) {
      try {
        const page = await stripe.payouts.list({ limit: PAYOUT_PAGE, starting_after: payoutsAfter }, { stripeAccount: accountId });
        return new Response(JSON.stringify({ payouts: page.data.map(payoutRow), has_more: !!page.has_more }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200,
        });
      } catch (olderErr) {
        // A payout id that is not on this account, or an account Stripe will not serve: nothing older to show.
        if (isUnusableConnectAccountError(olderErr)) {
          console.warn(`[stripe-payouts] older payouts after ${payoutsAfter} not readable on ${user.id}'s account:`, olderErr instanceof Error ? olderErr.message : olderErr);
          return new Response(JSON.stringify({ error: "That payout couldn't be found." }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 404,
          });
        }
        throw olderErr;
      }
    }

    if (wantsYear) {
      const gte = Date.UTC(payoutsYear, 0, 1) / 1000 - 86_400;
      const lt = Date.UTC(payoutsYear + 1, 0, 1) / 1000 + 86_400;
      const rows: PayoutRow[] = [];
      let after: string | undefined;
      let complete = false;
      try {
        for (let i = 0; i < YEAR_PAGE_CAP; i++) {
          const page = await stripe.payouts.list(
            { limit: YEAR_PAGE, arrival_date: { gte, lt }, ...(after ? { starting_after: after } : {}) },
            { stripeAccount: accountId },
          );
          rows.push(...page.data.map(payoutRow));
          if (!page.has_more || page.data.length === 0) {
            complete = true;
            break;
          }
          after = page.data[page.data.length - 1].id;
        }
      } catch (yearErr) {
        // An account Stripe will not serve has no payouts to export: the true answer, not an outage.
        if (!isUnusableConnectAccountError(yearErr)) throw yearErr;
        console.warn(`[stripe-payouts] ${user.id}'s payouts for ${payoutsYear} not readable:`, yearErr instanceof Error ? yearErr.message : yearErr);
        return new Response(JSON.stringify({ year: payoutsYear, payouts: [], complete: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200,
        });
      }
      return new Response(JSON.stringify({ year: payoutsYear, payouts: rows, complete }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200,
      });
    }

    // Fetch account status, balance and recent payouts in parallel.
    //
    // An account Stripe will not serve at all (deleted, or created in the other
    // Stripe mode — a sandbox acct_ under the live key) is NOT connected, and
    // saying so is the true answer, not an outage: it answered 500 on every
    // Earnings load for the shared E2E accounts after the live switch (#1582).
    // This function only reads; stripe-connect clears the stale id on the
    // user's next payout-setup call. Any other Stripe failure still 500s.
    let fetched;
    try {
      fetched = await Promise.all([
        stripe.accounts.retrieve(accountId),
        stripe.balance.retrieve({ stripeAccount: accountId }),
        stripe.payouts.list({ limit: PAYOUT_PAGE }, { stripeAccount: accountId }),
      ]);
    } catch (stripeErr) {
      if (!isUnusableConnectAccountError(stripeErr)) throw stripeErr;
      console.warn(
        `[stripe-payouts] ${user.id}'s stripe_account_id is unusable, answering not-connected:`,
        stripeErr instanceof Error ? stripeErr.message : stripeErr,
      );
      return new Response(JSON.stringify(empty), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const [account, balance, payoutsList] = fetched;

    const result: PayoutSummary = {
      connected: true,
      payouts_enabled: !!account.payouts_enabled,
      available: balance.available.map((b) => ({ amount: b.amount, currency: b.currency })),
      pending: balance.pending.map((b) => ({ amount: b.amount, currency: b.currency })),
      instant_available: balance.instant_available?.map((b) => ({ amount: b.amount, currency: b.currency })),
      payouts: payoutsList.data.map(payoutRow),
      payouts_has_more: !!payoutsList.has_more,
    };

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (err) {
    if (err instanceof StripeModeRefused) return stripeModeRefusedResponse(err, corsHeaders);
    // Log the detail; never echo it. The raw Stripe / PostgREST message carries
    // integration and schema detail the caller has no use for (EF-5 class, Q859 (4)).
    console.error("[stripe-payouts] error:", err instanceof Error ? err.message : err);
    return new Response(JSON.stringify({ error: "We couldn't load your earnings right now. Please try again." }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});

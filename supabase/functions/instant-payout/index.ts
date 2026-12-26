// BANK ONLY (owner 2026-12-11): every payout goes to the member's bank, on the
// standard schedule. Nobody can cash out early, on any plan, so this function
// creates no payout and takes no fee. It stays deployed for two reasons:
//   1. an old app build can still call it ("quote" when its cash-out dialog opens,
//      "execute" on the press). Both get the sentence below, in the { error, code }
//      shape that dialog already shows;
//   2. a fee owed back from a past attempt is still returned here (and by the
//      hourly process-scheduled-payouts run), on the same path as before.
// The standard payout (release-payout, process-scheduled-payouts, then Stripe's own
// daily payout to the bank) never came through here and is unchanged.
import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { publicErrorMessage, PublicError } from "../_shared/publicError.ts";
import { checkIdentityHold, checkPayoutHold, IDENTITY_HOLD_MESSAGE, PAYOUT_HELD_CODE } from "../_shared/payoutHold.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { settleUnreturnedInstantFees } from "../_shared/instantPayoutFeeReturn.ts";

/** What every caller reads now, a quote and a cash-out alike. */
const BANK_ONLY_MESSAGE = "Payouts go to your bank now. They take a few business days.";
/** The same, while the fee from a past attempt has not gone back yet. */
const BANK_ONLY_FEE_OWED_MESSAGE = `${BANK_ONLY_MESSAGE} The fee from your last instant payout is on its way back to you.`;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Each call can ask Stripe about a fee still owed back, so it keeps its limit.
  const rl = await checkRateLimit(req, {
    windowMs: 60_000,
    maxRequests: 10,
    keyPrefix: "instant-payout",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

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

    // Look up helper's Stripe Connect account
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("stripe_account_id")
      .eq("user_id", user.id)
      .maybeSingle();

    // Distinguish a transient read failure from a genuine no-account state —
    // otherwise a blip throws "set up your payout account" and misleads a
    // helper who already onboarded into re-doing Connect onboarding.
    if (profileErr) {
      throw new PublicError("Could not load your payout account right now. Please try again in a moment.");
    }
    if (!profile?.stripe_account_id) {
      return new Response(JSON.stringify({ error: "No payout account connected. Add your bank first." }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400,
      });
    }

    // Stripe mode (owner 2026-10-12): a test account runs on the TEST key, everyone
    // else on the live key; decided from the caller's own row, never the body.
    // Made once, and only when needed. A test account's alerts are seed alerts
    // (review of 9c498193ff #4): the digest, never the owner's phone.
    let client: { stripe: Stripe; seed: boolean } | null = null;
    const stripeFor = async () => {
      if (!client) {
        const mode = await stripeModeForParties(supabaseAdmin, [user.id]);
        client = { stripe: new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" }), seed: mode === "test" };
      }
      return client;
    };

    // Jobs audit 54a: a fee from a past attempt that ended without a payout goes
    // back first, whatever the answer below is: it is the Helpr's own money. A
    // repeat is safe (fixed key per attempt), and settle catches per row.
    const unsettled = await settleUnreturnedInstantFees(stripeFor, supabaseAdmin, user.id, profile.stripe_account_id);

    // A held account reads why it is held, not that its money is on the way.
    // Fails closed on an unreadable hold.
    const hold = await checkPayoutHold(supabaseAdmin, user.id);
    if (hold.kind === "error") {
      throw new PublicError("Could not load your payout account right now. Please try again in a moment.");
    }
    if (hold.kind === "held") {
      return new Response(JSON.stringify({ error: "Your payouts are on hold while we review your account. Contact support if you have questions.", code: PAYOUT_HELD_CODE }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 409,
      });
    }

    // The same for a payout that waits on an ID check (owner 2026-10-30).
    const idHold = await checkIdentityHold(supabaseAdmin, user.id);
    if (idHold.kind === "error") {
      throw new PublicError("Could not load your payout account right now. Please try again in a moment.");
    }
    if (idHold.kind === "waits") {
      return new Response(JSON.stringify({ error: IDENTITY_HOLD_MESSAGE, code: PAYOUT_HELD_CODE }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 409,
      });
    }

    // Every call, "quote", "execute" or anything else: no balance is read, no row
    // is written, nothing is charged. `can_retry: false` keeps "Try again" off.
    return new Response(
      JSON.stringify({
        // feeCents 0 is an unreadable row (settle fails closed), not a known fee.
        error: unsettled.kind === "owed" && unsettled.feeCents > 0 ? BANK_ONLY_FEE_OWED_MESSAGE : BANK_ONLY_MESSAGE,
        code: "instant_payout_off",
        can_retry: false,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 403 },
    );
  } catch (err) {
    if (err instanceof StripeModeRefused) return stripeModeRefusedResponse(err, corsHeaders);
    console.error("[instant-payout] error:", err instanceof Error ? err.message : String(err));
    return new Response(JSON.stringify({ error: publicErrorMessage(err, "We couldn't load this right now. Please try again later.") }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});

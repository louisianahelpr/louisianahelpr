// OWN-8 (owner 2026-12-11): a member sends their Stripe balance to their bank.
// Free at $100 or more; under $100 it costs $2.25, or they wait until it reaches
// $100 (the hourly sweep then sends it free). Same for Helprs and Declutter sellers.
// Behind the `bank_transfer_fee` switch, OFF until the owner approves the Terms.
//
//   { action: "quote" }                     -> what a send would move, cost and deliver now
//   { action: "send", gross_cents: <int> }  -> sends it, only if the live balance is still
//                                              exactly the gross the member confirmed
//
// The money path, and why a fee is never taken twice or kept on a failed send, is
// in _shared/bankTransferSend.ts.
import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { refuseStaleTerms } from "../_shared/requireCurrentTerms.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { publicErrorMessage, PublicError } from "../_shared/publicError.ts";
import { checkIdentityHold, checkPayoutHold, IDENTITY_HOLD_MESSAGE, PAYOUT_HELD_CODE } from "../_shared/payoutHold.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { settleUnreturnedInstantFees } from "../_shared/instantPayoutFeeReturn.ts";
import { featureEnabledForUser } from "../_shared/featureSwitch.ts";
import { BANK_TRANSFER_FEE_SWITCH, quoteBankTransfer } from "../_shared/bankTransferFee.ts";
import { availableUsdCents, sendToBank, type SendOutcome } from "../_shared/bankTransferSend.ts";

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });

/** The words a refused send reads, by code. The app shows its own EN/ES words for each code. */
const REFUSAL: Record<Exclude<SendOutcome, { ok: true }>["code"], string> = {
  nothing_to_send: "There's nothing in your balance to send yet.",
  too_small: "Your balance is too small to send with the $2.25 fee. It goes to your bank once it reaches $100.",
  not_free: "This transfer has a fee.",
  balance_changed: "Your balance just changed. Check the new amount before you send it.",
  already_sending: "A transfer to your bank is already on its way.",
  fee_unresolved: "A fee from an earlier transfer is on its way back to you. Try again in an hour.",
  payouts_not_enabled: "Your payout account isn't ready to receive money yet. Finish setting it up in You › Money.",
  account_unusable: "Your payout account needs to be set up again in You › Money. Nothing was moved.",
  held: "Your payouts are on hold while we review your account. Contact support if you have questions.",
  send_failed: "Your transfer didn't go through. Nothing was sent.",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 10, keyPrefix: "send-to-bank" });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  try {
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
    );
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing Authorization header" }, 401);
    const { data: userData, error: userErr } = await getUserTwoStep(supabaseClient, authHeader);
    if (userErr || !userData?.user) return json({ error: "Not authenticated" }, 401);
    const user = userData.user;
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    // OFF until the owner approves the Terms: nothing here runs for a member the switch is off for.
    if (!(await featureEnabledForUser(supabaseAdmin, BANK_TRANSFER_FEE_SWITCH, user))) {
      return json({ error: "Your pay goes to your bank on its own.", code: "bank_transfer_off" }, 403);
    }

    let body: { action?: unknown; gross_cents?: unknown } = {};
    try {
      body = await req.json();
    } catch {
      // An empty or unreadable body is a quote, which moves nothing.
    }
    const action = body.action === "send" ? "send" : "quote";

    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("stripe_account_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (profileErr) throw new PublicError("Could not load your payout account right now. Please try again in a moment.");
    if (!profile?.stripe_account_id) {
      return json({ error: "No payout account connected. Add your bank first.", code: "no_account" }, 400);
    }

    let client: { stripe: Stripe; seed: boolean } | null = null;
    const stripeFor = async () => {
      if (!client) {
        const mode = await stripeModeForParties(supabaseAdmin, [user.id]);
        client = { stripe: new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" }), seed: mode === "test" };
      }
      return client;
    };

    // A fee owed back from an earlier attempt goes back first; while one stays
    // owed, no new transfer starts (the table refuses it too).
    const unsettled = await settleUnreturnedInstantFees(stripeFor, supabaseAdmin, user.id, profile.stripe_account_id);
    if (unsettled.kind === "owed") return json({ error: REFUSAL.fee_unresolved, code: "fee_unresolved" }, 409);

    const hold = await checkPayoutHold(supabaseAdmin, user.id);
    if (hold.kind === "error") throw new PublicError("Could not load your payout account right now. Please try again in a moment.");
    if (hold.kind === "held") {
      return json({ error: "Your payouts are on hold while we review your account. Contact support if you have questions.", code: PAYOUT_HELD_CODE }, 409);
    }
    const idHold = await checkIdentityHold(supabaseAdmin, user.id);
    if (idHold.kind === "error") throw new PublicError("Could not load your payout account right now. Please try again in a moment.");
    if (idHold.kind === "waits") return json({ error: IDENTITY_HOLD_MESSAGE, code: PAYOUT_HELD_CODE }, 409);

    const { stripe, seed } = await stripeFor();

    if (action === "quote") {
      const available = await availableUsdCents(stripe, profile.stripe_account_id);
      if (available === null) return json({ error: REFUSAL.account_unusable, code: "account_unusable" }, 409);
      const q = quoteBankTransfer(available);
      return json({ gross_cents: q.grossCents, fee_cents: q.feeCents, net_cents: q.netCents, sendable: q.sendable, reason: q.reason }, 200);
    }

    // A send commits the member to a fee: the current Terms must be accepted.
    const staleTerms = await refuseStaleTerms(supabaseAdmin, user, corsHeaders);
    if (staleTerms) return staleTerms;

    const confirmed = typeof body.gross_cents === "number" && Number.isInteger(body.gross_cents) ? body.gross_cents : null;
    if (confirmed === null) return json({ error: REFUSAL.balance_changed, code: "balance_changed" }, 409);

    const out = await sendToBank({ stripe, db: supabaseAdmin, seed }, {
      helperId: user.id,
      stripeAccount: profile.stripe_account_id,
      confirmedGrossCents: confirmed,
      onlyIfFree: false,
    });
    if (out.ok) {
      return json({
        sent: true,
        payout_id: out.payoutId,
        gross_cents: out.quote.grossCents,
        fee_cents: out.quote.feeCents,
        net_cents: out.quote.netCents,
        arrival_date: out.arrivalDate,
      }, 200);
    }
    // A failed send says where the fee is: back already, on its way back, or the
    // payout went after all (Stripe holds it), so the fee was earned.
    const failedWords = out.code !== "send_failed" ? REFUSAL[out.code]
      : out.fee === "kept" ? "We couldn't confirm your transfer, but it looks like it's on its way. Check your balance before you send again."
      : out.fee === "pending" ? "Your transfer didn't go through. The $2.25 fee is on its way back to your balance."
      : out.fee === "returned" ? "Your transfer didn't go through. The $2.25 fee went back to your balance."
      : REFUSAL.send_failed;
    return json({
      error: failedWords,
      code: out.code,
      fee: out.fee ?? "none",
      gross_cents: out.quote?.grossCents ?? null,
      fee_cents: out.quote?.feeCents ?? null,
      net_cents: out.quote?.netCents ?? null,
    }, out.status);
  } catch (err) {
    if (err instanceof StripeModeRefused) return stripeModeRefusedResponse(err, corsHeaders);
    console.error("[send-to-bank] error:", caughtMessage(err));
    return json({ error: publicErrorMessage(err, "We couldn't send this right now. Nothing was moved. Please try again later.") }, 500);
  }
});

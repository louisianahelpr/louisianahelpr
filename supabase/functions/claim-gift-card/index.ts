// claim-gift-card: attach a directed gift card to the signed-in
// caller. The donor named a recipient by email and we mailed them a claim
// link carrying an opaque `claim_token`. When the recipient signs up / logs
// in and opens that link, the client calls this function to bind the credit
// to their account (`recipient_id`), after which only they can redeem it.
//
// Why an edge function (not a client write): the directed-gift migration
// revoked every client INSERT/UPDATE on gift_cards (a client UPDATE let a
// recipient inflate `amount` before redeeming = theft), so the ONLY writer
// is the service role. This function is that writer for the claim step.
//
// Body: { claim_token: string }
//    or { action: "resend", gift_id: string } (FTU-0680): the DONOR re-sends the claim email of a gift nobody has
//    claimed yet, at most once an hour. Same token, same address; nothing about the gift changes.
//
// Idempotent: a second click by the same user returns success, not an error.
// Security: a leaked token can't be claimed by a stranger — if the gift names
// a recipient_email, the caller's email must match it.

import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { sessionIdMode, stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused } from "../_shared/stripeMode.ts";
import { loadBanReviewUsers } from "../_shared/banReview.ts";
import { sendGiftCardEmail } from "../_shared/giftCardEmail.ts";
import { memberDisplayName } from "../_shared/memberDisplayName.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const json = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status,
    });

  // Throttle: claiming is cheap but token-guessing shouldn't be free.
  const rl = await checkRateLimit(req, {
    windowMs: 60_000,
    maxRequests: 10,
    keyPrefix: "claim-gift-card",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json(401, { error: "Please sign in to claim this gift." });

    const supabaseAnon = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
    );
    const token = authHeader.replace("Bearer ", "");
    const { data: userData } = await getUserTwoStep(supabaseAnon, token);
    const user = userData.user;
    if (!user?.id || !user.email) {
      return json(401, { error: "Your session expired — sign in again to claim this gift." });
    }
    // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
    // the table (that gate cannot see the caller behind a service-role write).
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    const body = await req.json().catch(() => ({}));

    // FTU-0680: the sender's own way to recover a lost claim email (it used to be an ops alert and a manual resend).
    if (body?.action === "resend") {
      const giftId = typeof body?.gift_id === "string" ? body.gift_id.trim() : "";
      if (!giftId) return json(400, { error: "This gift is missing its id." });
      const admin = createClient(
        Deno.env.get("SUPABASE_URL") ?? "",
        (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
      );
      const { data: g, error: gErr } = await admin
        .from("gift_cards")
        .select("id, donor_id, recipient_id, recipient_email, amount, status, payment_status, message, claim_token, expires_at, occasion, design_id")
        .eq("id", giftId)
        .maybeSingle();
      if (gErr) {
        console.error("[claim-gift-card] resend read failed:", gErr);
        return json(500, { error: "Couldn't look up this gift. Please try again." });
      }
      // Only the donor, and only a live, paid gift nobody has claimed: anything else has no email to resend.
      if (!g || g.donor_id !== user.id) return json(404, { error: "We couldn't find that gift." });
      if (g.recipient_id) return json(409, { error: "This gift was already claimed." });
      if (g.status !== "sent" || g.payment_status !== "paid" || !g.claim_token || !g.recipient_email) {
        return json(409, { error: "This gift can't be sent again." });
      }
      const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { data: recent, error: recentErr } = await admin
        .from("email_send_log")
        .select("id")
        .eq("template_name", "gift-card")
        .eq("recipient_email", g.recipient_email)
        .gte("created_at", hourAgo)
        .limit(1);
      if (recentErr) {
        console.error("[claim-gift-card] resend rate check failed:", recentErr);
        return json(500, { error: "Couldn't send it right now. Please try again." });
      }
      if ((recent?.length ?? 0) > 0) {
        return json(429, { error: "We sent it in the last hour. You can send it again after that." });
      }
      const { data: donor } = await admin.from("profiles").select("full_name").eq("user_id", user.id).maybeSingle();
      const sent = await sendGiftCardEmail(admin, {
        recipientEmail: g.recipient_email,
        donorName: memberDisplayName((donor as { full_name?: string | null } | null)?.full_name, "Someone"),
        amountCents: Math.round(Number(g.amount) * 100),
        message: g.message,
        claimToken: g.claim_token,
        expiresAt: g.expires_at,
        occasion: g.occasion,
        designId: g.design_id,
      });
      if (!sent) return json(500, { error: "Couldn't send it right now. Please try again." });
      return json(200, { ok: true, resent: true });
    }

    const claimToken = typeof body?.claim_token === "string" ? body.claim_token.trim() : "";
    if (!claimToken) return json(400, { error: "This claim link is missing its code." });

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
    );

    // Look up the gift by its token. A failed READ must fail closed — never
    // fall through to "invalid" and hide a transient outage as a bad link.
    const { data: credit, error: readErr } = await supabaseAdmin
      .from("gift_cards")
      .select("id, recipient_id, recipient_email, status, expires_at, payment_status, stripe_session_id")
      .eq("claim_token", claimToken)
      .maybeSingle();
    if (readErr) {
      console.error("[claim-gift-card] read failed:", readErr);
      return json(500, { error: "Couldn't look up this gift — please try again." });
    }
    if (!credit) {
      return json(404, { error: "This gift link is invalid or has already been used." });
    }

    // Already bound to this caller → idempotent success (double-clicked link).
    if (credit.recipient_id === user.id) {
      return json(200, { ok: true, credit_id: credit.id, already_claimed: true });
    }
    // Bound to a different account → refuse; it's not this caller's to take.
    if (credit.recipient_id) {
      return json(409, { error: "This gift has already been claimed by another account." });
    }

    // Check availability BEFORE identity so an expired/consumed link gives the
    // same answer no matter who opens it (an attacker cycling emails learns
    // nothing extra), and a genuinely expired gift always reads as expired.
    if (credit.status === "expired") {
      return json(410, { error: "This gift has expired." });
    }
    if (credit.status !== "sent" && credit.status !== "available") {
      return json(409, { error: "This gift is no longer available to claim." });
    }
    // The funding gate. `redeem_gift_card` has always refused anything that is
    // not 'paid', but CLAIMING did not check it at all — so a gift whose charge
    // was refunded or charged back (revoke_gift_card_for_refund sets
    // payment_status='refunded' and deliberately leaves `status` alone) could
    // still be bound to a recipient's account. They would then see a live-looking
    // credit in "Gifts sent to you" and only discover it was dead at checkout.
    // Same wording as the state gate above so a probe cannot tell the two apart.
    if (credit.payment_status !== "paid") {
      return json(409, { error: "This gift is no longer available to claim." });
    }
    if (credit.expires_at && new Date(credit.expires_at) < new Date()) {
      return json(410, { error: "This gift has expired." });
    }

    // Directed gift: the caller's email must match the named recipient so a
    // leaked token can't be redirected to a stranger's account. Fail CLOSED if
    // the gift names no recipient — a bearer-only token that anyone could claim
    // is never valid for a directed gift, so refuse rather than binding it to
    // whoever presents the token first.
    if (!credit.recipient_email) {
      console.error("[claim-gift-card] refusing token-only claim: gift has no recipient_email", { credit_id: credit.id });
      return json(403, { error: "This gift can't be claimed from this link. Please contact support." });
    }
    if (credit.recipient_email.toLowerCase() !== user.email.toLowerCase()) {
      // FTU-0662: a machine-readable code so the gift tab can say what to do (sign in with that address, or ask
      // the sender to send it to yours) instead of only a toast.
      return json(403, {
        error: "This gift was sent to a different email address. Sign in with that email to claim it.",
        code: "gift_email_mismatch",
      });
    }

    // Q1750: a gift paid on the Stripe TEST key is sandbox credit, so only a
    // test account may hold it. The checkout and the webhook already require a
    // test recipient; this holds the line for an unbound one (a later sign-up
    // with that email, or an account no longer enrolled). Fails closed.
    if (sessionIdMode(credit.stripe_session_id as string | null) === "test") {
      let callerMode: string;
      try {
        callerMode = await stripeModeForParties(supabaseAdmin, [user.id]);
      } catch (modeErr) {
        if (modeErr instanceof StripeModeRefused) return stripeModeRefusedResponse(modeErr, corsHeaders);
        throw modeErr;
      }
      if (callerMode !== "test") {
        return json(403, { error: "This gift can't be claimed from this account. Please contact support." });
      }
    }

    // Q1415 (c), owner 11-03 ("HOLD THOSE TOO"): an account under an open ban
    // settlement review claims no gift until the review is decided, like its
    // payouts. Fails closed: an unreadable review answers "try again".
    const review = await loadBanReviewUsers(supabaseAdmin, [user.id]);
    if (!review.ok) {
      console.error(`[claim-gift-card] ban review read failed for ${user.id}: ${review.message}`);
      return json(503, { error: "We couldn't check this account right now. Please try again." });
    }
    if (review.users.has(user.id)) {
      return json(409, { error: "This gift can be claimed once the review of your account is finished. It stays saved for you.", code: "account_under_review" });
    }

    // Atomic claim: bind recipient_id only if still unclaimed. The WHERE guard
    // makes two simultaneous claims resolve to exactly one winner — the loser
    // gets no row back and is re-checked below.
    const { data: claimed, error: claimErr } = await supabaseAdmin
      .from("gift_cards")
      .update({ recipient_id: user.id })
      .eq("id", credit.id)
      .is("recipient_id", null)
      .select("id")
      .maybeSingle();
    if (claimErr) {
      console.error("[claim-gift-card] claim update failed:", claimErr);
      return json(500, { error: "Couldn't claim this gift — please try again." });
    }
    if (!claimed) {
      // Lost a race between the read and the update. Re-read to report the
      // truth: if the winner was this same caller it's still a success.
      // Don't drop this error: on a failed re-read `after` is null and the
      // caller is told the gift "has already been claimed by another account"
      // — a confident, wrong answer about someone else taking their credit,
      // when in truth we simply couldn't check.
      const { data: after, error: afterError } = await supabaseAdmin
        .from("gift_cards")
        .select("recipient_id")
        .eq("id", credit.id)
        .maybeSingle();
      if (afterError) {
        console.error("[claim-gift-card] post-race re-read failed:", afterError.message);
        return json(500, { error: "We couldn't confirm the status of this gift. Please try again." });
      }
      if (after?.recipient_id === user.id) {
        return json(200, { ok: true, credit_id: credit.id, already_claimed: true });
      }
      return json(409, { error: "This gift has already been claimed by another account." });
    }

    return json(200, { ok: true, credit_id: credit.id, already_claimed: false });
  } catch (error) {
    console.error("[claim-gift-card] error:", error);
    return json(500, { error: "Something went wrong claiming your gift. Please try again." });
  }
});

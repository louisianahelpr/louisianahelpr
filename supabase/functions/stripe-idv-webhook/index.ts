import { serve } from "../_shared/buildStamp.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { idCheckDoneNext, idCheckDoneOffer } from "../_shared/idCheckDoneNext.ts";
import {
  describeUnverifiedDelivery,
  signatureFailureAlert,
  stripeKeyMode,
  webhookRejectResponse,
} from "../_shared/stripeWebhookReject.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, stripe-signature",
};

/**
 * Stripe Identity's last_error when the member declined the consent step:
 * code `consent_declined` (docs.stripe.com/api/identity/verification_sessions/object,
 * last_error.code), reason "The user declined to grant consent to collect and
 * verify their data." The reason text is a fallback for a payload without the code.
 */
function consentDeclined(session: Stripe.Identity.VerificationSession): boolean {
  const err = session.last_error as { code?: string | null; reason?: string | null } | null | undefined;
  if (!err) return false;
  if (err.code === "consent_declined") return true;
  return /declined to grant consent/i.test(err.reason ?? "");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  const webhookSecret = Deno.env.get("STRIPE_IDV_WEBHOOK_SECRET");

  if (!stripeKey) {
    // Refused (500), not acknowledged, so Stripe keeps the event and retries it
    // once the key is set (docs/OPEN.md Q156; policy in
    // _shared/stripeWebhookReject.ts). Page ops as well.
    console.error("[stripe-idv-webhook] STRIPE_SECRET_KEY not set — refusing (500) so Stripe retries");
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: "critical",
      title: "Stripe IDV webhook misconfigured",
      message: "STRIPE_SECRET_KEY is not set — every identity-verification event is refused (500) and retried by Stripe, not processed.",
    });
    return webhookRejectResponse("stripe_key_not_configured", corsHeaders);
  }

  if (!webhookSecret) {
    // Refused (500), not acknowledged: Stripe's retries are bounded per event
    // (no storm), and a 200 here dropped every IDV event for good (Q156).
    console.error("[stripe-idv-webhook] STRIPE_IDV_WEBHOOK_SECRET not set — refusing (500) so Stripe retries");
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: "critical",
      title: "Stripe IDV webhook misconfigured",
      message: "STRIPE_IDV_WEBHOOK_SECRET is not set — every identity-verification event is refused (500) and retried by Stripe, not processed.",
    });
    return webhookRejectResponse("webhook_secret_not_configured", corsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    // createClient() throws if the URL is falsy, so refuse here with an alert
    // rather than crash. 500, not 200: Stripe keeps the event and retries it
    // once the env is fixed (Q156).
    const missing = [!supabaseUrl && "SUPABASE_URL", !serviceRoleKey && "SECRET_KEY/SUPABASE_SERVICE_ROLE_KEY"].filter(Boolean).join(", ");
    console.error(`[stripe-idv-webhook] Missing required env vars: ${missing} — refusing (500) so Stripe retries`);
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: "critical",
      title: "Stripe IDV webhook misconfigured — Supabase env vars missing",
      message: `The following env vars are not set: ${missing}. Every identity-verification event is refused (500) and retried by Stripe, not processed, until this is fixed.`,
    });
    return webhookRejectResponse("supabase_not_configured", corsHeaders);
  }

  const stripe = new Stripe(stripeKey, {
    apiVersion: "2025-08-27.basil",
  });

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const body = await req.text();
  const sig = req.headers.get("stripe-signature");

  if (!sig) {
    // Stripe signs every delivery, so this caller is not Stripe: refuse it.
    // A non-Stripe caller does not retry, so a 400 costs nothing.
    console.error("[stripe-idv-webhook] Missing stripe-signature header — refusing (400)");
    return webhookRejectResponse("missing_signature_header", corsHeaders);
  }

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, webhookSecret);
  } catch (err) {
    // REFUSED (400), never acknowledged (docs/OPEN.md Q156). A wrong secret IS
    // fixable by retrying: Stripe retries the refused event on its bounded
    // schedule, and once STRIPE_IDV_WEBHOOK_SECRET is corrected the retry
    // lands. The old 200 told Stripe it was delivered and lost it for good.
    // A tampered payload stays refused on every retry and is never processed.
    const delivery = describeUnverifiedDelivery(body, sig);
    console.error("[stripe-idv-webhook] Signature verification failed — refusing (400) so Stripe retries:", err);
    console.error(`[stripe-idv-webhook] Claimed (UNVERIFIED) event: ${delivery.claimedId ?? "none"} type=${delivery.claimedType ?? "none"} livemode=${delivery.claimedLivemode} schemes=${delivery.schemes.join(",") || "none"}`);
    await postSlackOpsAlert(
      signatureFailureAlert({
        fn: "stripe-idv-webhook",
        title: "Stripe IDV webhook signature failed",
        secretEnv: "STRIPE_IDV_WEBHOOK_SECRET",
        keyMode: stripeKeyMode(stripeKey),
        err,
        delivery,
      }),
    );
    return webhookRejectResponse("signature_verification_failed", corsHeaders);
  }

  // ---- Replay dedupe ----
  // Stripe delivers at-least-once: a verified session event can arrive again on
  // a retry or a dashboard replay. The status writes below are idempotent by
  // value, but re-running still re-sends the account-status email and re-flags
  // admins — so record the event.id in the shared ledger and skip a repeat.
  // Track whether WE inserted the dedupe row, so a later handler failure can
  // roll it back (below) and let Stripe's retry re-process — otherwise the
  // retry hits this dedupe wall and 200-skips, permanently stranding the IDV
  // status transition (approval / manual-review) un-applied.
  let idempotencyRecorded = false;
  try {
    const { error: idemErr } = await supabase
      .from("stripe_webhook_events")
      .insert({ event_id: event.id, event_type: event.type });
    if (idemErr) {
      if ((idemErr as { code?: string }).code === "23505") {
        console.log("[stripe-idv-webhook] Duplicate event — already processed, skipping:", event.id);
        return new Response(JSON.stringify({ received: true, duplicate: true }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Any other DB error (not a duplicate): the dedupe table is unhealthy.
      // Processing now WITHOUT a dedupe record means a later Stripe retry can't
      // be recognized as a duplicate and would re-apply the event — re-sending
      // the verification email and re-flagging admins. Fail closed: 500 so
      // Stripe retries once the DB recovers and the insert can succeed.
      console.error("[stripe-idv-webhook] Idempotency insert failed — asking Stripe to retry:", idemErr);
      await postSlackOpsAlert({
        kind: "stripe_webhook_error",
        severity: "critical",
        title: "Stripe IDV webhook idempotency insert failed",
        message: `Could not record dedupe row for \`${event.type}\` (DB error, not a duplicate) — returning 500 so Stripe retries rather than processing un-deduped.`,
        fields: { "Event ID": event.id, Error: String((idemErr as { message?: string }).message ?? idemErr).slice(0, 200) },
      });
      return new Response(JSON.stringify({ received: false, error: "idempotency_insert_failed" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } else {
      idempotencyRecorded = true;
    }
  } catch (e) {
    // The insert threw (network/client error). Same reasoning: without a dedupe
    // record we can't safely process, so fail closed and let Stripe retry.
    console.error("[stripe-idv-webhook] Idempotency check threw — asking Stripe to retry:", e);
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: "critical",
      title: "Stripe IDV webhook idempotency check threw",
      message: `Dedupe insert threw for \`${event.type}\` — returning 500 so Stripe retries rather than processing un-deduped.`,
      fields: { "Event ID": event.id, Error: String(e).slice(0, 200) },
    });
    return new Response(JSON.stringify({ received: false, error: "idempotency_check_threw" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Roll back the dedupe row we inserted so Stripe's retry re-processes this
  // event instead of hitting the dedupe wall. Mirrors verification-webhook's
  // rollbackIdempotency(). No-op when we didn't insert the row ourselves.
  const rollbackIdempotency = async () => {
    if (!idempotencyRecorded) return;
    // `.select("event_id")` — NOT `.select("id")`. A DELETE matching zero rows
    // returns `{ data: [], error: null }`, so without a returning projection a
    // no-op rollback is indistinguishable from a successful one. `event_id` is
    // this table's primary key and it has no `id` column (verified against
    // prod: `?select=id` → 400), so asking for `id` would turn every rollback
    // into a hard 400 and a false critical page.
    const { data: rolledBack, error: delErr } = await supabase
      .from("stripe_webhook_events")
      .delete()
      .eq("event_id", event.id)
      .select("event_id");
    if (delErr) {
      // Rollback delete failed → the dedupe row survives → Stripe's retry will
      // dedupe-skip and silently drop this IDV status transition. Page ops; a
      // console line is invisible.
      console.error("[stripe-idv-webhook] Failed to roll back idempotency row:", delErr);
      await postSlackOpsAlert({
        kind: "stripe_webhook_error",
        severity: "critical",
        title: "Stripe IDV webhook idempotency rollback FAILED — event may be stranded",
        message: `Could not delete stripe_webhook_events row for \`${(event as Stripe.Event | undefined)?.type ?? "unknown"}\`; the retry will dedupe-skip and drop this event. Manual replay needed.`,
        fields: {
          "Event ID": (event as Stripe.Event | undefined)?.id ?? "—",
          Error: String(delErr).slice(0, 200),
        },
      });
      return;
    }

    // Zero rows deleted — not a benign race. `idempotencyRecorded` is only true
    // because THIS request inserted the row seconds ago; a concurrent delivery
    // of the same event.id would have hit 23505 and 200-skipped without ever
    // reaching this rollback; the only call site returns immediately after
    // awaiting; and `cleanup_stripe_webhook_events()` prunes at 30 days. So no
    // rows matched means the row is still there, Stripe's retry will dedupe-skip
    // it, and the identity-verification transition (approval / manual review) is
    // dropped for good. Same consequence as the delete erroring — same alert.
    if (!rolledBack || (rolledBack as unknown[]).length === 0) {
      console.error(
        "[stripe-idv-webhook] Idempotency rollback matched ZERO rows — dedupe row may survive:",
        event.id,
      );
      await postSlackOpsAlert({
        kind: "stripe_webhook_error",
        severity: "critical",
        title: "Stripe IDV webhook idempotency rollback matched 0 rows — event may be stranded",
        message: `The rollback DELETE for \`${(event as Stripe.Event | undefined)?.type ?? "unknown"}\` reported no error but removed no row, even though this request inserted it moments ago. If the row survives, Stripe's retry will dedupe-skip and this identity-verification transition is lost. Check \`stripe_webhook_events\` for this event id and delete it manually to allow redelivery.`,
        fields: {
          "Event ID": (event as Stripe.Event | undefined)?.id ?? "—",
        },
      });
    }
  };

  try {
    if (
      event.type === "identity.verification_session.verified" ||
      event.type === "identity.verification_session.requires_input" ||
      event.type === "identity.verification_session.processing" ||
      event.type === "identity.verification_session.canceled"
    ) {
      const session = event.data.object as Stripe.Identity.VerificationSession;
      const userId = session.metadata?.user_id;
      if (!userId) {
        console.warn("[stripe-idv-webhook] No user_id in metadata", session.id);
        return new Response(JSON.stringify({ received: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Pull settings for threshold. A read failure falls back to the default
      // 85, but don't drop the error silently — log it so a misconfigured/locked
      // platform_settings row is diagnosable rather than an invisible default.
      const { data: settings, error: settingsErr } = await supabase
        .from("platform_settings")
        .select("idv_auto_approve_threshold")
        .single();
      if (settingsErr) {
        console.error("[stripe-idv-webhook] platform_settings read failed — using default threshold 85:", settingsErr);
      }
      const threshold = Number(settings?.idv_auto_approve_threshold ?? 85);

      let updateData: Record<string, unknown> = { idv_session_id: session.id };

      if (event.type === "identity.verification_session.verified") {
        // Stripe Identity returns "verified" as a binary outcome. We compute a
        // confidence score from selfie + document signals when available.
        // `verified_outputs` is expandable and redacted by default — without
        // asking for it, the legal name and date of birth Stripe confirmed are
        // simply absent from the object, and the identity fingerprint below
        // would be NULL for every single verification. That is the failure
        // mode this expand exists to prevent.
        // Stripe (docs.stripe.com/identity/access-verification-results, read 2026-10-30): the date of
        // birth and document number come only with a RESTRICTED key AND their own expand path, within
        // 48 hours. The secret key alone returns no dob, so firstName && lastName && dob below was false
        // and no fingerprint was ever written (profiles.identity_sha256: 0 rows, 2026-10-30).
        const resultsKey = Deno.env.get("STRIPE_IDENTITY_RESULTS_KEY");
        if (!resultsKey) console.warn("[stripe-idv-webhook] STRIPE_IDENTITY_RESULTS_KEY not set: no date of birth, so no ID ban check");
        const verified = await (resultsKey ? new Stripe(resultsKey, { apiVersion: "2025-08-27.basil" }) : stripe)
          .identity.verificationSessions.retrieve(session.id, {
            expand: resultsKey
              ? ["last_verification_report", "verified_outputs", "verified_outputs.dob", "last_verification_report.document.number", "last_verification_report.document.dob"]
              : ["last_verification_report", "verified_outputs"],
          });
        const report = verified.last_verification_report as Stripe.Identity.VerificationReport | null;

        // ── Identity-level ban enforcement ────────────────────────────────
        //
        // A new email defeats `retained_bans.email_sha256`; a second SIM
        // defeats the phone key. This is the layer that holds, because
        // identity is required to work: the returning user has to present a
        // different government document belonging to a different person.
        //
        // NOTHING identifying is stored. First name, last name, DOB and (when
        // the document type carries one) the document number are passed to
        // `identity_fingerprint()`, which salts them with a Vault secret the
        // database cannot read back in plaintext and returns a SHA-256. The
        // raw values never leave this closure.
        const outputs = (verified.verified_outputs ??
          null) as Stripe.Identity.VerificationSession.VerifiedOutputs | null;
        const docFirst = report?.document?.first_name ?? null;
        const docLast = report?.document?.last_name ?? null;
        const docDob = report?.document?.dob ?? null;
        const dobOf = (d: { day?: number | null; month?: number | null; year?: number | null } | null) =>
          d?.year && d?.month && d?.day
            ? `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`
            : null;

        const firstName = outputs?.first_name ?? docFirst;
        const lastName = outputs?.last_name ?? docLast;
        const dob = dobOf(outputs?.dob ?? null) ?? dobOf(docDob ?? null);
        // Present only when the document type provides one AND Stripe has not
        // redacted it. Absent is fine — identity_fingerprint() folds an empty
        // document number in as an empty string, consistently on both sides.
        const docNumber = report?.document?.number ?? null;

        let identityHash: string | null = null;
        if (firstName && lastName && dob) {
          const { data: fp, error: fpErr } = await supabase.rpc("identity_fingerprint", {
            p_first_name: firstName,
            p_last_name: lastName,
            p_dob: dob,
            p_doc_number: docNumber,
          });
          if (fpErr) {
            // Do NOT approve on a failed fingerprint — approving is the
            // irreversible half. Throwing routes into the outer catch, which
            // rolls back the dedupe row and returns 500 so Stripe redelivers.
            throw new Error(`identity_fingerprint failed: ${fpErr.message}`);
          }
          identityHash = (fp as string | null) ?? null;
        } else {
          console.warn(
            `[stripe-idv-webhook] no name/DOB in verified_outputs for ${session.id} — identity ban check skipped`,
          );
        }

        if (identityHash) {
          const { data: banCheck, error: banErr } = await supabase.rpc("enforce_retained_ban", {
            p_user_id: userId,
            p_email: null,
            p_phone: null,
            p_identity_sha256: identityHash,
          });
          if (banErr) {
            // Same reasoning: never approve past an unanswered ban question.
            throw new Error(`enforce_retained_ban failed: ${banErr.message}`);
          }

          // Q2338: Declutter strikes kept from a deleted account with this identity come back onto this one (moved,
          // with their original dates; 20261102032514). Idempotent, so a redelivery after a later failure is safe;
          // like the ban check, an unanswered call never lets the approval through.
          const { error: strikeErr } = await supabase.rpc("declutter_restore_retained_strikes", {
            p_user_id: userId,
            p_identity_sha256: identityHash,
          });
          if (strikeErr) {
            throw new Error(`declutter_restore_retained_strikes failed: ${strikeErr.message}`);
          }

          if (banCheck?.banned) {
            // The account is left UNVERIFIED — `enforce_retained_ban` has
            // already re-applied the ban status, and the jobs INSERT policy
            // reads `idv_status = 'verified'`, so writing anything else here
            // would hand a banned person the one capability the ban exists to
            // remove.
            // The `ban_evasion_attempt` fraud flag — matched signal, original
            // ban date and reason, attempted email — was already filed by
            // `enforce_retained_ban` itself. It is written there rather than
            // here so that all three enforcement paths produce an admin record;
            // this function writing its own was why the email match in
            // `handle_new_user` silently produced none.
            const { error: refuseErr } = await supabase
              .from("profiles")
              .update({
                idv_session_id: session.id,
                idv_status: "failed",
                idv_confidence: 0,
                idv_failure_reason: "Identity matched a previously removed account.",
                // No `approval_status: "denied"` (Q193): the denied state was
                // retired. The lockout is the ban `enforce_retained_ban` just
                // re-applied (ProtectedRoute -> /account-banned) plus the
                // failed IDV status the jobs INSERT policy reads.
                legacy_manual_review: false,
              })
              .eq("user_id", userId);
            if (refuseErr) throw refuseErr;

            await postSlackOpsAlert({
              kind: "stripe_webhook_error",
              severity: "warning",
              title: "Banned identity attempted to re-verify",
              message:
                "A Stripe Identity session verified against a document fingerprint retained from a prior ban. " +
                "The account was left unverified, re-banned, and flagged in `fraud_flags`.",
              fields: { "Session ID": session.id, "Matched on": String(banCheck.matched_on ?? "identity") },
            });

            return new Response(JSON.stringify({ received: true, refused: "retained_ban" }), {
              status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }

        // Q1416 (a): the ID NEAR-match. The same name + date of birth with a
        // different (or missing) document number matches nothing above,
        // because identity_fingerprint() folds the document in. The
        // document-free hash goes to flag_possible_ban_evasion_by_identity,
        // which keeps it server-side (copied into retained_bans if this
        // person is ever banned) and flags a near-match for an admin
        // doubt-check. A soft signal: never a ban, and never a reason to
        // fail the verification, but never silent either.
        if (firstName && lastName && dob) {
          try {
            const { data: nodoc, error: nodocErr } = await supabase.rpc("identity_fingerprint", {
              p_first_name: firstName,
              p_last_name: lastName,
              p_dob: dob,
              p_doc_number: null,
            });
            if (nodocErr) throw new Error(`identity_fingerprint (no document) failed: ${nodocErr.message}`);
            if (nodoc) {
              const { error: flagErr } = await supabase.rpc("flag_possible_ban_evasion_by_identity", {
                p_user_id: userId,
                p_nodoc_sha256: nodoc as string,
              });
              if (flagErr) throw new Error(`flag_possible_ban_evasion_by_identity failed: ${flagErr.message}`);
            }
          } catch (softErr) {
            console.error(`[stripe-idv-webhook] Q1416 ID doubt-check did not run for ${session.id}:`, (softErr as { message?: string })?.message);
            await postSlackOpsAlert({
              kind: "stripe_webhook_error",
              severity: "warning",
              title: "Ban-evasion ID doubt-check did not run",
              message: "A verification went through, but its document-free identity check (Q1416) failed, so a possible near-match to a banned person was not looked for. The verification itself is unaffected.",
              fields: { "Session ID": session.id, error: String((softErr as { message?: string })?.message ?? "unknown").slice(0, 200) },
            });
          }
        }

        // Heuristic confidence: 100 if document + selfie both verified with no errors,
        // 90 if minor issues, otherwise fall back to manual review.
        let confidence = 100;
        if (report?.document?.error || report?.selfie?.error) confidence = 60;
        else if (!report?.selfie) confidence = 80;

        updateData.idv_confidence = confidence;

        // Carried on the live profile so that if this account is banned later,
        // `retain_ban_for_user()` has an identity key to copy into
        // `retained_bans` — a ban with no fingerprint on file is the gap this
        // whole change closes, and the fingerprint can only be captured here,
        // while the verification is in hand.
        if (identityHash) updateData.identity_sha256 = identityHash;

        if (confidence >= threshold) {
          updateData.idv_status = "verified";
          updateData.idv_failure_reason = null;
          updateData.idv_failure_code = null;
          updateData.legacy_manual_review = false;
        } else {
          updateData.idv_status = "manual_review";
          updateData.idv_failure_reason = `Auto-approve threshold not met (${confidence} < ${threshold})`;
          updateData.idv_failure_code = null;
          updateData.legacy_manual_review = true;
        }
      } else if (event.type === "identity.verification_session.requires_input" && consentDeclined(session)) {
        // The member tapped "decline" on Stripe's consent screen (live
        // 2026-11-20: 7 seconds in, restarted a minute later). Nothing was
        // submitted, so there is nothing for an admin to review: it is the
        // member backing out, like closing the tab. Back to not_started with
        // no session (stripe-idv-start then claims a fresh attempt through the
        // restart path, still capped by claim_idv_attempt), no manual-review
        // flag, no admin alert, and so nothing for the 24-hour sweep
        // (sweep_idv_review_waiting reads idv_status = 'manual_review') either.
        updateData = {
          idv_session_id: null,
          idv_status: "not_started",
          idv_failure_reason: null,
          // FTU-1443: no submitted check, so no Stripe code left from an earlier one.
          idv_failure_code: null,
          legacy_manual_review: false,
        };
      } else if (event.type === "identity.verification_session.requires_input") {
        // NOT 'failed'. The account gets exactly ONE billable Stripe Identity
        // attempt (claim_idv_attempt, capped at 1 because the $2 onboarding fee
        // funds one Stripe charge), so 'failed' was a permanent ban from
        // posting: the jobs INSERT policy requires idv_status='verified', and
        // the client's dead-end copy pointed at Stripe Connect payout setup,
        // which is a different column the policy never reads.
        //
        // This event fires when a SUBMITTED check could not be confirmed — the
        // platform has already been billed for it — so there is no free retry
        // to offer. A human decides instead. 'manual_review' is a legal value
        // of the idv_status CHECK constraint and is what the admin identity
        // review queue lists.
        //
        // A user who merely closes the tab without submitting fires no event at
        // all and stays 'pending' with a live session, so the reuse path in
        // stripe-idv-start still hands them their session back for free. Only a
        // real, billed failure lands here.
        updateData.idv_status = "manual_review";
        updateData.idv_failure_reason = session.last_error?.reason || "Verification could not be completed";
        // FTU-1443: Stripe's own code (document_unverified_other, selfie_face_mismatch, ...) so the member's sheet can
        // say in one plain line what went wrong (a blurry photo is a retake, not a 24-hour wait).
        updateData.idv_failure_code = session.last_error?.code ?? null;
        updateData.legacy_manual_review = true;
      } else if (event.type === "identity.verification_session.processing") {
        updateData.idv_status = "processing";
      } else if (event.type === "identity.verification_session.canceled") {
        // Same reasoning as requires_input: the one attempt is spent, so the
        // only honest next step is a human, not a terminal 'failed'.
        updateData.idv_status = "manual_review";
        updateData.idv_failure_reason = "Verification was canceled before it finished";
        updateData.idv_failure_code = null;
        updateData.legacy_manual_review = true;
      }

      // A DECISION WINS (owner report 2026-10-21, restart): the write lands only
      // while the profile is undecided ('verified' and 'failed' are final until
      // an admin moves them) and this event is for the CURRENT session (or none
      // is stored: claim_idv_attempt clears it when an attempt is claimed). So
      // an admin's rejection is never turned into 'verified' by a check that
      // was still in flight, an admin's approval is never undone by a late
      // event, and a stale session's event never lands on a fresh restart.
      // FTU-0749: a member already with our team (a retry, or Stripe's repeat requires_input) is not told again.
      // Read before the write, so "moved INTO manual_review by this update" can be told apart from "already there".
      let wasManualReview = false;
      if (updateData.idv_status === "manual_review") {
        const { data: prior, error: priorErr } = await supabase
          .from("profiles")
          .select("idv_status")
          .eq("user_id", userId)
          .maybeSingle();
        if (priorErr) console.error("[stripe-idv-webhook] prior idv_status read failed, notifying anyway:", priorErr);
        wasManualReview = (prior as { idv_status?: string } | null)?.idv_status === "manual_review";
      }

      const { data: updRows, error: updErr } = await supabase
        .from("profiles")
        .update(updateData)
        .eq("user_id", userId)
        .not("idv_status", "in", "(verified,failed)")
        // The id is Stripe's (a signed event), checked to its shape anyway before
        // it goes into a filter string.
        .or(`idv_session_id.is.null,idv_session_id.eq.${/^[A-Za-z0-9_]+$/.test(session.id) ? session.id : "invalid"}`)
        .select("user_id");

      if (updErr) {
        // Throwing here routes into the outer catch which fires postSlackOpsAlert.
        // A silent log would permanently lose the IDV status update with no operator alert.
        throw updErr;
      }
      if (!updRows || (updRows as unknown[]).length === 0) {
        // Deliberate no-op, not a failure: a decision already stands, or this
        // is an older session. Acknowledge so Stripe does not retry, and say so.
        console.warn(
          `[stripe-idv-webhook] ${event.type} for ${session.id} not applied: the profile is already decided or on a newer session`,
        );
        return new Response(JSON.stringify({ received: true, skipped: "decided_or_stale_session" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Notify user + admins
      const status = updateData.idv_status as string;
      if (status === "verified") {
        // 1) In-app notification (auto-triggers browser push via useRealtimePush)
        // FTU-0747: a poster whose offer was refused for the check is sent back to their posts to send it again;
        // everyone else to their jobs. /home said nothing about what to do next.
        // FTU-1436 (c): a check started from a refused offer (stripe-idv-start's metadata) goes back to that page:
        // "Your ID is verified. Go back and send your offer." Never "You're all set", which read as if it was sent.
        const offer = idCheckDoneOffer(session.metadata);
        const next = offer ?? await idCheckDoneNext(supabase, userId);
        const { error: notifErr } = await supabase.from("notifications").insert({
          user_id: userId,
          // F202 (Part 3 audit 11-09): one title per event, sentence case, no "!".
          title: "ID check done",
          message: next.notice,
          type: "success",
          link: next.path,
        });
        if (notifErr) {
          console.error("[stripe-idv-webhook] Failed to insert verified notification:", notifErr);
        }

        // 2) Branded "Verification Successful" email (server-to-server with service role)
        try {
          await supabase.functions.invoke("send-account-status-email", {
            body: { userId, status: "verified", ...(offer ? { reason: "post", return_path: session.metadata?.return_path } : {}) },
            headers: {
              Authorization: `Bearer ${(Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!}`,
            },
          });
        } catch (emailErr) {
          console.error("[stripe-idv-webhook] Verification email dispatch failed:", emailErr);
        }
      } else if (status === "manual_review" || status === "failed") {
        // Flag admins
        const { data: admins, error: adminsErr } = await supabase
          .from("user_roles")
          .select("user_id")
          .eq("role", "admin");
        if (adminsErr) {
          console.error("[stripe-idv-webhook] Failed to load admins for review flag:", adminsErr);
        }

        if (admins?.length) {
          const reason = status === "failed" ? "failed automated verification" : "needs manual review";
          const { error: adminNotifErr } = await supabase.from("notifications").insert(
            admins.map((a: { user_id: string }) => ({
              user_id: a.user_id,
              title: "Identity verification needs review",
              message: `A user ${reason}. Tap to review.`,
              // admin_alert: the operator type the admin push->Slack mirror
              // pages on (docs/OPEN.md Q2 review, 2026-09-23).
              type: "admin_alert",
              // The member is the SUBJECT (Q139): `&user=` lets the Q137 seed
              // boundary refuse a seed member's alert to a real admin, and
              // opens that member's profile (AdminUsers' deep link) instead of
              // the dashboard home.
              link: `/admin?view=people&user=${userId}`,
            }))
          );
          if (adminNotifErr) {
            console.error("[stripe-idv-webhook] Failed to insert admin review notifications:", adminNotifErr);
          }
        }

        // FTU-0749: the sheet's own words, no "auto-verify", no hard promise, and a link that opens the ID sheet
        // in its with-our-team state (Profile has no ID step). Only when this update moved the member INTO review.
        if (!(status === "manual_review" && wasManualReview)) {
          const { error: userNotifErr } = await supabase.from("notifications").insert({
            user_id: userId,
            title: "Your ID check is with our team",
            message:
              "Stripe couldn't confirm it on its own, so a person on our team is checking it, usually within 24 hours. You can also try again with Stripe.",
            type: "info",
            link: "/home?verify_id=1",
          });
          if (userNotifErr) {
            console.error("[stripe-idv-webhook] Failed to insert under-review notification:", userNotifErr);
          }
        }
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    // Roll back the dedupe row and return a non-2xx so Stripe REDELIVERS this
    // event. A transient DB failure (e.g. the profiles UPDATE threw) must not
    // permanently lose the identity-verification status transition — the retry
    // re-runs the (idempotent-by-value) handler once the fault clears.
    const message = err instanceof Error ? err.message : String(err);
    console.error("[stripe-idv-webhook] Processing error:", err);
    await rollbackIdempotency();
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: "critical",
      title: "Stripe IDV webhook processing error",
      message: `Failed to process IDV event \`${(event as Stripe.Event | undefined)?.type ?? "unknown"}\` — asking Stripe to retry: ${message}`,
      fields: {
        "Event ID": (event as Stripe.Event | undefined)?.id ?? "—",
        Error: message.slice(0, 200),
      },
    });
    return new Response(JSON.stringify({ received: false, error: "processing_error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

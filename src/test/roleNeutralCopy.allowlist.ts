/**
 * The ONLY places a role word may stand in user-visible copy.
 *
 * Every entry carries a reason. An entry with no `text` exempts the whole file
 * (or path prefix); an entry with `text` exempts only strings containing that
 * substring, so a blanket file exemption is never the default.
 *
 * Adding an entry here is a copy decision, not a way to silence the guard: the
 * rule is that the other party on a job is named by what they DID on that job
 * ("the person who posted this job", "the person doing this job"), never by a
 * role held as an identity. The three reasons below are the only ones that have
 * ever justified an exception.
 */
export type RoleCopyException = {
  /** Repo-relative path, or a path prefix ending in "/". */
  file: string;
  /** When set, only copy containing this substring is exempt. */
  text?: string;
  reason: string;
};

// @two-way src/test/roleNeutralCopy.test.ts:no longer excuses any copy
export const ROLE_COPY_ALLOWLIST: readonly RoleCopyException[] = [
  {
    file: "src/content/printables.ts",
    text: "12x18 poster",
    reason: "A printed poster, not a person (owner 2026-11-21: the Thanksgiving banner prints as a 12x18 poster at Walgreens): \"Print it as a 12x18 poster at Walgreens\" and the \"12x18 poster (free)\" download name no party on a job.",
  },
  {
    file: "supabase/functions/_shared/noticeEsSentences.ts",
    text: "once the poster pays",
    reason: "The English side of a Spanish pair: it must match respond_to_job_quote's stored words exactly to be recognised. Members never read it from here; the Spanish beside it names no role.",
  },
  {
    file: "src/lib/trustLine.ts",
    text: "repeat customer",
    reason: "The owner's exact trust-line copy (Q2478, OWNER DECIDED 2026-10-29 via lead): \"12 jobs done · 92% on time · 3 repeat customers\". It counts people who hired this member again, not a role anyone holds.",
  },
  // REMOVED 2026-09-20: { file: "src/", text: "Louisiana Helpr" }. It excused
  // nothing — "Helpr" on its own is never a finding, only identity
  // constructions are — while standing open over EVERY string in src/ that
  // mentions the company by name, so "Louisiana Helpr connects posters with
  // Helprs" would have shipped unchallenged. The liveness half of
  // "every allowlist entry ... still matches something" now fails on any entry
  // in this state.
  {
    file: "src/components/admin/",
    reason:
      "admin-only screens. Operators triage by which side of a job a party is on, and the queue labels, CSV headers and refund buttons are their vocabulary; no ordinary user reads them.",
  },
  {
    file: "src/pages/admin/",
    reason:
      "admin-only pages (the stage previews at /admin/preview/*, behind AdminRoute): the operator picks which seat of a made-up job to view (\"Poster\" / \"Helpr\", \"Late cancel by poster\"); no ordinary user reads them, as src/components/admin/ above.",
  },
  // JOB-562 (deep audit 12-03, fix queue Q1-01): Admin > Jobs' Remove Job / Manual Override copy moved into the
  // dictionary for Spanish, so it left src/components/admin/ (above) by path but is still read only there
  // (RemoveJobDialog, StatusOverrideDialog, JobDetailDialog, adminCancelJob's error map).
  {
    file: "src/lib/i18n/enJobPoster.ts",
    text: "Refund Poster.",
    reason: "admin-only (Admin > Jobs, jp.adminNoCancelPaid / jp.adminCancelPaid / jp.adminOverrideRefundNote): \"Refund Poster\" is the name of the admin button to use instead, as create-payment's \"Use Refund Poster instead\" below.",
  },
  {
    file: "src/lib/i18n/esJobPoster.ts",
    text: "Refund Poster.",
    reason: "admin-only Spanish of the jp.admin* lines above; \"Refund Poster\" is the admin button's name, which is not translated.",
  },
  {
    file: "src/lib/i18n/enJobPoster.ts",
    text: "The poster is refunded within the hour",
    reason: "admin-only (jp.adminRemoveRefund, Remove Job on a paid job): operators triage by which side of the job money goes to, as src/components/admin/ above.",
  },
  {
    file: "src/lib/i18n/enJobPoster.ts",
    text: "The hold on the poster's card is let go",
    reason: "admin-only (jp.adminRemoveHold, Remove Job on a held card): names the side whose card hold is released, as src/components/admin/ above.",
  },
  {
    file: "src/lib/i18n/enJobPoster.ts",
    text: "It goes to the poster.",
    reason: "admin-only (jp.adminCancelReason, admin_cancel_job's reason_required): tells the operator which side reads the reason, as src/components/admin/ above.",
  },
  {
    file: "src/pages/info/legal/",
    reason:
      "legal pages. Terms, Community Guidelines and Privacy define the contractual parties to a job and their fees; a contract needs the defined term, not a description.",
  },
  {
    file: "src/components/notificationPanel/helprCancelCopy.ts",
    text: "cancelled by the poster",
    reason:
      "not copy — a needle matched against STORED notification bodies (moved here from NotificationPanelView.tsx, F176). Postgres writes them; since 20260925143327 they say 'cancelled by the person who posted it', but every row stored before it says 'cancelled by the poster' and always will, so dropping the legacy phrasing would silently turn their View pill into Repost. The F176 sentences are matched by the regex beside it.",
  },
  {
    file: "src/pages/info/helpCenter/helpCenterContent.ts",
    text: 'There\'s no separate "poster" or "Helpr" mode',
    reason:
      "the help-center answer that exists to DENY the role distinction. It has to name the two roles in order to say neither is a mode you are in.",
  },

  // supabase/functions/ — scanned since 2026-09-15 (owner: change every
  // user-facing backend string). What stays is read only by admins, operators
  // or logs, never by the two parties to a job.
  {
    file: "supabase/functions/ai-job-builder/index.ts",
    text: 'never "customer"',
    reason: "the Gemini system prompt forbidding the word; the model reads it, no user ever does, and the rule it states is the role-neutral one.",
  },
  {
    file: "supabase/functions/welcome-emails/index.ts",
    text: "job poster read failed",
    reason: "a defect line in the cron run's own result (cronResult, read by ops and the liveness check); no member ever sees it.",
  },
  {
    file: "supabase/functions/arrival-confirm-reminder/index.ts",
    text: "the poster hasn't confirmed",
    reason: "the 24h admin_alert notification sent only to user_roles admins, who triage by side of the job.",
  },
  {
    file: "supabase/functions/release-payout/index.ts",
    text: "not a poster problem",
    reason: "admin_alert notification sent only to admins.",
  },
  {
    file: "supabase/functions/create-payment/index.ts",
    text: "to the poster",
    reason:
      "admin dispute-settlement refusals (release/refund on the admin dispute screen, gated by claimDisputeSettlement's adminId); operators decide which SIDE money goes to, so the side is named.",
  },
  {
    file: "supabase/functions/create-payment/index.ts",
    text: "Use Refund Poster instead",
    reason: "Q2449: the 409 an ADMIN gets from Admin -> Jobs cancel (adminHeldCancel, has_role admin) on a charged job; \"Refund Poster\" is the name of the admin button to use instead.",
  },
  {
    file: "supabase/functions/create-payment/index.ts",
    text: "refunding the poster",
    reason: "admin dispute-settlement refusal (same admin-only screen as above).",
  },
  {
    file: "supabase/functions/create-payment/index.ts",
    text: "The poster's cancellation is refunding this escrow",
    reason: "admin dispute-settlement refusal (same admin-only screen as above).",
  },
  {
    file: "supabase/functions/execute-dispute-split/",
    reason: "admin-only endpoint (has_role admin gate): split refusals and refund-ledger reasons are operator and Stripe records.",
  },
  {
    file: "supabase/functions/send-marketing-blast/",
    reason: "admin-only endpoint (has_role admin gate); 'poster segment' is the audience filter's name on the admin screen.",
  },
  {
    file: "supabase/functions/money-reconciliation/",
    reason: "internal reconciliation cron: check descriptions go to ops alerts and the cron result, never to a user.",
  },
  {
    file: "supabase/functions/auto-tip-charge/index.ts",
    text: "the poster",
    reason: "defect strings passed to settleTip's write-failure record (cron result / ops), never shown to a user.",
  },
  {
    file: "supabase/functions/charge-recurring-visits/index.ts",
    text: "poster",
    reason: "cron failure records (fail() / failures.push) that go to the cron result, never to a user.",
  },
  {
    file: "supabase/functions/payment-confirm-reminder/index.ts",
    text: "this poster will be nudged again",
    reason: "cron defect record (markFailures), never shown to a user.",
  },
  {
    file: "supabase/functions/stripe-webhook/handlers/_resolveUser.ts",
    text: "customer email",
    reason: "internal webhook resolution reason; 'customer' is Stripe's object name (the Stripe Customer's email), not a party to a job.",
  },  {
    file: "src/content/giftGuideIndex.ts",
    text: "Customer Service Reps",
    reason: "a gift guide for a job title (people who work in customer service), not a party to a job on Helpr.",
  },
];

/** True when this copy is an approved exception. */
export function isAllowedRoleCopy(file: string, text: string): boolean {
  return ROLE_COPY_ALLOWLIST.some(
    (e) => file.startsWith(e.file) && (e.text === undefined || text.includes(e.text)),
  );
}

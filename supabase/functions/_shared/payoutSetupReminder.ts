/**
 * The words of the payout setup reminders (owner decision 2026-10-25, switch
 * payout_after_hire; copy approved by the lead 2026-10-25, "a few minutes",
 * never a promised time). The 'hired' one is the app's "You're hired" prompt
 * word for word (src/lib/payoutAfterHire.ts; the guard
 * src/test/payoutAfterHire.test.ts keeps the two equal).
 *
 * JOB-176 / FTU-0317 / FTU-0509 / FTU-0740: payout setup (Stripe Connect) is never called an ID check here. The ID
 * check is Stripe Identity (photo ID + selfie), a separate step with its own reminder (identityReminderCopy).
 *
 * ZERO imports, so the edge harness and the app's tests read the real module.
 */
export type PayoutSetupReminderStage = "hired" | "day1" | "day3" | "day7" | "money";

export const PAYOUT_SETUP_REMINDER_LINK = "/profile?tab=payment";
/** User-facing and about money they are owed: the category the prefs screen calls "Payments & Tips". */
export const PAYOUT_SETUP_REMINDER_TYPE = "financial_alerts";

const HIRED_TITLE = "You're hired. Set up payouts to get paid.";
const HIRED_BODY =
  "The job is yours. Set up payouts with Stripe (your details and your bank, a few minutes, once) so your pay can reach you. Your pay for this job is held safely until then.";
const NUDGE_TITLE = "Finish payout setup to get paid";
const NUDGE_BODY =
  "You have a job on Helpr. Finish your payout setup with Stripe (your details and your bank, a few minutes) so your pay can reach you.";

/** Owner 2026-10-30: payout account ready, ID outstanding: this notice asks for the ID alone. */
// FTU-0760: the reason rides along, so the sheet opens in the hired Helpr's words ("Before you head out on a job").
export const IDENTITY_REMINDER_LINK = "/jobs?tab=working&verify_id=1&verify_reason=start";
/**
 * FTU-0536: the ID reminder opens the job it is about (its Working card, open), with the ID sheet over it from the
 * app-wide IdentityCheckMount, never Home (owner 2026-10-30: no ID prompts on Home). No job: the Working tab.
 */
export function identityReminderLink(jobId: string | null | undefined): string {
  return jobId ? `/jobs?tab=working&job=${encodeURIComponent(jobId)}&open=1&verify_id=1&verify_reason=start` : IDENTITY_REMINDER_LINK;
}
export function identityReminderCopy(stage: PayoutSetupReminderStage, jobTitle: string | null): { title: string; message: string } {
  const named = jobTitle?.trim() ? `"${jobTitle.trim()}"` : "your job";
  if (stage === "money") {
    return { title: "Verify your ID to get paid", message: `Your pay from ${named} is waiting. Verify your ID once with Stripe, about 2 minutes, and we send it.` };
  }
  return {
    title: stage === "hired" ? "You're hired. Verify your ID before you head out." : "Verify your ID before you head out",
    // FTU-0331: the poster is told once the start is 24 hours away and the ID isn't done, and may book someone else
    // (identity_notify_posters_before_start: job_hours_until_start BETWEEN 0 AND 24); the Helpr hears that deadline in
    // the notice they already get. This is the ID clock, not the day-before confirm (confirmDeadline.ts, 2 hours), so
    // it is worded "ahead of the start" and is not one of that rule's readers (confirmDeadlineOneRule).
    message: `You can't head out to ${named} until Stripe checks your ID. It takes about 2 minutes, once. Your pay waits for it too. If it isn't done 24 hours ahead of the start, the person who posted it is told and can book someone else.`,
  };
}

/** Title and message for one reminder. `jobTitle` names the job a 'money' reminder is about. */
export function payoutSetupReminderCopy(stage: PayoutSetupReminderStage, jobTitle: string | null): { title: string; message: string } {
  if (stage === "hired") return { title: HIRED_TITLE, message: HIRED_BODY };
  if (stage === "money") {
    const job = jobTitle?.trim() ? `"${jobTitle.trim()}"` : "your job";
    return {
      title: NUDGE_TITLE,
      message: `Your pay from ${job} is held until your payout account is ready. Finish your payout setup with Stripe (your details and your bank, a few minutes) so it can reach you.`,
    };
  }
  return { title: NUDGE_TITLE, message: NUDGE_BODY };
}

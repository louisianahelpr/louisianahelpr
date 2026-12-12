/**
 * Confirm-your-email reminders (lead, 2026-10-25): the words, in one place.
 * WHO gets one is decided in SQL (public.claim_confirm_reminders); the sender
 * is confirm-reminders/index.ts and the template
 * email-templates/confirmReminder.tsx. At most two per account: step 1 about an
 * hour after sign-up, step 2 about a day.
 *
 * Zero imports on purpose, so a vitest can load it
 * (src/test/confirmReminders.test.ts holds the copy rules: sentence case, no
 * exclamation marks, "Helpr" never "helper", step 2 says it is the only one).
 */

export type ConfirmReminderStep = 1 | 2;

/** email_send_log.template_name and the queue label for each step. */
export function confirmReminderTemplateName(step: ConfirmReminderStep): string {
  return `confirm_reminder_${step}`;
}

export interface ConfirmReminderCopy {
  subject: string;
  preheader: string;
  heading: string;
  body: string[];
  button: string;
  after: string;
}

export const CONFIRM_REMINDER_COPY: Record<ConfirmReminderStep, ConfirmReminderCopy> = {
  1: {
    subject: "Confirm your email to finish signing up for Louisiana Helpr", // FTU-0155
    preheader: "One tap and your Louisiana Helpr account is ready.",
    heading: "One step left",
    body: [
      "You started a Louisiana Helpr account but haven't confirmed your email yet.",
      // F475 (audit 11-10): one instruction, not two.
      "Tap Confirm my email below to finish.",
    ],
    button: "Confirm my email",
    after: "If the link has run out by the time you tap it, the page will send you a new one.",
  },
  2: {
    subject: "Your Louisiana Helpr account is waiting",
    preheader: "Confirm your email and you're in.",
    heading: "Your account is waiting",
    body: [
      // FTU-0579: many newcomers came to buy or sell, so Declutter is named too.
      "Your Louisiana Helpr account is set up, but your email still isn't confirmed, so you can't post or take jobs, or buy and sell on Declutter, yet.",
      "Tap Confirm my email below to finish.",
    ],
    button: "Confirm my email",
    // FTU-0579: step 2 is the only one sent (confirmReminderOnce.test.ts), so never "the last".
    after: "This is the only reminder we'll send. If the link has run out by the time you tap it, the page will send you a new one.",
  },
};

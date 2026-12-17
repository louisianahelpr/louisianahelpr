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

/**
 * FTU-0578: the same reminder in Spanish, for a sign-up whose form was in Spanish (user metadata `lang`, the value the
 * sign-up email itself follows, authEmailLang). Same facts, same "the only reminder" promise.
 */
export const CONFIRM_REMINDER_COPY_ES: Record<ConfirmReminderStep, ConfirmReminderCopy> = {
  1: {
    subject: "Confirme su correo para terminar de registrarse en Louisiana Helpr",
    preheader: "Un toque y su cuenta de Louisiana Helpr está lista.",
    heading: "Falta un paso",
    body: [
      "Empezó una cuenta en Louisiana Helpr, pero todavía no ha confirmado su correo.",
      "Toque Confirmar mi correo abajo para terminar.",
    ],
    button: "Confirmar mi correo",
    after: "Si el enlace ya venció cuando lo toque, la página le enviará uno nuevo.",
  },
  2: {
    subject: "Su cuenta de Louisiana Helpr le está esperando",
    preheader: "Confirme su correo y ya está dentro.",
    heading: "Su cuenta le está esperando",
    body: [
      "Su cuenta de Louisiana Helpr está creada, pero su correo todavía no está confirmado, así que aún no puede publicar ni tomar trabajos, ni comprar y vender en Declutter.",
      "Toque Confirmar mi correo abajo para terminar.",
    ],
    button: "Confirmar mi correo",
    after: "Este es el único recordatorio que le enviaremos. Si el enlace ya venció cuando lo toque, la página le enviará uno nuevo.",
  },
};

export type ConfirmReminderLang = "en" | "es";

/** The footer line under the button, per language (the sign-up email's own words). */
export const CONFIRM_REMINDER_FOOTER: Record<ConfirmReminderLang, string> = {
  en: "If you didn't create an account on Louisiana Helpr, you can safely ignore this email.",
  es: "Si no creó una cuenta en Louisiana Helpr, puede ignorar este correo.",
};

/** The reminder's words in the sign-up's language. */
export function confirmReminderCopy(step: ConfirmReminderStep, lang: ConfirmReminderLang = "en"): ConfirmReminderCopy {
  return lang === "es" ? CONFIRM_REMINDER_COPY_ES[step] : CONFIRM_REMINDER_COPY[step];
}

/** The account's language as the sign-up form wrote it (user metadata `lang`); anything else is English. */
export function confirmReminderLang(userMetadata: unknown): ConfirmReminderLang {
  const v = (userMetadata as { lang?: unknown } | null | undefined)?.lang;
  return v === "es" ? "es" : "en";
}

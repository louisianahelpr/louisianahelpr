/**
 * Come-back emails (owner said yes, 2026-10-21): the words, in one place.
 *
 * A short note from the founder to a member who signed up and never came
 * back: step 1 about day 3, step 2 about day 10, never more than two. WHO gets
 * one is decided in SQL (public.claim_come_back_emails, migration
 * 20261021113827); this file is only what the email says. The template is
 * email-templates/comeBack.tsx and the sender is come-back-emails/index.ts.
 *
 * Zero imports on purpose, so a vitest can load it
 * (src/test/comeBackEmails.test.ts holds the copy rules: sentence case, no
 * exclamation marks, "Helpr" never "helper", the shipped how-it-works lines,
 * and step 2 says it is the last one).
 *
 * The product lines in the bullets are the landing page's own
 * (src/components/landing/HowItWorksSection.tsx). FOUNDER_NAME is the
 * sign-off; the owner confirms it before the switch is turned on.
 */

/** The hidden switch the whole feature sits behind (public.feature_switches.key). */
export const COME_BACK_SWITCH = "come_back_emails";

export type ComeBackStep = 1 | 2;

/** email_send_log.template_name and the queue label for each step. */
export function comeBackTemplateName(step: ComeBackStep): string {
  return `come_back_${step}`;
}

/** The sign-off. The owner confirms it before the switch is turned on. */
export const FOUNDER_NAME = "Lexi";

export interface ComeBackCopy {
  subject: string;
  /** Inbox preview line. */
  preheader: string;
  /** Paragraphs before the list (after "Hi <name>,"). */
  intro: string[];
  /** A short list after the paragraphs: [bold lead, the rest]. May be empty. */
  bullets: [string, string][];
  button: string;
  /** Line before the founder's name. */
  closing: string;
}

export const COME_BACK_COPY: Record<ComeBackStep, ComeBackCopy> = {
  1: {
    subject: "Can I help you get started?",
    preheader: "A quick note from the person who started Louisiana Helpr.",
    intro: [
      "I started Louisiana Helpr, and I saw you signed up a few days ago. Thank you for that.",
      "If something got in the way, I'd like to hear about it. Was anything confusing, or did you not find what you came for? Just reply to this email and tell me.",
      "If you're ready to give it a try, here's how it works:",
    ],
    bullets: [
      ["Need a hand?", "Describe the job and set your price. See who applied and chat before you hire."],
      ["Want work?", "Browse jobs near you, see your take-home, then apply."],
      // F169 (owner's message review 11-09): Declutter is live for everyone, so the come-back note names it too.
      // FTUD-199: Declutter has no seller fee, so the note says so.
      ["Got stuff to sell?", "List it on Declutter in a minute. No fee to sell."],
    ],
    button: "Open Declutter",
    closing: "Thanks,",
  },
  2: {
    subject: "One last note from Louisiana Helpr",
    preheader: "This is the last one. Your account is here whenever you need it.",
    intro: [
      "I wrote last week to ask if anything got in the way. This is my last note, I promise.",
      "Your account is still here whenever you need it. The next time you have something to sell, a job around the house, or want to pick up some local work, it's ready. Selling on Declutter has no fee.",
      "And if Louisiana Helpr wasn't right for you, I'd really like to know what was missing. Just hit reply.",
    ],
    bullets: [],
    button: "Open Declutter",
    closing: "Thanks for signing up,",
  },
};

/** "Hi Pat," / "Hola Pat," from "Pat Smith"; "Hi there," / "Hola," when there is no name. */
export function comeBackGreeting(fullName: string | null | undefined, lang: ComeBackLang = "en"): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  if (lang === "es") return first ? `Hola ${first},` : "Hola,";
  return `Hi ${first || "there"},`;
}

/** Why the recipient got it, in the footer above the unsubscribe link. */
export const COME_BACK_REASON =
  "You're receiving this because you have a Louisiana Helpr account and agreed to emails from us.";

/**
 * FTUD-199 (Declutter first-time-user audit 12-11): the note was English only and its button opened /home. It now
 * follows the member's saved language (profiles.language, Spanish only on an exact 'es', as the welcome emails read
 * it) and opens Declutter, where a member who never came back can act in a minute.
 */
export type ComeBackLang = "en" | "es";

export function comeBackLang(language: string | null | undefined): ComeBackLang {
  return language === "es" ? "es" : "en";
}

/** Where the button goes, after the app's origin. */
export const COME_BACK_PATH = "/declutter";

export const COME_BACK_COPY_ES: Record<ComeBackStep, ComeBackCopy> = {
  1: {
    subject: "¿Te ayudo a empezar?",
    preheader: "Una nota corta de la persona que creó Louisiana Helpr.",
    intro: [
      "Yo creé Louisiana Helpr y vi que te registraste hace unos días. Gracias por eso.",
      "Si algo te detuvo, me gustaría saberlo. ¿Hubo algo confuso, o no encontraste lo que buscabas? Solo responde a este correo y cuéntame.",
      "Si quieres probarlo, así funciona:",
    ],
    bullets: [
      ["¿Necesitas una mano?", "Describe el trabajo y pon tu precio. Ve quién se postuló y conversa antes de contratar."],
      ["¿Buscas trabajo?", "Mira trabajos cerca de ti, ve cuánto te queda y luego postúlate."],
      ["¿Tienes cosas para vender?", "Publícalas en Declutter en un minuto. Vender no tiene costo."],
    ],
    button: "Abrir Declutter",
    closing: "Gracias,",
  },
  2: {
    subject: "Una última nota de Louisiana Helpr",
    preheader: "Es la última. Tu cuenta está aquí cuando la necesites.",
    intro: [
      "Te escribí la semana pasada para preguntarte si algo te detuvo. Esta es mi última nota, te lo prometo.",
      "Tu cuenta sigue aquí cuando la necesites. La próxima vez que tengas algo que vender, un trabajo en casa, o quieras trabajar cerca, está lista. Vender en Declutter no tiene costo.",
      "Y si Louisiana Helpr no era para ti, me encantaría saber qué faltó. Solo responde.",
    ],
    bullets: [],
    button: "Abrir Declutter",
    closing: "Gracias por registrarte,",
  },
};

export function comeBackCopy(step: ComeBackStep, lang: ComeBackLang): ComeBackCopy {
  return lang === "es" ? COME_BACK_COPY_ES[step] : COME_BACK_COPY[step];
}

export const COME_BACK_REASON_BY_LANG: Record<ComeBackLang, string> = {
  en: COME_BACK_REASON,
  es: "Recibes este correo porque tienes una cuenta en Louisiana Helpr y aceptaste recibir correos nuestros.",
};

/** The line under the founder's name. */
export const COME_BACK_FOUNDER_LINE: Record<ComeBackLang, string> = {
  en: "Founder, Louisiana Helpr",
  es: "Fundadora de Louisiana Helpr",
};

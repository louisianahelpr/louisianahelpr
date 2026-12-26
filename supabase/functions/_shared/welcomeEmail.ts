/**
 * Welcome emails (owner 11-14, "Yes do that"): the words, in one place.
 *
 * Two emails to a new member: day 1 (a day after sign-up) and day 3. Each
 * shows up to three open jobs and three things for sale near the member, so
 * the first email after sign-up is about real things nearby, not a tour.
 * Measured on prod 2026-11-14 (read-only, 14 days): of 37 real new members,
 * 18 only ever saw Home, 0 posted, and 8 came back after day 1.
 *
 * WHO gets one is decided in SQL (public.claim_welcome_emails, migration
 * welcome_emails); this file is only what the email says, in English and in
 * Spanish (profiles.language 'es', F260q "Spanish everything"). The template
 * is email-templates/welcome.tsx and the sender is welcome-emails/index.ts.
 * These two replace the old drip's day 1 and day 3 steps in
 * engagement-automations (its day 7 tips email stays).
 *
 * Zero imports on purpose, so a vitest can load it
 * (src/test/welcomeEmails.test.ts holds the copy rules).
 */

export type WelcomeStep = 1 | 3;
export type WelcomeLang = "en" | "es";

/** email_send_log.template_name and the queue label for each step. */
export function welcomeTemplateName(step: WelcomeStep): string {
  return `welcome_day_${step}`;
}

/** The words that change with how much we know about where the member is (MSG-08, audit 12-25). */
export interface WelcomeWords {
  subject: string;
  /** Inbox preview line. */
  preheader: string;
  heading: string;
  /** Paragraphs after "Hi <name>,". */
  intro: string[];
  button: string;
}

export interface WelcomeCopy extends WelcomeWords {
  /**
   * MSG-08: the same email when nothing in it is near the member: their place is unknown, or nothing listed is within
   * 30 miles of it. It never says "near you".
   */
  far: WelcomeWords;
  jobsHeading: string;
  /** FTU-1740: the jobs heading when none is within 30 miles, or the member's place is unknown. */
  jobsHeadingFar: string;
  itemsHeading: string;
  /** FTU-0120: the items heading when they are not near the member (the list is then the newest statewide). */
  itemsHeadingFar: string;
  /** Shown instead of the two lists when there is nothing to list. */
  nothingNear: string;
  /** MSG-08: shown only to a member whose place we don't know, above the link that sets it. */
  askTown: string;
  askTownLink: string;
  /** The last line, before the footer. */
  closing: string;
}

/** Where a member sets their town (Edit profile, the page Get started's town step opens). */
export const WELCOME_TOWN_PATH = "/profile?tab=profile";

const ASK_TOWN = {
  en: { askTown: "Tell us your town and we'll show you what's close by.", askTownLink: "Add your town" },
  es: { askTown: "Díganos su ciudad y le mostramos lo que hay cerca.", askTownLink: "Agregar mi ciudad" },
} as const;

export const WELCOME_COPY: Record<WelcomeLang, Record<WelcomeStep, WelcomeCopy>> = {
  en: {
    1: {
      subject: "Welcome to Louisiana Helpr. Here's what's near you.",
      preheader: "Open jobs and things for sale near you, picked for your first day.",
      heading: "Welcome to Louisiana Helpr",
      intro: [
        "Your account is set up. One account lets you hire help, find work, and buy or sell with neighbors. Selling on Declutter has no fee.",
        "Here's what's open near you right now:",
      ],
      button: "Open Louisiana Helpr",
      far: {
        subject: "Welcome to Louisiana Helpr. Here's what's new.",
        preheader: "Your account is ready. Here's what's new around Louisiana.",
        heading: "Welcome to Louisiana Helpr",
        intro: [
          "Your account is set up. One account lets you hire help, find work, and buy or sell with neighbors. Selling on Declutter has no fee.",
          "Here's what's new in Louisiana:",
        ],
        button: "Open Louisiana Helpr",
      },
      jobsHeading: "Jobs near you",
      jobsHeadingFar: "Open jobs in Louisiana",
      itemsHeading: "For sale near you",
      itemsHeadingFar: "Just listed in Louisiana",
      nothingNear: "Nothing is listed right now. Post a job or list something, and neighbors will see it first.",
      ...ASK_TOWN.en,
      closing: "Questions? Just reply to this email. - Louisiana Helpr",
    },
    3: {
      subject: "New near you on Louisiana Helpr",
      preheader: "A few more jobs and finds near you this week.",
      heading: "New near you this week",
      intro: [
        "Neighbors keep posting. Here's what's open near you now.",
        "Got stuff you don't need? List it on Declutter in a minute: snap a photo and set a garage-sale price. No fee to sell.",
      ],
      button: "See what's near you",
      far: {
        subject: "New this week on Louisiana Helpr",
        preheader: "A few more things people listed around Louisiana this week.",
        heading: "New in Louisiana this week",
        intro: [
          "People keep posting. Here's what's new in Louisiana.",
          "Got stuff you don't need? List it on Declutter in a minute: snap a photo and set a garage-sale price. No fee to sell.",
        ],
        button: "See what's new",
      },
      jobsHeading: "Jobs near you",
      jobsHeadingFar: "Open jobs in Louisiana",
      itemsHeading: "For sale near you",
      itemsHeadingFar: "Just listed in Louisiana",
      nothingNear: "Nothing is listed right now. Post a job or list something, and neighbors will see it first.",
      ...ASK_TOWN.en,
      closing: "Questions? Just reply to this email. - Louisiana Helpr",
    },
  },
  // MSG-14 (audit 12-25): "usted", like every notice and account email.
  es: {
    1: {
      subject: "Le damos la bienvenida a Louisiana Helpr. Esto es lo que hay cerca de usted.",
      preheader: "Trabajos abiertos y cosas a la venta cerca de usted, para su primer día.",
      heading: "Le damos la bienvenida a Louisiana Helpr",
      intro: [
        "Su cuenta está lista. Con una sola cuenta puede contratar ayuda, encontrar trabajo y comprar o vender con sus vecinos. Vender en Declutter no tiene costo.",
        "Esto es lo que hay abierto cerca de usted ahora:",
      ],
      button: "Abrir Louisiana Helpr",
      far: {
        subject: "Le damos la bienvenida a Louisiana Helpr. Esto es lo nuevo.",
        preheader: "Su cuenta está lista. Esto es lo nuevo en Luisiana.",
        heading: "Le damos la bienvenida a Louisiana Helpr",
        intro: [
          "Su cuenta está lista. Con una sola cuenta puede contratar ayuda, encontrar trabajo y comprar o vender con sus vecinos. Vender en Declutter no tiene costo.",
          "Esto es lo nuevo en Luisiana:",
        ],
        button: "Abrir Louisiana Helpr",
      },
      jobsHeading: "Trabajos cerca de usted",
      jobsHeadingFar: "Trabajos abiertos en Luisiana",
      itemsHeading: "A la venta cerca de usted",
      itemsHeadingFar: "Recién publicado en Luisiana",
      nothingNear: "Ahora mismo no hay nada publicado. Publique un trabajo o algo para vender, y sus vecinos lo verán primero.",
      ...ASK_TOWN.es,
      closing: "¿Preguntas? Solo responda a este correo. - Louisiana Helpr",
    },
    3: {
      subject: "Novedades cerca de usted en Louisiana Helpr",
      preheader: "Algunos trabajos y hallazgos más cerca de usted esta semana.",
      heading: "Novedades cerca de usted esta semana",
      intro: [
        "Sus vecinos siguen publicando. Esto es lo que hay abierto cerca de usted ahora.",
        "¿Tiene cosas que no necesita? Publíquelas en Declutter en un minuto: tome una foto y ponga un precio de venta de garaje. Vender no tiene costo.",
      ],
      button: "Ver lo que hay cerca",
      far: {
        subject: "Lo nuevo esta semana en Louisiana Helpr",
        preheader: "Algunas cosas más que se publicaron en Luisiana esta semana.",
        heading: "Lo nuevo en Luisiana esta semana",
        intro: [
          "La gente sigue publicando. Esto es lo nuevo en Luisiana.",
          "¿Tiene cosas que no necesita? Publíquelas en Declutter en un minuto: tome una foto y ponga un precio de venta de garaje. Vender no tiene costo.",
        ],
        button: "Ver lo nuevo",
      },
      jobsHeading: "Trabajos cerca de usted",
      jobsHeadingFar: "Trabajos abiertos en Luisiana",
      itemsHeading: "A la venta cerca de usted",
      itemsHeadingFar: "Recién publicado en Luisiana",
      nothingNear: "Ahora mismo no hay nada publicado. Publique un trabajo o algo para vender, y sus vecinos lo verán primero.",
      ...ASK_TOWN.es,
      closing: "¿Preguntas? Solo responda a este correo. - Louisiana Helpr",
    },
  },
};

/**
 * MSG-08: the subject, preview, heading, intro and button for one member. "Near you" only when something listed really
 * is near them; everyone else reads what is new in Louisiana.
 */
export function welcomeWords(step: WelcomeStep, lang: WelcomeLang, anythingNear: boolean): WelcomeWords {
  const copy = WELCOME_COPY[lang][step];
  return anythingNear ? copy : copy.far;
}

/** An item this close to the member's saved place is "near you": the same 30 miles as a job (NEAR_BANDS). */
export const WELCOME_NEAR_MILES = 30;

/** "Hi Pat," / "Hola Pat," from "Pat Smith"; "there" / no name when there is none. */
export function welcomeGreeting(fullName: string | null | undefined, lang: WelcomeLang): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  if (lang === "es") return first ? `Hola ${first},` : "Hola,";
  return `Hi ${first || "there"},`;
}

/** Why the recipient got it, in the footer above the unsubscribe link. */
export const WELCOME_REASON: Record<WelcomeLang, string> = {
  en: "You're receiving this because you have a Louisiana Helpr account and agreed to emails from us.",
  es: "Recibe este correo porque tiene una cuenta en Louisiana Helpr y aceptó recibir correos nuestros.",
};

/** The unsubscribe link's words. */
export const WELCOME_UNSUBSCRIBE: Record<WelcomeLang, string> = {
  en: "Unsubscribe from these emails",
  es: "Cancelar la suscripción a estos correos",
};

/** An item's list price, as Declutter's card shows it big: "$40" from 4000 cents, "$12.50" from 1250, "Free" at 0. */
export function welcomePriceLabel(cents: number, lang: WelcomeLang): string {
  if (!(cents > 0)) return lang === "es" ? "Gratis" : "Free";
  const whole = cents % 100 === 0;
  return `$${whole ? String(cents / 100) : (cents / 100).toFixed(2)}`;
}

/** profiles.language -> the email's language: Spanish only on an exact 'es' (as the Declutter seller email reads it). */
export function welcomeLang(language: string | null | undefined): WelcomeLang {
  return language === "es" ? "es" : "en";
}

/** get_ranked_open_jobs' bands for a job within 30 miles; any other band (or none) is not "near". */
const NEAR_BANDS = new Set(["Under 5 mi", "5-15 mi", "15-30 mi"]);

/**
 * FTU-1740 (fix queue 12-03): the email says "Jobs near you" only when the member's place is known and at least one
 * listed job is within 30 miles; otherwise "Open jobs in Louisiana". The same rule as Home's strip (FirstJobHome).
 */
export function welcomeJobsNear(bands: readonly (string | null)[], hasLocation: boolean): boolean {
  return hasLocation && bands.some((b) => !!b && NEAR_BANDS.has(b));
}

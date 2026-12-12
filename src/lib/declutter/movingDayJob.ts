/**
 * Moving sale, step "Moving day" (audit 1d, D4-6, 2026-10-29): "Hire a Helpr for moving day" opened a blank Post a
 * job. It now opens a moving job pre-filled from the sale: the Moving help category, a title, a short description to
 * fill in, and the move-out date when it is still ahead. An ordinary job the poster prices and pays like any other.
 * Pure words and links only, so the Declutter screen and Post a Job can both import it without pulling either's code.
 */
import type { JobCategory } from "@/lib/jobCategories";
import { blankTemplateLine, type JobBlank, type JobLang } from "./jobBlanks";

/** The Post a Job query param that asks for the pre-filled moving-day job (its value: the move-out date, or 1). */
export const MOVING_DAY_PARAM = "movingDay";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Post a Job, pre-filled for help on moving day; the move-out date rides along when there is one. */
export function movingDayPostJobPath(moveOutYmd: string | null): string {
  return `/post-job?${MOVING_DAY_PARAM}=${moveOutYmd && YMD.test(moveOutYmd) ? moveOutYmd : "1"}`;
}

/** public.jobs caps a title at 32 characters (Q782). FTUD-153: in the poster's language. */
const MOVING_DAY_TITLE = { en: "Help on moving day", es: "Ayuda el día de la mudanza" } as const;

/**
 * DEC-543: the three questions were empty line ends, so Continue went on with all three blank and a Helpr got no
 * answers. Each is a [placeholder] (detailsBlocker's "Replace the [placeholders] to continue"). FTUD-99: each is also
 * its own field on Post a Job's details step (MovingDayBlanks: a box for what, chips for stairs and the truck), which
 * writes the answer into its line. FTUD-153: the lines are written in the poster's language and read in either.
 */
export const MOVING_DAY_BLANKS = [
  { key: "what", label: "What needs moving", placeholder: "[rooms or big pieces]",
    es: { label: "Qué hay que mover", placeholder: "[cuartos o muebles grandes]" } },
  { key: "stairs", label: "Stairs or an elevator", placeholder: "[stairs, elevator or neither]", choices: ["Stairs", "Elevator", "Neither"],
    es: { label: "Escaleras o elevador", placeholder: "[escaleras, elevador o ninguno]", choices: ["Escaleras", "Elevador", "Ninguno"] } },
  { key: "truck", label: "Truck needed", placeholder: "[yes or no]", choices: ["Yes", "No"],
    es: { label: "Hace falta camioneta", placeholder: "[sí o no]", choices: ["Sí", "No"] } },
] as const satisfies readonly JobBlank[];

const MOVING_DAY_INTRO = { en: "I'm moving out and need a hand on moving day.", es: "Me voy a mudar y necesito ayuda el día de la mudanza." } as const;

function movingDayDescription(lang: JobLang): string {
  return [MOVING_DAY_INTRO[lang], "", ...MOVING_DAY_BLANKS.map((b) => blankTemplateLine(b, lang))].join("\n");
}

export interface MovingDayPrefill {
  category: JobCategory;
  title: string;
  description: string;
  /** The move-out date (YYYY-MM-DD) when the link carries one that is today or later, else null. */
  dateNeeded: string | null;
}

/** What Post a Job fills in for `?movingDay=<date|1>`. `today` is YYYY-MM-DD; a past date is never pre-filled. */
export function buildMovingDayPrefill(param: string, today: string, lang: JobLang = "en"): MovingDayPrefill {
  const date = YMD.test(param) && param >= today ? param : null;
  return { category: "moving", title: MOVING_DAY_TITLE[lang], description: movingDayDescription(lang), dateNeeded: date };
}

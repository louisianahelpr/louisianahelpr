import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-182 / FTU-0200 (fix queue 1203 Q4-58, Jobs small call Q22): every poster-side button that opens Post a job aimed
 * at one Helpr says the same thing, "Offer Lexi a job" (first name only), or "Offer a job" with no name. The owner's
 * own "Hire me" (/u) and "Book Lexi" (/book) stay as she named them. NEW-04 (audit 12-25): a member with no name on file
 * shows as "A neighbor" (formatName's fallback, findHelprsModel), which is a label, not a name: it read "Offer A a job".
 */
const NO_NAME = /^(a neighbor|un vecino)$/i;
export function offerJobLabel(name?: string | null): string {
  const shown = name?.trim() ?? "";
  const first = NO_NAME.test(shown) ? "" : shown.split(/\s+/)[0];
  return first
    ? wordInLang("pub.helprs.offerNamed", `Offer ${first} a job`, { name: first })
    : wordInLang("pub.helprs.offerAny", "Offer a job");
}

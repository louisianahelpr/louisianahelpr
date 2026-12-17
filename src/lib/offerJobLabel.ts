import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-182 / FTU-0200 (fix queue 1203 Q4-58, Jobs small call Q22): every poster-side button that opens Post a job aimed
 * at one Helpr says the same thing, "Offer Lexi a job" (first name only), or "Offer a job" with no name. The owner's
 * own "Hire me" (/u) and "Book Lexi" (/book) stay as she named them.
 */
export function offerJobLabel(name?: string | null): string {
  const first = name?.trim().split(/\s+/)[0] ?? "";
  return first
    ? wordInLang("pub.helprs.offerNamed", `Offer ${first} a job`, { name: first })
    : wordInLang("pub.helprs.offerAny", "Offer a job");
}

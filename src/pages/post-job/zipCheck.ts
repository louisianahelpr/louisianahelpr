import { automationReason } from "@/lib/automatedBrowser";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";

/**
 * JOB-050 (deep audit 12-03, Q2502): a ZIP Louisiana doesn't have went through every step of Post a job and was
 * refused only at Pay (out of state), or posted with no parish so no Helpr was told (an in-range ZIP that isn't
 * real). A 4-digit ZIP passed too. Now the ZIP field says so and When and where can't go on until it is fixed.
 *
 * `zipNotFound` is the 5-digit ZIP get_parish_for_zip placed in no parish (resolveParishByZip's 'unknown-zip'); a
 * failed lookup is never the poster's fault and blocks nothing. A test session (automationReason: Playwright, the
 * automation flag, a seed account) sees the warning but is not stopped, as the server lets is_seed rows through
 * (jobs_address_in_louisiana): the journeys post with the fake ZIP 99999 on purpose so no real Helpr is notified.
 */
export type ZipProblem = "short" | "unknown";

export function zipProblem(zipCode: string, zipNotFound: string | null): ZipProblem | null {
  const digits = zipCode.replace(/\D/g, "");
  if (!zipCode.trim()) return null; // "Add the zip code" covers an empty field
  if (digits.length < 5) return "short";
  if (zipNotFound && digits.slice(0, 5) === zipNotFound) return "unknown";
  return null;
}

/** Does this problem stop When and where (and Review)? */
export function zipBlocks(problem: ZipProblem | null): boolean {
  if (problem === "short") return true;
  return problem === "unknown" && automationReason() === null;
}

/** The ZIP field's own line for the problem. */
export function zipProblemWords(problem: ZipProblem, zipCode: string): string {
  return problem === "short" ? t("postJob.zip.short") : t("postJob.zip.unknown", { zip: zipCode.replace(/\D/g, "").slice(0, 5) });
}

/**
 * FTU-1658: an admin's "Restrict applications" (helper_shadowbans) and the one
 * date a Helpr is told about it: when it ends, in Central time, in their own
 * language. Read in two places, so the date reads the same in both:
 *   - the apply refusal 'applications_paused' (DETAIL = the end, ISO UTC;
 *     src/pages/home/applyErrorCopy.ts, and claim_series_dates through
 *     src/lib/seriesDates.ts);
 *   - Warnings and strikes (my_applications_paused_until(), 20261209121000;
 *     src/components/profile/ApplicationsPausedRow.tsx, src/lib/applicationsPausedRead.ts).
 */
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

/** "Wed, Mar 4, 3:00 PM CT" (Spanish: "mié, 4 mar, 3:00 p. m. CT"), or null for a missing or unreadable end. */
export function pausedEndLabel(iso: string | null | undefined): string | null {
  const end = iso ? new Date(iso) : null;
  if (!end || Number.isNaN(end.getTime())) return null;
  return `${end.toLocaleString(getLang() === "es" ? "es-US" : "en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })} CT`;
}

/**
 * FTU-1658: block_shadowbanned_applications (20261209120500) raises
 * 'applications_paused' with the restriction's end (ISO, UTC) in DETAIL. The
 * Helpr reads the end in Central time, in their own language. A missing or
 * unreadable DETAIL still gets a sentence, just without the date. Lives here (not in
 * src/pages/home/applyErrorCopy.ts) so src/lib/seriesDates.ts can say it without importing a page module
 * (src/test/libImportsNoPages.test.ts).
 */
export function applicationsPausedCopy(detail: string | null | undefined): string {
  const when = pausedEndLabel(detail);
  if (!when) {
    return wordInLang("fd.apply.paused", "You can’t apply to jobs for now. Questions? Message our team from Help.");
  }
  return wordInLang("fd.apply.pausedUntil", `You can’t apply to jobs until ${when}. Questions? Message our team from Help.`, { when });
}

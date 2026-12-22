/**
 * JOB-417: the poster's 24 hours to pick a new date after a no-show, in words. The moment itself is computed in
 * supabase/functions/_shared/noShowGrace.ts, which auto-expire-jobs reads too, so the card and the sweep agree.
 */
import { pickNewDateBy, type NoShowGraceRow } from "../../supabase/functions/_shared/noShowGrace";
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

/** "Wed, Dec 23 at 3:15 PM" (Louisiana time), or null when there is no deadline or it has passed. */
export function pickNewDateByLabel(job: NoShowGraceRow, nowMs: number = Date.now()): string | null {
  const by = pickNewDateBy(job);
  if (!by || nowMs >= by.getTime()) return null;
  const locale = getLang() === "es" ? "es-US" : "en-US";
  const day = by.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
  const time = by.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return wordInLang("jw.dayAtTime", `${day} at ${time}`, { day, time });
}

/** The one sentence for the deadline, or null when none is running. */
export function pickNewDateLine(job: NoShowGraceRow, nowMs?: number): string | null {
  const when = pickNewDateByLabel(job, nowMs);
  return when
    ? wordInLang("jw.pickNewDateBy", `Pick a new date by ${when}, or the job is cancelled and you get every cent back, fees included.`, { when })
    : null;
}

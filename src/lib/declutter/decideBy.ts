import { t } from "@/lib/i18n/language";
import { getLang } from "@/lib/i18n/currentLang";
import "@/lib/i18n/enDeclRefund";

/**
 * A3-74 (lead 11-01): a refund Louisiana Helpr decides usually by decide_by (when it reached Louisiana Helpr + 48 h,
 * 20261102041000). Display only: nothing happens on its own at that time.
 */

/**
 * "Tue 11/3, 9 PM" (or "9:30 PM"), Louisiana time. FTU-0820 review: `lang` "es" says it in Spanish ("sáb 5/12, 9 p.m.")
 * for a Spanish sentence (ProblemOpenNote's dpr.decideBy*); English callers are unchanged.
 */
export function decideByWords(iso: string, lang: "en" | "es" = "en"): string {
  const d = new Date(iso);
  const locale = lang === "es" ? "es-US" : "en-US";
  const day = d.toLocaleDateString(locale, { weekday: "short", month: "numeric", day: "numeric", timeZone: "America/Chicago" }).replace(",", "");
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Chicago" }).format(d);
  return `${day}, ${time.replace(":00", "")}`;
}

/**
 * The time-frame sentence (with a leading space) for a refund we decide, or "" before it has one.
 * Audit 11-30 #34 (chip-poster-e2e-Toanswer-375-3.png): the card said "Louisiana Helpr usually decides within 2 days
 * (by Mon 11/16)" two weeks after that day, next to "we". It speaks as "we", and once the day has passed it says so
 * plainly instead of promising a date behind us.
 */
export function decidesBy(decideBy: string | null | undefined, now: number = Date.now()): string {
  if (!decideBy) return "";
  const at = Date.parse(decideBy);
  // DEC-230: in the member's language (drf.decide*), the date too.
  if (Number.isFinite(at) && at < now) return ` ${t("drf.decideLate")}`;
  return ` ${t("drf.decideBy", { when: decideByWords(decideBy, getLang()) })}`;
}

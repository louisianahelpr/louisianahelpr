import { EXPIRED_WORD, formatTimeLeft } from "@/lib/dateUtils";
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

/** formatTimeLeft in the reader's language: English as written; Spanish "en 6 días" (audit 11-30 High #4).
 *  Shared by the job sheet's Closes line (JobStatTiles) and the job page's Closes row (FTU-0359, openJobFacts). */
export function timeLeftInLang(expiry: Date, now: Date = new Date()): string {
  const english = formatTimeLeft(expiry, now);
  if (getLang() !== "es" || english === EXPIRED_WORD) return english;
  const mins = Math.floor((expiry.getTime() - now.getTime()) / 60_000);
  if (mins < 1) return wordInLang("jh.dl.underMinute", english);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor(mins / 60);
  const [n, one, many] = days >= 1 ? [days, "jh.dl.day", "jh.dl.days"] : hours >= 1 ? [hours, "jh.dl.hour", "jh.dl.hours"] : [mins, "jh.dl.minute", "jh.dl.minutes"];
  return n === 1 ? wordInLang(one as string, english) : wordInLang(many as string, english, { n });
}

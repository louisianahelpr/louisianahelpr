/**
 * Audit 12-1 #46 (rest): a Saved Helprs row's "N jobs together" and "Last job 1 day ago", in the reader's language.
 * English keeps date-fns' own words; Spanish counts whole days/months/years (date-fns' Spanish locale is not loaded
 * in the app, and the row only needs a rough "how long ago").
 */
import { formatDistanceToNow } from "date-fns";
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

export function jobsTogetherLine(n: number): string {
  return n === 1
    ? wordInLang("sh.together1", "1 job together")
    : wordInLang("sh.togetherN", `${n} jobs together`, { n });
}

export function lastJobLine(at: string, now: Date = new Date()): string {
  if (getLang() !== "es") return `Last job ${formatDistanceToNow(new Date(at), { addSuffix: true })}`;
  const days = Math.floor((now.getTime() - new Date(at).getTime()) / 86_400_000);
  let when: string;
  if (days < 1) when = wordInLang("sh.ago.today", "today");
  else if (days === 1) when = wordInLang("sh.ago.day1", "1 day ago");
  else if (days < 30) when = wordInLang("sh.ago.days", `${days} days ago`, { n: days });
  else if (days < 365) {
    const m = Math.max(1, Math.round(days / 30));
    when = m === 1 ? wordInLang("sh.ago.month1", "1 month ago") : wordInLang("sh.ago.months", `${m} months ago`, { n: m });
  } else {
    const y = Math.max(1, Math.round(days / 365));
    when = y === 1 ? wordInLang("sh.ago.year1", "1 year ago") : wordInLang("sh.ago.years", `${y} years ago`, { n: y });
  }
  return wordInLang("sh.lastJob", `Last job ${when}`, { when });
}

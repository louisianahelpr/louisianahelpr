import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";
/**
 * When a Declutter chat line was sent, or until when a chat is open (order chat, handover chat). AUD31-12 (audit
 * 2026-10-31): a message from 9 days ago read "Thu 1:06 AM", the weekday alone, so it looked like this week. Within
 * 6 days either way the weekday says it ("Thu 1:06 AM"); further out the date does ("Oct 22, 1:06 AM"), with the year
 * only when it is not this year. F446 (audit 11-10): a message sent today read "Tue 1:45 PM" as if it were last week;
 * today's say "Today 1:45 PM" and yesterday's "Yesterday 1:45 PM".
 */
const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;

export function talkTime(iso: string, now: Date = new Date()): string {
  // FTU-0821: the weekday and month in the app language too ("vie." not "Fri" for a Spanish member).
  const loc: string[] = getLang() === "es" ? ["es-US"] : [];
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (Math.abs(now.getTime() - d.getTime()) <= SIX_DAYS_MS) {
    const day = dayWord(d, now);
    if (day) return `${day} ${d.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" })}`;
    return d.toLocaleString(loc, { weekday: "short", hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleString(loc, {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "Today" or "Yesterday" by the calendar (local time), else null. */
function dayWord(d: Date, now: Date): string | null {
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  // Area 08 H3: in the app language (the Declutter chat read Today / Yesterday in Spanish).
  if (sameDay(d, now)) return t("cp.today");
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return sameDay(d, yesterday) ? t("cp.yesterday") : null;
}

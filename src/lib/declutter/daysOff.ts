/**
 * NIGHT-SET-Declutterse-5 (settings audit 10-30 #5): "I can deliver" took a day off in the past (2020-01-01 showed as
 * "Wed, Jan 1") and a day past the server's year (declutter_set_delivery_schedule refuses more than today + 366, so
 * the whole Save failed). Days off are local Louisiana dates from today up to a year out, and a day not in this year
 * shows its year. Pure, so the rule is tested apart from the screen.
 */
import { getLang } from "@/lib/i18n/language";

const TZ = "America/Chicago";
const KEY = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's Louisiana date as YYYY-MM-DD, and the last day off the server takes (a year out). */
export function dayOffBounds(now: Date = new Date()): { min: string; max: string } {
  const min = KEY.format(now);
  const last = new Date(`${min}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() + 365);
  return { min, max: last.toISOString().slice(0, 10) };
}

/** A YYYY-MM-DD day off the server will take: today or later, within the year. */
export function dayOffAllowed(day: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const { min, max } = dayOffBounds(now);
  return day >= min && day <= max;
}

/** The most days off the schedule keeps (declutter_set_delivery_schedule). */
export const DAYS_OFF_MAX = 60;

/**
 * FTUD-344: picking a date adds it at once (no second "Add" tap). The list with the picked day in order, or null when the
 * day can't be taken (outside the rule, already there, or the list is full).
 */
export function withDayOff(days: readonly string[], day: string, now: Date = new Date()): string[] | null {
  if (!dayOffAllowed(day, now) || days.includes(day) || days.length >= DAYS_OFF_MAX) return null;
  return [...days, day].sort();
}

/** "Thu, Nov 26", or "Wed, Jan 6, 2027" when the day is not in this year. */
export function dayOffLabel(day: string, now: Date = new Date()): string {
  const sameYear = day.slice(0, 4) === dayOffBounds(now).min.slice(0, 4);
  // DEC-357 (review): in the reader's language, as sellerDelivery.ts fmt() does ("jue, 26 nov" in Spanish).
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }),
  });
}

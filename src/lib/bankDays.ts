/**
 * BANK DAYS (audit 12-27, MOQ-01). Stripe stamps a payout's arrival_date at midnight UTC: it is a calendar DAY, not a
 * moment. Printed in Louisiana's zone it read as the evening before, so Payout history and Money told people their
 * money came on a Sunday, on Thanksgiving or on Veterans Day. Every screen and file that shows or files a payout day
 * reads it here, in UTC, and never through the phone's zone. src/lib/bankDays.test.ts.
 */

/** "Fri, Oct 23" / "vie, 23 oct": the day Stripe says the money reaches the bank, the same on every phone. */
export function bankDayLabel(unixSeconds: number, lang: "en" | "es" = "en"): string {
  return new Date(unixSeconds * 1000).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

/** "2026-10-23": the same day, for a file. */
export const bankDayIso = (unixSeconds: number): string => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

/** The year a payout belongs to: the year of the day it reached the bank. */
export const bankDayYear = (unixSeconds: number): number => new Date(unixSeconds * 1000).getUTCFullYear();

/** The nth `weekday` (0 = Sunday) of a month (0 = January); n = -1 is the last one. Returns the day of the month. */
function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  if (n > 0) return 1 + ((weekday - new Date(year, month, 1).getDay() + 7) % 7) + (n - 1) * 7;
  const last = new Date(year, month + 1, 0);
  return last.getDate() - ((last.getDay() - weekday + 7) % 7);
}

/** Fixed-date Federal Reserve holidays, [month (0 = January), day]. */
const FIXED: readonly [number, number][] = [[0, 1], [5, 19], [6, 4], [10, 11], [11, 25]];
/** The moving ones, [month, weekday, nth]: MLK, Presidents, Memorial, Labor, Columbus, Thanksgiving. */
const MOVING: readonly [number, number, number][] = [[0, 1, 3], [1, 1, 3], [4, 1, -1], [8, 1, 1], [9, 1, 2], [10, 4, 4]];

/**
 * A day US banks take no deposits. The Federal Reserve's rule: a fixed holiday that falls on a Sunday is kept on the
 * Monday; one that falls on a Saturday is not moved (banks are open that Friday). `d` is read as a local calendar day.
 */
export function isBankHoliday(d: Date): boolean {
  const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  if (MOVING.some(([mm, wd, n]) => mm === m && nthWeekday(y, mm, wd, n) === day)) return true;
  if (FIXED.some(([mm, dd]) => mm === m && dd === day)) return true;
  if (d.getDay() !== 1) return false;
  const sunday = new Date(y, m, day - 1);
  return FIXED.some(([mm, dd]) => mm === sunday.getMonth() && dd === sunday.getDate());
}

const isBankDay = (d: Date): boolean => d.getDay() !== 0 && d.getDay() !== 6 && !isBankHoliday(d);

/** Two bank days from today (Stripe's standard US arrival for a daily payout), as a local calendar day. */
export function twoBusinessDaysFrom(now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let left = 2;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (isBankDay(d)) left--;
  }
  return d;
}

/**
 * JFI-17 (Jobs find audit 12-27): "During my hours" checked only the first day of an "any day this week" job, so a Helpr
 * free on Wednesday never saw a job that could be done on Wednesday.
 *
 * @mutate src/lib/jobDateWindow.ts |   const last = jobLastDay(job)?.slice(0, 10);\n  if (!last \|\| !job?.date_needed) return []; |   const last = job?.date_needed?.slice(0, 10);\n  if (!last \|\| !job?.date_needed) return [];
 * @mutate src/lib/jobFitsHours.ts |     if (daysOff.includes(day)) return false; |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { jobDaysLeft } from "@/lib/jobDateWindow";
import { jobFitsHours, type HoursSlot } from "@/lib/jobFitsHours";

const week = (days: number[], from = "09:00:00", to = "17:00:00"): HoursSlot[] =>
  Array.from({ length: 7 }, (_, d) => ({ day_of_week: d, is_available: days.includes(d), start_time: from, end_time: to }));
// Sunday, Dec 27 2054 is a Sunday too (28 years on, same calendar as 2026).
const SUN = "2054-12-27", WED = "2054-12-30", SAT = "2055-01-02";
const anyDay = { date_needed: SUN, date_window_end: SAT, start_time: null };
const at = (iso: string) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); };
afterEach(() => vi.useRealTimers());

describe("During my hours", () => {
  it("an any-day job fits when one of its days is a working day", () => {
    at("2054-12-27T18:00:00Z");
    expect(jobFitsHours(anyDay, week([3]), [])).toBe(true);
    for (const d of [0, 1, 2, 3, 4, 5, 6]) expect(jobFitsHours(anyDay, week([d]), []), `day ${d}`).toBe(true);
    expect(jobFitsHours(anyDay, week([]), [])).toBe(false);
    // One fixed day still has to be the right one.
    expect(jobFitsHours({ date_needed: WED }, week([3]), [])).toBe(true);
    expect(jobFitsHours({ date_needed: WED }, week([4]), [])).toBe(false);
  });

  it("a day marked off, or already gone, does not count", () => {
    at("2054-12-27T18:00:00Z");
    expect(jobFitsHours(anyDay, week([3]), [WED])).toBe(false);
    expect(jobFitsHours(anyDay, week([3, 4]), [WED])).toBe(true);
    at("2055-01-01T18:00:00Z"); // Friday: Wednesday is behind us.
    expect(jobFitsHours(anyDay, week([3]), [])).toBe(false);
    expect(jobFitsHours(anyDay, week([6]), [])).toBe(true);
  });

  it("the day is Louisiana's: late evening there is already tomorrow in UTC", () => {
    at("2054-12-31T05:30:00Z"); // 11:30 PM Wednesday in Louisiana
    expect(jobDaysLeft(anyDay)[0]).toBe(WED);
    expect(jobFitsHours(anyDay, week([3]), [])).toBe(true);
    at("2054-12-31T06:30:00Z"); // 12:30 AM Thursday
    expect(jobFitsHours(anyDay, week([3]), [])).toBe(false);
  });

  it("the start time has to be in that day's hours, whichever way the time is written", () => {
    at("2054-12-27T18:00:00Z");
    const j = (start_time: string) => ({ date_needed: WED, start_time });
    expect(jobFitsHours(j("17:00:00"), week([3], "09:00", "17:00"), [])).toBe(true);
    expect(jobFitsHours(j("17:30"), week([3]), [])).toBe(false);
    expect(jobFitsHours(j("08:59"), week([3]), [])).toBe(false);
  });

  it("no weekly hours saved: only the days marked off count", () => {
    at("2054-12-27T18:00:00Z");
    expect(jobFitsHours({ date_needed: WED }, [], [])).toBe(true);
    expect(jobFitsHours({ date_needed: WED }, [], [WED])).toBe(false);
  });
});

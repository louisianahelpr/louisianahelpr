/**
 * MOQ-01 (audit 12-27): Stripe's payout day is a calendar day stamped at midnight UTC. In Louisiana it printed as the
 * day before (Sundays, Thanksgiving, Veterans Day), and a Jan 1 payout was filed under the old year.
 *
 * @mutate src/lib/bankDays.ts | { timeZone: "UTC", weekday | { weekday
 * @mutate src/lib/bankDays.ts | .getUTCFullYear() | .getFullYear()
 * @mutate src/lib/bankDays.ts | d.getDay() !== 6 && !isBankHoliday(d) | d.getDay() !== 6
 * @mutate src/lib/bankDays.ts |   if (d.getDay() !== 1) return false; |   return false;
 */
import { afterAll, describe, expect, it } from "vitest";
import { bankDayIso, bankDayLabel, bankDayYear, isBankHoliday, twoBusinessDaysFrom } from "@/lib/bankDays";
import { buildPayoutsCsv } from "@/components/profile/earningsTab/payoutsCsv";
import { pageCoversYear } from "@/components/profile/earningsTab/payoutsForYear";
import { payoutNextStep } from "@/pages/profile/PayoutHistory";
import { availableLine } from "@/components/profile/earningsTab/WalletCard";

const ORIGINAL_TZ = process.env.TZ;
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const sec = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000;
const payout = (arrival_date: number, status = "paid") => ({ id: "po_1", amount: 5_000, currency: "usd", status, arrival_date, method: "standard", created: arrival_date - 86_400, description: null });
const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

describe.each(["America/Chicago", "America/Los_Angeles", "UTC", "Asia/Tokyo"])("payout days on a phone in %s", (tz) => {
  // Year end, both 2026 clock changes (Mar 8, Nov 1) and the days beside them, and the audit's own days.
  it.each([
    [2026, 12, 28, "Mon, Dec 28"], [2027, 1, 4, "Mon, Jan 4"], [2026, 12, 31, "Thu, Dec 31"],
    [2026, 3, 6, "Fri, Mar 6"], [2026, 3, 9, "Mon, Mar 9"], [2026, 10, 30, "Fri, Oct 30"], [2026, 11, 2, "Mon, Nov 2"],
    [2026, 11, 27, "Fri, Nov 27"], [2026, 11, 12, "Thu, Nov 12"],
  ])("%i-%i-%i reads %s everywhere", (y, m, d, words) => {
    process.env.TZ = tz;
    const s = sec(y, m, d);
    expect(bankDayLabel(s)).toBe(words);
    expect(payoutNextStep({ status: "in_transit", arrival_date: s })?.step.by).toBe(`arrives about ${words}`);
    expect(availableLine({ connected: true, payouts_enabled: true, available: [], pending: [], instant_available: [], payouts: [payout(s, "in_transit")] })).toBe(`sent to your bank · arrives ${words}`);
    expect(bankDayIso(s)).toBe(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  });

  it("a payout is filed under the year it reached the bank, and the CSV agrees with the screen", () => {
    process.env.TZ = tz;
    const [dec, jan] = [sec(2026, 12, 31), sec(2027, 1, 1)];
    expect([bankDayYear(dec), bankDayYear(jan)]).toEqual([2026, 2027]);
    expect(buildPayoutsCsv([payout(jan), payout(dec)], 2026).rows.map((p) => p.arrival_date)).toEqual([dec]);
    expect(buildPayoutsCsv([payout(jan), payout(dec)], 2027).csv).toContain("2027-01-01");
    expect(pageCoversYear([payout(jan)], true, 2027)).toBe(false);
    expect(pageCoversYear([payout(dec)], true, 2027)).toBe(true);
  });

  it("two bank days from today is never a weekend or a bank holiday", () => {
    process.env.TZ = tz;
    expect(ymd(twoBusinessDaysFrom(new Date(2026, 11, 30, 21)))).toBe("2027-1-4"); // Wed Dec 30: Thu, then past Jan 1
    expect(ymd(twoBusinessDaysFrom(new Date(2026, 10, 24, 9)))).toBe("2026-11-27"); // Tue before Thanksgiving
    expect(ymd(twoBusinessDaysFrom(new Date(2026, 10, 9, 9)))).toBe("2026-11-12"); // Mon before Veterans Day
    expect(ymd(twoBusinessDaysFrom(new Date(2026, 2, 6, 23)))).toBe("2026-3-10"); // Fri before the clocks change
    expect(ymd(twoBusinessDaysFrom(new Date(2026, 9, 30, 23)))).toBe("2026-11-3");
  });
});

describe("bank holidays (Federal Reserve)", () => {
  const holidays = (year: number) => {
    const out: string[] = [];
    for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) if (isBankHoliday(d) && d.getDay() % 6 !== 0) out.push(`${d.getMonth() + 1}/${d.getDate()}`);
    return out;
  };
  it("2026: July 4 is a Saturday, so no weekday stands in for it", () => {
    expect(holidays(2026)).toEqual(["1/1", "1/19", "2/16", "5/25", "6/19", "9/7", "10/12", "11/11", "11/26", "12/25"]);
  });
  it("2027: July 4 is a Sunday, kept on Monday July 5; June 19 and Christmas are Saturdays", () => {
    expect(holidays(2027)).toEqual(["1/1", "1/18", "2/15", "5/31", "7/5", "9/6", "10/11", "11/11", "11/25"]);
  });
});

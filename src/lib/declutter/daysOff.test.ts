/**
 * NIGHT-SET-Declutterse-5: days off are today (Louisiana) up to a year out, and a day not in this year shows its year.
 *
 * @mutate src/lib/declutter/daysOff.ts |   return day >= min && day <= max; |   return day <= max;
 * @mutate src/lib/declutter/daysOff.ts |   last.setUTCDate(last.getUTCDate() + 365); |   last.setUTCDate(last.getUTCDate() + 3650);
 * @mutate src/lib/declutter/daysOff.ts | ...(sameYear ? {} : { year: "numeric" }), | ...{},
 * @mutate src/lib/declutter/daysOff.ts |   if (!dayOffAllowed(day, now) \|\| days.includes(day) \|\| days.length >= DAYS_OFF_MAX) return null; |   if (!day \|\| days.includes(day) \|\| days.length >= DAYS_OFF_MAX) return null;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { dayOffAllowed, dayOffBounds, dayOffLabel, withDayOff } from "./daysOff";

// 2026-10-31 01:00 UTC is still Oct 30 in Louisiana.
const NOW = new Date("2026-10-31T01:00:00Z");

describe("Declutterse-5: days off", () => {
  it("run from today in Louisiana to a year out", () => {
    expect(dayOffBounds(NOW)).toEqual({ min: "2026-10-30", max: "2027-10-30" });
  });

  it("a past day or one past the year is refused; today and the last day are taken", () => {
    expect(dayOffAllowed("2020-01-01", NOW)).toBe(false);
    expect(dayOffAllowed("2026-10-29", NOW)).toBe(false);
    expect(dayOffAllowed("2026-10-30", NOW)).toBe(true);
    expect(dayOffAllowed("2027-10-30", NOW)).toBe(true);
    expect(dayOffAllowed("2027-10-31", NOW)).toBe(false);
    expect(dayOffAllowed("", NOW)).toBe(false);
  });

  it("shows the year only when the day is not in this year", () => {
    expect(dayOffLabel("2026-11-26", NOW)).toBe("Thu, Nov 26");
    expect(dayOffLabel("2027-01-06", NOW)).toBe("Wed, Jan 6, 2027");
  });

  it("FTUD-344: a picked day is added at once, by the rule; a refused, repeated or 61st day is not", () => {
    expect(withDayOff(["2026-11-26"], "2026-11-02", NOW)).toEqual(["2026-11-02", "2026-11-26"]);
    expect(withDayOff([], "2026-10-29", NOW)).toBeNull();
    expect(withDayOff([], "2027-10-31", NOW)).toBeNull();
    expect(withDayOff(["2026-11-02"], "2026-11-02", NOW)).toBeNull();
    expect(withDayOff(Array.from({ length: 60 }, (_, i) => `2027-0${1 + (i % 9)}-${String(10 + Math.floor(i / 9)).padStart(2, "0")}`), "2026-11-02", NOW)).toBeNull();
  });

  it("the date box adds by the rule, with no separate Add button", () => {
    const card = blankComments(readFileSync(resolve(__dirname, "../../components/declutter/SellerDeliverySettings.tsx"), "utf8"));
    expect(card).toContain("const next = withDayOff(daysOff, e.target.value);");
    expect(card).not.toContain('t("lp.sd.addDayOff")');
    expect(card).toContain("min={dayOffBounds().min} max={dayOffBounds().max}");
    expect(card).toContain("{dayOffLabel(d)}");
  });
});

/**
 * Audit 12-27 PUB-03: after Christmas the lights list still sent families to ticketed drives and one-night festivals with
 * no posted 2026 date. Those leave the list by themselves after Christmas Day; the free house displays stay through
 * December 31 under a note that says some may already be over.
 *
 * @mutate src/content/holidayHub/holidayHub.mjs | "category" in item \|\| item.cost === "paid" ? | "category" in item ?
 * @mutate src/content/holidayHub/holidayHub.mjs | item.listedThrough ?? HOLIDAY_SEASON_END | HOLIDAY_SEASON_END
 * @mutate src/pages/info/holidays/HolidayHub.tsx | undatedLightsMayBeOver(today) ? W.undatedLightsNoteLate : W.undatedLightsNote | W.undatedLightsNote
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_WORDS, filterLights, isOver } from "@/content/holidayHub/holidayHub.mjs";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
import HolidayHub from "@/pages/info/holidays/HolidayHub";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const listed = (day: string) => new Set(filterLights(HOLIDAY_LIGHTS, {}, day).map((l) => l.id));
/** Ticketed with no date (Bridge Point, Noël Acadien, Carmela's, Dark Woods), then the one-night or Christmas-Day ones. */
const GONE = ["L008", "L010", "L075", "L082", "L003", "L011", "L012", "L054"];

describe("PUB-03: ended light displays drop off by themselves", () => {
  it("the ticketed and one-night ones are listed through Christmas Day and gone the day after", () => {
    const [on, after] = [listed("2026-12-25"), listed("2026-12-26")];
    expect(GONE.filter((id) => !on.has(id))).toEqual([]);
    expect(GONE.filter((id) => after.has(id))).toEqual([]);
  });

  it("no undated display that charges is listed after Christmas, and none at all in January", () => {
    expect(HOLIDAY_LIGHTS.filter((l) => l.tba && l.cost === "paid" && !isOver(l, "2026-12-26")).map((l) => l.id)).toEqual([]);
    expect(HOLIDAY_LIGHTS.filter((l) => l.tba && !isOver(l, "2026-12-31")).length).toBeGreaterThan(30);
    expect(HOLIDAY_LIGHTS.filter((l) => l.tba && !isOver(l, "2027-01-01")).map((l) => l.id)).toEqual([]);
  });

  it("the three with posted dates run through their own last day", () => {
    expect(["L050", "L051", "L052"].map((id) => ["2027-01-01", "2027-01-03", "2027-01-06", "2027-01-07"].map((d) => listed(d).has(id)))).toEqual([
      [true, true, false, false],
      [true, true, true, false],
      [true, false, false, false],
    ]);
  });

  it("the note over the undated ones follows the date", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const note = (day: string) => {
      vi.setSystemTime(new Date(`${day}T18:00:00Z`));
      const text = render(<MemoryRouter initialEntries={["/holidays"]}><HolidayHub /></MemoryRouter>).container.querySelector('[data-holiday-undated-section="lights"]')?.textContent ?? "";
      cleanup();
      return [text.includes(HOLIDAY_WORDS.undatedLightsNote), text.includes(HOLIDAY_WORDS.undatedLightsNoteLate)];
    };
    expect(note("2026-12-20")).toEqual([true, false]);
    expect(note("2026-12-28")).toEqual([false, true]);
  });
});

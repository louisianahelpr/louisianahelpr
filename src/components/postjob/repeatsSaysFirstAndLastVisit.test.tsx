/**
 * A3-107 (audit 11-01): on Repeats, days Mon + Thu with start date Tue Nov 3, the series silently began Thu Nov 5:
 * step 5 said only "8 visits · $80 in labor". It now says the first and last visit, and that the start date picked
 * isn't one of the days.
 *
 * @mutate src/components/postjob/RecurringSchedulePicker.tsx |             {dates[0] !== startDate && startDate ? ` ${tr("pjm.rep.notADay", { date: formatJobDateYear(startDate) })}` : ""} |
 * @mutate src/lib/i18n/enPostJobMore.ts | "First visit {first} · last {last}" | "First visit {first}"
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { RecurringSchedulePicker } from "./RecurringSchedulePicker";

const noop = () => {};
const line = (startDate: string, days: number[], weeks: number) => {
  render(<RecurringSchedulePicker days={days} setDays={noop} weeks={weeks} setWeeks={noop} startDate={startDate} budget={10} splitOk={false} setSplitOk={noop} />);
  return document.querySelector("[data-series-first-last]")?.textContent ?? null;
};

describe("A3-107: Repeats says the first and last visit", () => {
  // formatJobDateYear adds the year to a date outside the current one, so the clock is fixed beside the dates.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-20T15:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("Mon + Thu from Tue Nov 3 for 4 weeks: first Thu Nov 5, last Mon Nov 30, and the Tuesday is not a visit", () => {
    expect(line("2026-11-03", [1, 4], 4)).toBe("First visit Thu, Nov 5 · last Mon, Nov 30 (Tue, Nov 3 isn't one of the days)");
  });
  it("a start date on a chosen day says nothing more", () => {
    expect(line("2026-11-02", [1], 2)).toBe("First visit Mon, Nov 2 · last Mon, Nov 9");
  });
  it("a series that runs into next year says the year on the visit that is in it", () => {
    vi.setSystemTime(new Date("2026-12-20T15:00:00Z"));
    expect(line("2026-12-28", [1], 2)).toBe("First visit Mon, Dec 28 · last Mon, Jan 4, 2027");
  });

  // MOQ-13: this step and the price step say the same about sales tax, from the category AND the poster's answer.
  // @mutate src/components/postjob/LogisticsSection.tsx | taxed={isLaborTaxable(category, taxKind)} | taxed={isLaborTaxable(category)}
  // @mutate src/pages/post-job/FormStep.tsx |             taxKind={form.taxKind}\n            selectedPetIds | selectedPetIds
  it("taxed work says plus sales tax beside the price of a visit; other work says nothing", () => {
    const text = (taxed: boolean) => render(<RecurringSchedulePicker days={[1]} setDays={noop} weeks={2} setWeeks={noop} startDate="2026-11-02" budget={50} splitOk={false} setSplitOk={noop} taxed={taxed} />).container.textContent?.replace(/\s+/g, " ");
    expect(text(true)).toContain("$50 per visit, plus sales tax. You pay for each later visit a few days before it");
    expect(text(false)).toContain("$50 per visit. You pay for each later visit a few days before it");
    expect(readFileSync("src/components/postjob/LogisticsSection.tsx", "utf8")).toContain("taxed={isLaborTaxable(category, taxKind)}");
    const form = readFileSync("src/pages/post-job/FormStep.tsx", "utf8");
    const call = form.slice(form.indexOf("<LogisticsSection"), form.indexOf("/>", form.indexOf("<LogisticsSection")));
    expect(call).toContain("taxKind={form.taxKind}");
  });
});

/**
 * JOB-518 (audit 1216): a series job's pay is per visit, and on a phone the feed hid that the job repeats at all.
 * - The feed row says it repeats at every width (the chip was `hidden` below 400px).
 * - The money chip tells a screen reader " a visit" (the figure stays alone on screen, owner 2026-11-27).
 * - The job sheet says "for each visit · N visits" under the Helpr's pay.
 * @mutate src/components/dashboard/JobPrice.tsx | {perVisit && <span className="sr-only" data-per-visit=""> | {<span className="sr-only" data-per-visit="">
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));
vi.mock("@/components/dashboard/helprTakeHome", () => ({ JobPriceTakeHome: () => <span data-job-price-take-home="">$36</span> }));

import JobCard from "@/components/dashboard/JobCard";
import { JobDetailTitleRow } from "@/components/dashboard/jobDetailDialog/JobDetailTitleRow";
import type { EnrichedJob } from "@/components/dashboard/types";
import { seriesVisitCount } from "@/lib/seriesVisitCount";

const base = {
  id: "j1", title: "Lawn care", description: "Mow the front", category: "yard_work", budget: 40, location: "Lafayette, LA", status: "open",
  expires_at: null, boost_expires_at: null, boosted_at: null, created_at: "2026-12-10T12:00:00Z", updated_at: "2026-12-10T12:00:00Z",
  is_urgent: false, urgent_fee: 0, is_group_job: false, helpers_needed: 1, date_needed: "2032-11-29", date_window_end: null,
  start_time: "09:00", is_flexible_schedule: false, photos: [], customer_id: "poster-1",
};
const series = { ...base, is_recurring: true, recurrence_interval: "weekly", recurrence_days: [1], recurrence_weeks: 4 } as unknown as EnrichedJob;
const oneOff = base as unknown as EnrichedJob;

const card = (job: EnrichedJob) => render(
  <MemoryRouter>
    <JobCard job={job} variant="default" currentUserId="helpr-1" effectiveFee={12} onApply={() => {}} onReport={() => {}} onSelect={() => {}} />
  </MemoryRouter>,
).container;

describe("JOB-518: series jobs say they repeat and pay per visit", () => {
  it("the feed row's repeat words show at every width", () => {
    const chip = card(series).querySelector("[data-repeat-chip]")!;
    expect(chip).not.toBeNull();
    expect(chip.className.split(" ")).not.toContain("hidden");
    // Quiet list (owner 2026-12-21): the row is words alone, shown at every width, so no icon and no width rule on them.
    expect(chip.innerHTML).not.toMatch(/not-sr-only|hidden/);
    expect(chip.textContent).toMatch(/Repeats:/);
    expect(chip.textContent).toMatch(/visits/);
  });

  it("the money chip tells a screen reader the figure is a visit's pay, for a series only", () => {
    expect(card(series).querySelector(".money-chip [data-per-visit]")?.textContent).toBe(" a visit");
    expect(card(oneOff).querySelector(".money-chip [data-per-visit]")).toBeNull();
  });

  it("the job sheet says 'for each visit · N visits' under a Helpr's pay", () => {
    const n = seriesVisitCount(series)!;
    expect(n).toBeGreaterThan(1);
    const props = { hero: null, viewerUserId: "helpr-1", descExpanded: false, setDescExpanded: () => {}, commissionPercent: 12, helpers: 1 };
    const { container } = render(<JobDetailTitleRow {...props} job={series} />);
    expect(container.querySelector("[data-per-visit-line]")?.textContent).toBe(`for each visit · ${n} visits`);
    const one = render(<JobDetailTitleRow {...props} job={oneOff} />).container;
    expect(one.querySelector("[data-per-visit-line]")).toBeNull();
  });
});

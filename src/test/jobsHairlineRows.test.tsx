/**
 * Design audit A J2/J3 (owner approved 11-08, change 1 of 5): the Jobs feed is hairline ROWS, not white cards.
 * Every feed card is a row: no box, fill, radius or shadow, one full-width bottom hairline.
 * Owner 2026-12-21 (Quiet list): no thumb, no photo hero, no badge pills. Urgent, Boosted and Recommended are plain
 * words in the row's one grey line. The pre-boot Browse shell mirrors the row (browseShellCards.test.tsx).
 *
 * @mutate src/components/dashboard/JobCard.tsx |   const row = !bare; |   const row = false;
 * @mutate src/index.css | [data-feed-card][data-feed-row] {\n  background-color: transparent !important; | [data-feed-card][data-feed-row] {\n  background-color: hsl(var(--card)) !important
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { blankComments, blankCssComments } from "./helpers/blankNonCode";
import JobCard from "@/components/dashboard/JobCard";
import type { EnrichedJob } from "@/components/dashboard/types";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));

function job(overrides: Partial<EnrichedJob> = {}): EnrichedJob {
  return {
    id: "job-1", title: "Mow the front yard", description: "Front and back.", category: "yard_work", budget: 60,
    location: "Lafayette, LA", parish: "Lafayette", date_needed: jobLocalDateISO(0), start_time: null,
    created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    customer_id: "poster-1", is_urgent: true, urgent_fee: 0, is_group_job: false, helpers_needed: 1, is_recurring: false,
    ...overrides,
  } as unknown as EnrichedJob;
}
const draw = (j: EnrichedJob, extra: { bare?: boolean } = {}) =>
  render(<JobCard job={j} effectiveFee={0.15} onApply={vi.fn()} onReport={vi.fn()} onSelect={vi.fn()} recommended {...extra} />).container;

const css = blankCssComments(readFileSync("src/index.css", "utf8"));
const swipe = blankComments(readFileSync("src/components/dashboard/SwipeableJobCard.tsx", "utf8"));

describe("the Jobs feed is hairline rows (design audit A J2/J3, 11-08)", () => {
  afterEach(cleanup);

  it("a feed card is a row: no box, fill, radius or shadow; one bottom hairline; no thumb, photo or icon (owner 12-21)", () => {
    const root = draw(job()).querySelector<HTMLElement>("[data-feed-card]")!;
    expect(root.hasAttribute("data-feed-row")).toBe(true);
    const cls = root.className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["border-b", "border-border"]));
    expect(cls.filter((c) => /^(rounded|bg-|shadow)/.test(c) || c === "border")).toEqual([]);
    expect(root.querySelector("img, svg, [data-testid=job-card-media]")).toBeNull();
  });

  it("the stylesheet keeps a row unpainted in both themes, over the shared card rule", () => {
    const rule = (sel: string) => [...css.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)].find((m) => m[1].trim() === sel)?.[2] ?? "";
    const row = rule("[data-feed-card][data-feed-row]");
    expect(row).toMatch(/background-color:\s*transparent !important/);
    expect(row).toMatch(/box-shadow:\s*none !important/);
    expect(row).toMatch(/border-radius:\s*0 !important/);
    expect(row).toMatch(/border-bottom-color:\s*hsl\(var\(--border\)\) !important/);
    expect(rule(':root[data-theme="dark"] [data-feed-card][data-feed-row]')).toMatch(/background-color:\s*transparent !important/);
    // The swipe layer's clip would cut a row's hairline at rounded corners, so it has none.
    expect(swipe).not.toContain("rounded-2xl");
  });

  it("what applies is said in words in the grey line; nothing when nothing does", () => {
    const badges = (c: HTMLElement) => [...c.querySelectorAll("[data-job-row-meta] [data-job-badge]")].map((b) => b.getAttribute("data-job-badge"));
    expect(badges(draw(job({ isBoosted: true } as Partial<EnrichedJob>)))).toEqual(["urgent", "boosted", "recommended"]);
    cleanup();
    const urgent = draw(job());
    expect(urgent.querySelectorAll("[data-job-badge]")).toHaveLength(2);
    expect(badges(urgent)).toEqual(["urgent", "recommended"]);
    expect(urgent.querySelector("[data-job-row-meta]")?.textContent).toContain("· Urgent");
    cleanup();
    const quiet = render(<JobCard job={job({ is_urgent: false, date_needed: jobLocalDateISO(5), created_at: "2026-01-01T00:00:00Z" })} effectiveFee={0.15} onApply={vi.fn()} onReport={vi.fn()} onSelect={vi.fn()} />).container;
    expect(quiet.querySelectorAll("[data-job-badge]")).toHaveLength(0);
  });

  it("a job with photos is the same plain row; only the map pin card keeps a box", () => {
    const c = draw(job({ photos: ["https://example.test/a.jpg"] } as Partial<EnrichedJob>));
    expect(c.querySelector<HTMLElement>("[data-feed-card]")!.hasAttribute("data-feed-row")).toBe(true);
    expect(c.querySelector("img")).toBeNull();
    cleanup();
    expect(draw(job(), { bare: true }).querySelector("[data-feed-row]")).toBeNull();
  });
});

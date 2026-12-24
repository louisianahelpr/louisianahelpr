/**
 * JOB-593: the Reports queue chip said "23h to SLA" / "2d overdue", review reports wore a Clock, and Jobs, Declutter,
 * Shops and Homes reports could not be told apart. JOB-595: the dispute card's over-5-days badge said "Chargeback risk".
 * @mutate src/components/admin/adminReports/reportRowBits.tsx | label: `Answer within ${ | label: `SLA in ${
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { slaInfo, typeIcon } from "@/components/admin/adminReports/reportRowBits";
import { ofKind } from "@/components/admin/adminReports/reportKinds";
import { slaBadge } from "@/components/admin/adminDisputes/adminDisputesHelpers";

const NOW = new Date("2026-12-16T12:00:00Z").getTime();
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();

describe("JOB-593: report chips in plain words", () => {
  afterEach(() => vi.useRealTimers());

  it("says Answer within / hours late / days late, never SLA or overdue", () => {
    vi.useFakeTimers({ now: NOW });
    expect(slaInfo(hoursAgo(1)).label).toBe("Answer within 23h");
    expect(slaInfo(hoursAgo(30)).label).toBe("6 hours late");
    expect(slaInfo(hoursAgo(24 + 72)).label).toBe("3 days late");
    for (const h of [1, 30, 96, 500]) expect(slaInfo(hoursAgo(h)).label).not.toMatch(/SLA|overdue/);
  });

  it("a review report wears the Star, not the Clock", () => {
    const { container } = render(<>{typeIcon("review")}</>);
    expect(container.querySelector("svg")?.getAttribute("class")).toMatch(/lucide-star/);
  });

  it("the kind chips filter by reported_type", () => {
    const rows = ["job", "application", "user", "message", "review", "declutter_item", "declutter_review", "shop_item", "home_listing", "support"].map((t) => ({ reported_type: t }));
    const types = (k: Parameters<typeof ofKind>[1]) => ofKind(rows, k).map((r) => r.reported_type);
    expect(types("all")).toHaveLength(rows.length);
    expect(types("jobs")).toEqual(["job", "application"]);
    expect(types("people")).toEqual(["user"]);
    expect(types("reviews")).toEqual(["review", "declutter_review"]);
    expect(types("declutter")).toEqual(["declutter_item"]);
    expect(types("shops")).toEqual(["shop_item"]);
    expect(types("homes")).toEqual(["home_listing"]);
  });
});

describe("JOB-595: the oldest dispute badge", () => {
  afterEach(() => vi.useRealTimers());
  it("says how old it is and to decide, not Chargeback risk", () => {
    vi.useFakeTimers({ now: NOW });
    const { container } = render(<>{slaBadge(hoursAgo(24 * 6))}</>);
    expect(container.textContent).toContain("6 days old, decide soon");
    expect(container.textContent).not.toMatch(/Chargeback/);
  });
});

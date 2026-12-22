// JOB-336: Money > Earned counts cancellation fees, crew block fees and delivery pay (never tips, which have their own
// figure) and says how much of the total they are.
// @mutate src/lib/otherEarnings.ts | if (r.kind === "tip") return sum; | 
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { otherEarnedCents, type OtherEarningRow } from "@/lib/otherEarnings";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";

const row = (kind: OtherEarningRow["kind"], date: string, net: number): OtherEarningRow => ({
  kind, source_id: `${kind}-${date}`, job_id: null, date_completed: date, job_title: null, category: null, parish: null, gross_budget: net, platform_fee: 0, net_payout: net,
});
const rows = [row("tip", "2026-06-05", 10), row("cancellation_fee", "2026-06-05", 22.5), row("crew_block_fee", "2026-06-04", 15), row("delivery_pay", "2026-01-02", 26.3)];

afterEach(cleanup);

describe("JOB-336: the paid extras in Earned", () => {
  it("adds fees and delivery pay, never tips", () => {
    expect(otherEarnedCents(rows, null)).toBe(2250 + 1500 + 2630);
  });
  it("counts the range's first day and nothing before it", () => {
    expect(otherEarnedCents(rows, new Date(2026, 5, 4).getTime())).toBe(3750);
    expect(otherEarnedCents(rows, new Date(2026, 5, 5).getTime())).toBe(2250);
  });
  it("names them under the figure, and stays quiet with none", () => {
    const card = (otherCents: number) => <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={63.8} otherCents={otherCents} jobCount={0} tipsDollars={0} tipCount={0} inProgressCount={0} />;
    const { rerender } = render(card(6380));
    expect(screen.getByText("Includes $63.80 in cancellation fees and delivery pay")).toBeTruthy();
    rerender(card(0));
    expect(screen.queryByText(/Includes/)).toBeNull();
  });
});

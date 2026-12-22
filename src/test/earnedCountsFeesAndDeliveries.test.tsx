// JOB-336: Money > Earned counts cancellation fees, crew block fees and delivery pay (never tips or sales, which have their
// own figures) and says how much of the total they are.
// @mutate src/lib/otherEarnings.ts | if (!EARNED_KINDS.includes(r.kind)) return sum; | 
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { otherEarnedCents, type OtherEarning } from "@/lib/otherEarnings";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";

const row = (kind: OtherEarning["kind"], date: string, net: number): OtherEarning => ({
  kind, date_paid: date, title: null, amount: net,
});
const rows = [row("tip", "2026-06-05", 10), row("sale", "2026-06-05", 40), row("referral", "2026-06-05", 10), row("cancellation_fee", "2026-06-05", 22.5), row("crew_block_fee", "2026-06-04", 15), row("delivery", "2026-01-02", 26.3)];

afterEach(cleanup);

describe("JOB-336: the paid extras in Earned", () => {
  it("adds fees and delivery pay, never tips, sales or referrals", () => {
    expect(otherEarnedCents(rows, null)).toBe(2250 + 1500 + 2630);
  });
  it("counts the range's first day and nothing before it", () => {
    expect(otherEarnedCents(rows, new Date(2026, 5, 4).getTime())).toBe(3750);
    expect(otherEarnedCents(rows, new Date(2026, 5, 5).getTime())).toBe(2250);
  });
  it("names them under the figure, and stays quiet with none", () => {
    const card = (otherCents: number) => <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={63.8} otherCents={otherCents} jobCount={0} tipsDollars={0} tipCount={0} inProgressCount={0} />;
    const { rerender } = render(card(6380));
    expect(screen.getByText("Includes $63.80 in cancellation and delivery pay")).toBeTruthy();
    rerender(card(0));
    expect(screen.queryByText(/Includes/)).toBeNull();
  });
});

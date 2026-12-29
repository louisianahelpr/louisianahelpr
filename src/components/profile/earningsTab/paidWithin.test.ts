/**
 * MOQ-09 (12-28): Money's "This year" and the yearly earnings file dated the same job differently: the page by its
 * approval, the file by the day its pay was sent. Both now go by the day the pay was sent.
 *
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts | new Date(t.paid_at ?? t.created_at).getTime() >= sinceMs | true
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts | job.payout_scheduled_at ?? job.poster_completed_at | job.poster_completed_at
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts | const NEVER_KEPT: readonly string[] = ["failed", "canceled", "reversal_cleared"]; | const NEVER_KEPT: readonly string[] = ["failed"];
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts | job.payment_status === "payout_pending" ? Math.max(due, nowMs) : due | due
 * @mutate src/components/profile/EarningsTab.tsx | firstPayoutFee, rangeLedger); | firstPayoutFee, payoutLedger);
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { earnedDollarsWithLedger, paidWithin, rangeStartMs } from "./earningsTabHelpers";
import type { PayoutLedgerRow } from "./types";

const NEW_YEAR = rangeStartMs("year", new Date(2027, 0, 5))!;
const job = (id: string, over: Record<string, unknown> = {}) => ({
  id, status: "completed", payment_status: "released", budget: 100, helper_fee_percent: 10, helper_fee_flat_cents: null, is_group_job: false,
  created_at: "2026-12-01T18:00:00Z", helper_completed_at: "2026-12-30T17:00:00Z", poster_completed_at: "2026-12-30T18:00:00Z", payout_scheduled_at: "2027-01-02T18:00:00Z", ...over,
});
const sent = (job_id: string, paid_at: string, amount_cents: number, over: Partial<PayoutLedgerRow> = {}): PayoutLedgerRow => ({
  id: `${job_id}-${paid_at}`, job_id, amount_cents, platform_fee_cents: 0, status: "paid", created_at: paid_at, paid_at, failed_at: null, failure_reason: null, stripe_transfer_id: null, jobs: null, ...over,
});
const year = (jobs: ReturnType<typeof job>[], ledger: PayoutLedgerRow[]) => {
  const r = paidWithin(jobs, ledger, NEW_YEAR, new Date(2027, 0, 5).getTime());
  return { ids: r.jobs.map((j) => j.id), dollars: earnedDollarsWithLedger(r.jobs as never, 10, 0, r.ledger) };
};

describe("a job counts in the range its pay was sent in", () => {
  it("approved Dec 30, paid Jan 2: this year's; approved and paid in December: last year's", () => {
    expect(year([job("nye"), job("dec")], [sent("nye", "2027-01-02T18:00:00Z", 9000), sent("dec", "2026-12-24T18:00:00Z", 9000)])).toEqual({ ids: ["nye"], dollars: 90 });
  });

  it("not sent yet, or a payout that failed: the day it is due", () => {
    const waiting = { payment_status: "payout_pending" };
    expect(year([job("due", waiting)], [])).toEqual({ ids: ["due"], dollars: 90 });
    expect(year([job("due", waiting)], [sent("due", "2026-12-31T18:00:00Z", 9000, { status: "failed" })])).toEqual({ ids: ["due"], dollars: 90 });
  });

  it("due Dec 20 and still waiting for a bank on Jan 5: it can only be paid this year, so it counts this year", () => {
    const late = { payout_scheduled_at: "2026-12-20T18:00:00Z" };
    expect(year([job("wait", { ...late, payment_status: "payout_pending" })], [])).toEqual({ ids: ["wait"], dollars: 90 });
    // Released back then, with no payout row (before the ledger): paid in December.
    expect(year([job("then", late)], [])).toEqual({ ids: [], dollars: 0 });
  });

  it.each(["canceled", "reversal_cleared"] as const)("a %s payout sent again counts once, in the range and over a lifetime", (status) => {
    const ledger = [sent("r", "2027-01-02T18:00:00Z", 9000, { status }), sent("r", "2027-01-04T18:00:00Z", 9000)];
    expect(year([job("r")], ledger)).toEqual({ ids: ["r"], dollars: 90 });
    expect(earnedDollarsWithLedger([job("r")] as never, 10, 0, ledger)).toBe(90);
    // Not sent again yet: the pay is waiting, not paid twice and not lost.
    expect(year([job("r", { payment_status: "payout_pending" })], ledger.slice(0, 1))).toEqual({ ids: ["r"], dollars: 90 });
  });

  it("taken back and sent again next year: only what was kept of the payouts in the range", () => {
    const part = [sent("a", "2026-12-23T18:00:00Z", 9000, { status: "reversed", metadata: { amount_reversed_cents: 5000 } }), sent("a", "2027-02-01T18:00:00Z", 5000)];
    expect(year([job("a")], part)).toEqual({ ids: ["a"], dollars: 50 });
    const gone = sent("b", "2027-01-03T18:00:00Z", 9000, { status: "reversed", metadata: { amount_reversed_cents: 9000 } });
    expect(year([job("b")], [gone])).toEqual({ ids: [], dollars: 0 });
  });

  it("Lifetime is untouched, and the page prices the range from the range's payouts", () => {
    const jobs = [job("x")], ledger = [sent("x", "2026-12-24T18:00:00Z", 9000)];
    expect(paidWithin(jobs, ledger, null)).toEqual({ jobs, ledger });
    const page = readFileSync("src/components/profile/EarningsTab.tsx", "utf8");
    expect(page.length, "the real page was read").toBeGreaterThan(5_000);
    expect(page).toContain("earnedDollarsWithLedger(rangeJobs, helperFeeFallbackPct, firstPayoutFee, rangeLedger)");
  });
});

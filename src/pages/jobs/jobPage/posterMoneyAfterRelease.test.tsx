/**
 * THE POSTER'S FINISHED JOB SAYS IT WAS PAID AND RELEASED, WHEN THE PAY GOES OUT, AND WHERE THE RECEIPT IS.
 *
 * Audit 2026-10-28 (part 4 half 2 final leg, F32; shot p4j-disp-job-p1-375.png): after approving, the poster's
 * job page still read "Your budget $40" and nothing else, because payment_status 'payout_pending' (approved, the
 * Helpr's pay scheduled) had no line in PosterMoney. Now: "Job price", "Paid and released to your Helpr. Their pay
 * goes out <payout_scheduled_at, Louisiana time>.", and a link to the receipts.
 *
 * Since 2026-11-01 (owner: no budget card) the amount and a word sit in the header (PosterPrice) and these lines
 * under it (PosterMoneyNotes).
 *
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | const RELEASED = new Set(["payout_pending", "released"]); | const RELEASED = new Set(["released"]);
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |       {released && ( |       {false && (
 * F276: the link carries the job, so Receipts opens this job's receipt (src/pages/profile/moneyRecords.test.tsx).
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | to={`/profile?tab=receipts&job=${job.id}`} | to="/profile?tab=receipts"
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | released ? (waitsOnBank ? paidWaitsOnBankLine(waitsOnBank.firstName) : releasedLine(job)) | released ? releasedLine(job)
 * @mutate src/hooks/useHelprTakesTips.ts |   return a && !a.payoutReady ? { firstName: a.firstName } : null; |   return null;
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { JobPageRow } from "./useJobPage";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "p" }, profile: null }) }));
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
// F108: the Helpr's payout readiness comes from get_safe_profiles (useHelprTakesTips' read); stubbed per test.
const safe = vi.hoisted(() => ({ ready: true as boolean, error: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async () => (safe.error
      ? { data: null, error: { message: "boom" } }
      : { data: [{ user_id: "h", full_name: "Lexi Lombas", is_payout_ready: safe.ready, is_id_verified: true }], error: null })),
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// JOB-464: a released job reads the refund ledger for a part refund; none unless a test sets one.
const ledger = vi.hoisted(() => ({ cents: null as number | null }));
vi.mock("@/hooks/useJobRefundedCents", () => ({ useJobRefundedCents: (_id: string, on = true) => (on ? ledger.cents : null) }));

import { PosterPrice, PosterMoneyNotes } from "./JobPageParts";
import { __resetHelprTakesTipsCache } from "@/hooks/useHelprTakesTips";
// F105: the poster's refund numbers come from one Receipts read (usePosterJobRefund); these cards render without it.
vi.mock("@/hooks/usePosterJobRefund", () => ({ usePosterJobRefund: () => null }));

const row = (over: Partial<JobPageRow>): JobPageRow => ({
  id: "j", title: "AA5-AUDIT-1029 test clean", description: null, category: "cleaning", budget: 40, date_needed: null, start_time: null,
  is_flexible_schedule: false, location: null, customer_id: "p", helper_id: "h", status: "completed", payment_status: "payout_pending",
  urgent_fee: null, helpers_needed: 1, is_group_job: false, photos: [], helper_fee_flat_cents: 70, helper_fee_percent: 5, poster_fee_flat_cents: null,
  ...over,
});

// Owner 2026-11-01: no budget card. The amount and its word sit at the right of the page header (PosterPrice); what
// a word cannot say (the release, when the pay goes out, the receipt) is PosterMoneyNotes under the header.
const show = (job: JobPageRow) =>
  render(<MemoryRouter><PosterPrice job={job} /><PosterMoneyNotes job={job} total={0} loading={false} /></MemoryRouter>);
const price = () => document.querySelector("[data-poster-money]")!.textContent ?? "";
const notes = () => document.querySelector("[data-poster-money-notes]")?.textContent ?? "";

describe("the poster's money after the release (F32)", () => {
  it("approved, pay scheduled: $40 Released, paid and released, the payout time in Louisiana, the receipt link", () => {
    const at = new Date(Date.now() + 3 * 86_400_000);
    show(row({ payout_scheduled_at: at.toISOString() }));
    expect(price()).toBe("$40");
    const day = at.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
    expect(notes()).toContain(`Paid. Your Helpr's pay goes out ${day} at `);
    expect(notes()).not.toContain("Paid and released"); // area 11 L3
    expect(screen.getByRole("link", { name: "See your receipt" }).getAttribute("href")).toBe("/profile?tab=receipts&job=j");
  });

  // F108 (owner UI audit 2026-11-09): job 28f8cff5 said "on its way to their bank" while its Helpr had no bank yet.
  it("paid out but the Helpr has no bank yet: says they get paid once they add it, never 'on its way to their bank' (F108)", async () => {
    __resetHelprTakesTipsCache();
    safe.ready = false;
    show(row({ payment_status: "released" }));
    expect(await screen.findByText("Approved. Lexi gets paid as soon as they add their bank.")).toBeTruthy();
    expect(notes()).not.toMatch(/on its way to their bank/);
    safe.ready = true;
  });

  it("paid out: says so, with the receipt", () => {
    __resetHelprTakesTipsCache();
    show(row({ payment_status: "released" }));
    // Q2608 (Jobs audit 1102b row 22): one wording with the Job done sheet (JobDoneSummary).
    // @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   released: "Paid to your Helpr. It's on its way to their bank.", |   released: "Paid out to your Helpr.",
    expect(notes()).toContain("Paid to your Helpr. It's on its way to their bank.");
    expect(screen.getByRole("link", { name: "See your receipt" })).toBeTruthy();
  });

  // Owner 11-01: "Remove paid Louisiana Helpr holds until job is done." A paid (escrow) job: $40 and no money line.
  // @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   unpaid: "Not posted yet. Pay to post it so Helprs can see it.", |   unpaid: "Not posted yet. Pay to post it so Helprs can see it.", escrow: "Paid. Louisiana Helpr holds it until the job is done.",
  it("still held (escrow): $40 and no 'holds it until the job is done' line, no receipt link", () => {
    show(row({ status: "in_progress", payment_status: "escrow" }));
    expect(price()).toBe("$40");
    expect(notes()).toBe("");
    expect(document.body.textContent).not.toMatch(/holds it until the job is done/i);
    expect(screen.queryByRole("link", { name: "See your receipt" })).toBeNull();
  });

  it("a held card says it is not charged yet; an unpaid post says Helprs can't see it", () => {
    show(row({ status: "open", payment_status: "held" }));
    expect(price()).toBe("$40");
    expect(notes()).toContain("Your card isn't charged until you hire a Helpr.");
    document.body.innerHTML = "";
    show(row({ status: "open", payment_status: "unpaid" }));
    expect(notes()).toContain("Not posted yet. Pay to post it so Helprs can see it.");
  });

  it("JOB-464: a released job that also refunded part says what came back", () => {
    ledger.cents = 2000;
    show(row({ payment_status: "released" }));
    expect(notes()).toContain("$20 of it came back to you.");
    ledger.cents = null;
  });
});

/**
 * A HELPR IS NEVER TOLD "YOU TAKE HOME $120" ON A JOB THAT PAYS THEM NOTHING (audit 11-01 JA-24, JA-29).
 *
 * The Helpr's money on the job page (HelprPrice in the header, HelprMoneyNotes under it) read "You take home $120" on a cancelled job and on one where
 * they were reported a no-show (shots job-cancelled-helpr-375, job-noshow-reported-helpr-375), and as a certainty
 * during a dispute. Now: a cancelled job says "Not paid" (or, on the poster's late cancel, that they share the fee),
 * a no-show says so, and a disputed job says the amount is "On hold while we review", with no setup-fee line.
 *
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   if (job.status !== "cancelled") return null; |   return null;
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   if (completedAndRefunded(job)) return { |   if (false) return {
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |     firstPayoutFee > 0 && !disputed |     !disputed
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   if (noShow) return { title: "Not paid" | if (false) return { title: "Not paid"
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   const disputed = job.status === "disputed" \|\| !!job.has_active_dispute; |   const disputed = false;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <HelprPrice job={job} noShow={myApplication.data?.closed_reason === "no_show"} /> | <HelprPrice job={job} />
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <HelprMoneyNotes job={job} hired={isHired} noShow={myApplication.data?.closed_reason === "no_show"} /> | <HelprMoneyNotes job={job} hired={isHired} />
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { blankComments } from "@/test/helpers/blankNonCode";

/** What the platform takes from a first payout now (useFirstPayoutFee reads the live setting: $0 since 2026-10). */
const fee = vi.hoisted(() => ({ dollars: 2 }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => fee.dollars, useJobTakeHomeFeeDollars: () => fee.dollars }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: null }) }));
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { HelprPrice, HelprMoneyNotes } from "@/pages/jobs/jobPage/JobPageParts";

const row = (over: Partial<JobPageRow>): JobPageRow => ({
  id: "j", title: "Haul off a couch", description: null, category: "moving", budget: 120, date_needed: null, start_time: null,
  is_flexible_schedule: false, location: null, customer_id: "p", helper_id: "h", status: "accepted", payment_status: "escrow",
  urgent_fee: null, helpers_needed: 1, is_group_job: false, photos: [], helper_fee_flat_cents: 70, helper_fee_percent: 5, poster_fee_flat_cents: null,
  ...over,
});

const box = (job: JobPageRow, noShow = false) => {
  const { container } = render(
    <MemoryRouter><HelprPrice job={job} noShow={noShow} /><HelprMoneyNotes job={job} hired noShow={noShow} /></MemoryRouter>,
  );
  expect(container.querySelector("[data-helpr-money]")).toBeTruthy();
  return container.textContent ?? "";
};

afterEach(() => { cleanup(); fee.dollars = 2; });

describe("the Helpr's money box (JA-24, JA-29)", () => {
  it("a live job: the take-home and the setup-fee line (control)", () => {
    const t = box(row({}));
    expect(t).toContain("Your pay");
    expect(t).toMatch(/\$\d/);
  });

  it("a cancelled job: no take-home, says they aren't paid", () => {
    const t = box(row({ status: "cancelled", payment_status: "refunded", cancelled_by: "p" }));
    expect(t).not.toContain("take home");
    expect(t).not.toMatch(/\$\d/);
    expect(t).toContain("Not paid");
  });

  it("a finished job an admin refunded (completed / refunded): not paid, no figure, no setup-fee line", () => {
    const t = box(row({ status: "completed", payment_status: "refunded", payout_scheduled_at: "2099-01-01T00:00:00Z" }));
    expect(t).toContain("Not paid");
    expect(t).toContain("This job was refunded");
    expect(t).not.toMatch(/\$\d|Your pay|setup/i);
  });

  it("a finished job still paying out keeps its figure (control)", () => {
    expect(box(row({ status: "completed", payment_status: "payout_pending" }))).toMatch(/Your pay \$\d/);
  });

  it("the setup-fee line shows only while the platform takes one: with the fee at $0 it is gone", () => {
    expect(box(row({}))).toMatch(/setup fee/i);
    cleanup();
    fee.dollars = 0;
    expect(box(row({}))).not.toMatch(/setup/i);
  });

  it("the poster cancelled late (a fee was charged): they share the fee, still no take-home figure", () => {
    const t = box(row({ status: "cancelled", cancelled_by: "p", cancellation_fee: 30 }));
    expect(t).not.toContain("take home");
    expect(t).toContain("Cancelled late");
  });

  it("reported a no-show: not paid, even before the job row says cancelled", () => {
    const t = box(row({ status: "in_progress" }), true);
    expect(t).not.toContain("take home");
    expect(t).toContain("no-show");
  });

  it("a dispute: the amount is on hold, never a certain take-home, and no setup-fee line", () => {
    for (const j of [row({ status: "disputed" }), row({ status: "in_progress", has_active_dispute: true })]) {
      const t = box(j);
      expect(t).toContain("On hold while we review");
      expect(t).not.toContain("take home");
      expect(t).not.toMatch(/setup/i);
      cleanup();
    }
  });

  it("the job page passes the Helpr's no-show to the amount and to the notes", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../pages/jobs/jobPage/JobPage.tsx"), "utf8"));
    const uses = src.match(/<HelprPrice\b[^>]*>|<HelprMoneyNotes\b[^>]*>/g) ?? [];
    expect(uses.length).toBeGreaterThan(1);
    for (const u of uses) expect(u).toContain('noShow={myApplication.data?.closed_reason === "no_show"}');
  });
});

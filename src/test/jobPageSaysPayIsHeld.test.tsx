/**
 * FTU-1741 (audit 12-16): Helprs only see funded jobs, but the job page never said the pay was already held, the one
 * fact that answers "will I get stiffed?". Before the hire, a funded open job says so once under the pay.
 *
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   const heldLine = !beforeHire ? null | const heldLine = beforeHire ? null
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: null }) }));
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { HelprMoneyNotes } from "@/pages/jobs/jobPage/JobPageParts";

const row = (over: Partial<JobPageRow>): JobPageRow => ({
  id: "j", title: "Rake the yard", description: null, category: "yard", budget: 71, date_needed: null, start_time: null,
  is_flexible_schedule: false, location: null, customer_id: "p", helper_id: null, status: "open", payment_status: "escrow",
  urgent_fee: null, helpers_needed: 1, is_group_job: false, photos: [], helper_fee_flat_cents: 70, helper_fee_percent: 10, poster_fee_flat_cents: null,
  ...over,
});
const held = (job: JobPageRow, hired = false) =>
  render(<MemoryRouter><HelprMoneyNotes job={job} hired={hired} /></MemoryRouter>).container.querySelector("[data-helpr-pay-held]");

afterEach(cleanup);

describe("FTU-1741: the job page says the pay is already held", () => {
  it("a funded open job, before the hire", () => {
    expect(held(row({}))?.textContent).toBe("The pay for this job is already held by Helpr. You're paid 3 days after the job is approved.");
  });

  it("not once hired, not on an unpaid or a refunded job", () => {
    expect(held(row({ status: "accepted", helper_id: "h" }), true)).toBeNull();
    expect(held(row({ payment_status: "unpaid" }))).toBeNull();
    expect(held(row({ status: "cancelled", payment_status: "refunded" }))).toBeNull();
  });

  it("has its Spanish twin and no em dash", () => {
    expect(esJobWorking["jw.page.payHeld"]).toBeTruthy();
    expect(enJobWorking["jw.page.payHeld"]).not.toContain("—");
  });
});

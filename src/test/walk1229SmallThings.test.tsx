/**
 * The small things of the live walk of 2026-12-29, each held to its class.
 *
 * W-POSTEDWORD: a lone "Posted" (or a crew's "Offered") under "Next: choose a Helpr": before a hire there is no bar.
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | new Set(["Posted", "Offered"]) | new Set([])
 * W-ONMON: "On Mon you'll both confirm", read on a Monday, for a job four weeks off.
 * @mutate src/components/tracker/jobProgressState.ts | opens - now >= 6 * 86_400_000 | false
 * W-REDFIRST: "Other time" on Apply said an error in red before anything was picked.
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyTimeQuestion.tsx | problem === "same_as_job" && pickedFor !== job.id | false
 * W-SAVECARD: a gift card paid for all of it and the page still asked to save the card.
 * @mutate src/components/postjob/CheckoutStep.tsx | {setSaveCardForFuture && (!giftCoversEverything \|\| isRecurring) && ( | {setSaveCardForFuture && (
 * Shops: one setup row bigger than its siblings.
 * @mutate src/components/shops/ShopSetupCard.tsx | block text-ds-13 font-medium text-primary | block text-ds-16 font-medium text-primary
 */
import { useState } from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/useJobRefundedCents", () => ({ useJobRefundedCents: () => null }));
vi.mock("@/hooks/usePosterJobRefund", () => ({ usePosterJobRefund: () => null }));

import { JobTracker } from "@/pages/jobs/jobPage/JobPageParts";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { jobProgress } from "@/components/tracker/jobProgressState";
import { ApplyTimeQuestion, type ApplyTimeSuggestion } from "@/components/dashboard/applyConfirmDialog/ApplyTimeQuestion";

const JOB = { id: "j1", title: "Mow", status: "open", payment_status: "escrow", customer_id: "p", helper_id: null, is_group_job: false, date_needed: "2099-01-10", start_time: "09:00", expires_at: "2099-01-10T00:00:00Z" };

describe("small things from the walk", () => {
  it("before a hire, the step stands alone: no lone word under it", () => {
    const tracker = (over: object, props: object) => {
      const { container, unmount } = render(<MemoryRouter><JobTracker job={{ ...JOB, ...over } as unknown as JobPageRow} side="poster" trackingStatus={null} {...props} /></MemoryRouter>);
      const out = { step: container.querySelector("[data-next-step]")?.textContent ?? "", rest: container.querySelector("[data-job-progress]")?.textContent ?? "" };
      unmount();
      return out;
    };
    const applicants = tracker({}, { pendingApplicants: 1 });
    expect(applicants.step).toMatch(/choose a Helpr/i);
    expect(applicants.rest).toBe("");
    const crew = tracker({ is_group_job: true, status: "accepted" }, { side: "helpr", crewMember: { confirmed: false } });
    expect(crew.step).toMatch(/confirm your spot/i);
    expect(crew.rest).toBe("");
  });

  it("the confirm day carries its date once it is a week off, the weekday alone when it is near", () => {
    const job = { ...JOB, status: "accepted", helper_id: "h", helper_confirmed_at: "2037-01-01T00:00:00Z", date_needed: "2037-10-22" };
    const on = (now: string, viewer: "poster" | "helpr") => jobProgress(job as never, { viewer, otherFirst: "Eli", now: new Date(now) }).next;
    expect(on("2037-09-23T15:00:00Z", "poster")).toBe("On Wed, Oct 21 you'll both confirm the job is still on");
    expect(on("2037-09-23T15:00:00Z", "helpr")).toBe("Confirm on Wed, Oct 21, the day before, that you can still do this job");
    expect(on("2037-10-19T15:00:00Z", "poster")).toBe("On Wed you'll both confirm the job is still on");
  });

  it("'Other time' asks first; the red line comes only after a pick that changes nothing", () => {
    function Host() {
      const [v, setV] = useState<ApplyTimeSuggestion | null>(null);
      return <ApplyTimeQuestion job={{ ...JOB } as never} value={v} onChange={setV} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("apply-time-suggest"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("apply-time-hint").textContent).toBe("Pick the day or start time that works for you.");
    fireEvent.change(screen.getByTestId("apply-time-time"), { target: { value: "10:00" } });
    expect(screen.queryByTestId("apply-time-hint")).toBeNull();
    fireEvent.change(screen.getByTestId("apply-time-time"), { target: { value: "09:00" } });
    expect(screen.getByRole("alert").textContent).toMatch(/job's own day and time/);
  });

  it("nothing charged to a card: no card to save, unless the job repeats", () => {
    expect(blankComments(readFileSync("src/components/postjob/CheckoutStep.tsx", "utf8"))).toContain("{setSaveCardForFuture && (!giftCoversEverything || isRecurring) && (");
  });

  it("a shop's setup rows are one size, done or not", () => {
    const src = blankComments(readFileSync("src/components/shops/ShopSetupCard.tsx", "utf8"));
    const rows = src.slice(src.indexOf("{s.done ? ("), src.indexOf("</ListRow>"));
    expect([...new Set(rows.match(/text-ds-\d+/g))]).toEqual(["text-ds-13"]);
  });
});

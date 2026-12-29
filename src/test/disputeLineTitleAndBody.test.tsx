/**
 * Q2600 (Jobs audit 1102b row 14): during a dispute the job page's bold line was two sentences with no final period
 * ("A real person at Louisiana Helpr is looking at the problem, with an answer by Sat 10:00 AM. The money stays held").
 * It is now a short title ("We're looking into it") with the explanation as plain body text under it, ending in a
 * period, on the job page's next-step line, the cards' strips and the tracker's own line.
 *
 * @mutate src/components/tracker/jobProgressState.ts | at(null, false, "Under review", t("jl.disputeOpen"), held), body: | at(null, false, "Under review", t("jl.disputeBody"), held), body:
 * @mutate src/components/tracker/jobNextStep.ts | if (progress.body) v.body = progress.body; | 
 * @mutate src/components/ui/NextStep.tsx | {value.body && <span data-next-step-body="" | {false && <span data-next-step-body=""
 * @mutate src/components/tracker/JobProgress.tsx | {line && progress.body && ( | {false && progress.body && (
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { jobProgress } from "@/components/tracker/jobProgressState";
import { jobNextStep } from "@/components/tracker/jobNextStep";
import { NextStep } from "@/components/ui/NextStep";
import { JobProgress } from "@/components/tracker/JobProgress";

const NOW = new Date("2032-10-20T15:00:00Z");
const job = {
  status: "disputed", helper_id: "h1", payment_status: "escrow", has_active_dispute: true,
  helper_completed_at: "2032-10-20T12:00:00Z", dispute_deadline: "2032-10-23T15:00:00Z",
};
const BODY = "You both have until Sat, Oct 23 at 10:00 AM to settle it. After that, our team decides. The money stays held.";
const TITLE = "Dispute open";

describe("Q2600: the dispute line is a short title with the explanation as body", () => {
  for (const side of ["poster", "helpr"] as const) {
    it(`${side}: the job page's line is the title in bold and the explanation under it`, () => {
      const p = jobProgress(job as never, { viewer: side, otherFirst: "Dana", now: NOW });
      expect(p.next).toBe(TITLE);
      expect(p.body).toBe(BODY);
      const step = jobNextStep(p, { side, otherFirst: "Dana" });
      expect(step).toMatchObject({ text: TITLE, body: BODY });
      const { container } = render(<NextStep value={step} />);
      const bold = container.querySelector("[data-next-step] > .font-semibold");
      expect(bold?.textContent).toBe(TITLE);
      const body = container.querySelector("[data-next-step-body]");
      expect(body?.textContent).toBe(BODY);
      expect(body?.className).not.toMatch(/font-semibold/);
    });
  }
  it("once our team has it (escalated, or past the two people's own time) the line says so, with no time promised", () => {
    for (const over of [{ dispute_status: "escalated" }, { dispute_deadline: "2032-10-19T15:00:00Z" }]) {
      const p = jobProgress({ ...job, ...over } as never, { viewer: "poster", otherFirst: "Dana", now: NOW });
      expect(p.next).toBe("We're looking into it");
      expect(p.body).toBe("Helpr support is looking at the problem. The money stays held.");
    }
  });
  it("the tracker's own line (a card with no next-step line) shows the body too", () => {
    const p = jobProgress(job as never, { viewer: "poster", otherFirst: "Dana", now: NOW });
    const { container } = render(<JobProgress progress={p} compact />);
    expect(container.querySelector("[data-job-progress-next]")?.textContent).toBe(TITLE);
    expect(container.querySelector("[data-job-progress-body]")?.textContent).toBe(BODY);
  });
  it("the job page's tracker under the next-step line repeats neither", () => {
    const p = jobProgress(job as never, { viewer: "poster", otherFirst: "Dana", now: NOW });
    const { container } = render(<JobProgress progress={{ ...p, next: "" }} />);
    expect(container.querySelector("[data-job-progress-body]")).toBeNull();
  });
});

/**
 * JOB-292: "Lexi sent the fix, check it" showed "Message Lexi" as the card's one button; it now leads with
 * Approve and release (the same decision as the first approval), on the card and the job page.
 * JOB-301: while the release runs the buttons say "Releasing…" and the approve sheet stays open until it finishes.
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx | const approveWait = posterWait === "approve" \|\| posterWait === "revision_fixed"; | const approveWait = posterWait === "approve";
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("@/components/jobs/JobPhotoAsk", () => ({ JobPhotoAsk: () => null })); // its own test: jobPhotosWaitForTheCustomer
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) },
}));
vi.mock("@/components/PhotoProof", () => ({ PhotoProofGroup: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyJobParty: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { CompletionChoiceSheet } from "@/pages/posts/CompletionChoiceSheet";
import { posterFaceAction, type PosterFaceHandlers } from "@/pages/posts/postedJobCard/posterFaceAction";
import { NOT_RIGHT_LABEL } from "@/lib/releaseCopy";
import type { Job } from "@/components/job-card/activityConstants";
import { blankComments } from "./helpers/blankNonCode";

afterEach(cleanup);
const noop = () => {};
const job = { id: "j", status: "in_progress", helper_id: "h", customer_id: "p" } as unknown as Job;
const handlers = (over: Partial<PosterFaceHandlers> = {}): PosterFaceHandlers => ({
  pendingApplicants: 0, helperName: "Lexi L.", confirmingArrival: false, completing: false, openApplicants: noop, confirmArrival: noop,
  approve: noop, review: noop, tip: noop, postAgain: noop, message: noop, manage: noop, confirm: noop, noShow: noop, cancel: noop, viewDispute: noop,
  ...over,
});

describe("JOB-292: fix sent", () => {
  it("the card's button is Approve and release, with Something's not right under it", () => {
    const approve = vi.fn();
    const a = posterFaceAction("revision_fixed", job, handlers({ approve, notRight: noop }));
    expect(a.label).toBe("Approve and release");
    expect(a.tone).toBe("primary");
    expect(a.under?.label).toBe(NOT_RIGHT_LABEL);
    a.onClick();
    expect(approve).toHaveBeenCalled();
  });
  it("the job page leads with Approve and shows the fix-check clock", () => {
    const actions = blankComments(readFileSync("src/pages/jobs/jobPage/posterPageActions.tsx", "utf8"));
    expect(actions).toContain('const approveWait = posterWait === "approve" || posterWait === "revision_fixed";');
    expect(actions).not.toMatch(/posterWait === "approve" &&/);
    const page = blankComments(readFileSync("src/pages/jobs/jobPage/JobPage.tsx", "utf8"));
    expect(page).toContain('(posterWait === "approve" || posterWait === "revision_fixed") && !instantRelease ? approveDeadlineMs(job)');
  });
});

describe("JOB-301: Releasing…", () => {
  it("the card face says Releasing… while the release runs", () => {
    expect(posterFaceAction("approve", job, handlers({ completing: true })).label).toBe("Releasing…");
  });
  it("the approve sheet stays open and says Releasing…, then closes when the release finishes", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const draw = (busy: boolean) => (
      <CompletionChoiceSheet open jobId="j" jobTitle="Mow" helperId="h" helperName="Lexi" userId="p" jobPrice={40}
        busy={busy} onClose={onClose} onConfirm={onConfirm} onRevisionSubmitted={noop} />
    );
    const { rerender } = render(draw(false));
    fireEvent.click(screen.getByRole("button", { name: "Approve and release $40" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    rerender(draw(true));
    const busyBtn = screen.getByRole("button", { name: "Releasing…" }) as HTMLButtonElement;
    expect(busyBtn.disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    rerender(draw(false));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("the card primary and Mark done and release keep their sheet open while busy", () => {
    const step = blankComments(readFileSync("src/pages/posts/postedJobCard/steps/InProgressStep.tsx", "utf8"));
    expect(step).toContain('completingJobId === job.id ? "Releasing…" : RELEASE_ACTION');
    expect(step).toContain("busy={completingJobId === job.id}");
    const finish = blankComments(readFileSync("src/pages/jobs/jobPage/usePosterFinish.tsx", "utf8"));
    expect(finish).not.toContain("setOpen(false); flows.finish();");
  });
});

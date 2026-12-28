/**
 * A3-8 (audit 11-01): AT DONE, THE POSTER'S "NOT RIGHT" IS NOT HIDDEN BEHIND APPROVE.
 *
 * The job page row read "Message | Approve" and the Posted card "Approve and release"; "Something's not right" was
 * only inside the approve sheet, so an unhappy poster had to tap Approve to complain. Lead 11-01 (option b): the pair
 * stays Message | Approve (owner 12:49 PM), and "Something's not right" is a visible text button under it, on the job
 * page (JobPage.test.tsx "A3-8") and under the Posted card's Approve (here), opening the same sheet at the fix form.
 *
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts |         ...(h.notRight ? { under: { label: NOT_RIGHT_LABEL, onClick: h.notRight } } : {}), |
 * @mutate src/components/job-card/MineJobFace.tsx |             action.under?.onClick(); |
 * @mutate src/components/job-card/MineJobFace.tsx |   const underNode = action?.under && ( |   const underNode = false && action?.under && (
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx |     if (open) setMode(groupJob ? "choice" : startMode); |     if (open) setMode("choice");
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx | if (job.is_group_job) { onDisputeRef.current(job); return; }\n      setCompletionStartMode("revision"); setSheetOpen(true); | if (job.is_group_job) { onDisputeRef.current(job); return; }\n      setSheetOpen(true);
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx |     if (!o) setCompletionStartMode("choice"); |
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts |       setRevisionRequest((n) => n + 1); |       setCompletionRequest((n) => n + 1);
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, renderHook, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

vi.mock("@/components/jobs/JobPhotoAsk", () => ({ JobPhotoAsk: () => null })); // its own test: jobPhotosWaitForTheCustomer
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  },
}));
vi.mock("@/components/PhotoProof", () => ({ PhotoProofGroup: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyJobParty: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/hooks/useHelprTakesTips", () => ({ useHelprTakesTips: () => true }));

import { CompletionChoiceSheet } from "@/pages/posts/CompletionChoiceSheet";
import { posterFaceAction, usePosterFaceAction, type PosterFaceHandlers } from "@/pages/posts/postedJobCard/posterFaceAction";
import { MineJobFace } from "@/components/job-card/MineJobFace";
import { NOT_RIGHT_LABEL } from "@/lib/releaseCopy";
import type { Job } from "@/components/job-card/activityConstants";

afterEach(cleanup);
function LocationProbe() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

const job = { id: "j", status: "in_progress", helper_id: "h", customer_id: "p", helper_completed_at: "2037-10-21T15:00:00Z" } as unknown as Job;
const noop = () => {};
const handlers = (over: Partial<PosterFaceHandlers> = {}): PosterFaceHandlers => ({
  pendingApplicants: 0, helperName: "Yusef H.", confirmingArrival: false, completing: false, openApplicants: noop, confirmArrival: noop,
  approve: noop, review: noop, tip: noop, postAgain: noop, message: noop, manage: noop, confirm: noop, noShow: noop, cancel: noop, viewDispute: noop,
  ...over,
});

const sheet = (startMode?: "choice" | "revision") => (
  <CompletionChoiceSheet open jobId="j" jobTitle="Mow two lawns" helperId="h" helperName="Yusef" userId="p"
    onClose={noop} onConfirm={noop} onRevisionSubmitted={noop} startMode={startMode} />
);

describe("A3-8: Something's not right beside Approve", () => {
  it("the Posted card's Approve carries the complaint as its own visible text button", () => {
    const notRight = vi.fn();
    const a = posterFaceAction("approve", job, handlers({ notRight }));
    expect(a).toMatchObject({ label: "Approve and release", tone: "primary", under: { label: NOT_RIGHT_LABEL } });
    a.under!.onClick();
    expect(notRight).toHaveBeenCalledTimes(1);
    // Only at the approve step: a waiting card has no complaint button.
    expect(posterFaceAction("on_the_way", job, handlers({ notRight })).under).toBeUndefined();
  });

  it("the card face draws it under the button, and a tap runs it without opening the job", () => {
    const notRight = vi.fn();
    render(
      <MemoryRouter initialEntries={["/posts"]}>
        <MineJobFace jobId="j" title="Mow two lawns" category={null} photo={null} when="" status={null} money={null}
          action={{ label: "Approve and release", onClick: noop, tone: "primary", under: { label: NOT_RIGHT_LABEL, onClick: notRight } }} />
        <Routes><Route path="*" element={<LocationProbe />} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: NOT_RIGHT_LABEL }));
    expect(notRight).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("where").textContent).toBe("/posts");
    // F275a (audit 11-10): from 768px it sat on its own row ~60px under the button. The button and its answer are one
    // right-aligned column (jsdom draws no layout: this reads the grouping and its classes, not a measured gap).
    // @mutate src/components/job-card/MineJobFace.tsx |       {action?.under ? ( |       {false ? (
    const approve = screen.getByRole("button", { name: "Approve and release" });
    const group = approve.closest("[data-mine-face-action-group]") as HTMLElement;
    expect(group).not.toBeNull();
    expect(group.contains(screen.getByRole("button", { name: NOT_RIGHT_LABEL }))).toBe(true);
    expect(group.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex-col", "md:items-end"]));
  });

  it("the face's tap asks the card for the sheet at the fix form (revisionRequest), never the Approve request", () => {
    const toggle = vi.fn();
    const { result } = renderHook(() => usePosterFaceAction({
      job, wait: "approve", isExpanded: false, helperName: "Yusef H.", pendingApplicants: 0, confirmingArrival: false, completing: false,
      toggle, navigate: noop, onLoadApplications: noop, onConfirmArrival: noop, onReview: noop, onTip: noop, onNoShow: noop, onCancel: noop, onViewDispute: noop,
    }));
    act(() => result.current.faceAction.under!.onClick());
    expect(result.current).toMatchObject({ revisionRequest: 1, completionRequest: 0 });
    expect(toggle).toHaveBeenCalledWith("j");
  });

  it("the approve sheet opens at the fix form when asked, and at the choice otherwise", async () => {
    render(sheet("revision"));
    await waitFor(() => expect(screen.getByText("What needs fixing?")).toBeTruthy());
    expect(screen.queryByText("Yusef says it's done")).toBeNull();
    cleanup();
    render(sheet());
    expect(screen.getByText("Yusef says it's done")).toBeTruthy();
    expect(screen.queryByText("What needs fixing?")).toBeNull();
  });

  it("the card's actions route the two requests to the two openings, and a close resets to the choice", () => {
    const src = readFileSync(resolve(__dirname, "../pages/posts/postedJobCard/PostedJobActions.tsx"), "utf8");
    // JOB-496: a crew goes to the problem report first (crewNotRightReportsProblem.test.ts); everyone else opens the fix form.
    expect(src).toMatch(/revisionRequest > 0 && !job\.poster_completed_at\) \{[\s\S]{0,400}?setCompletionStartMode\("revision"\); setSheetOpen\(true\);/);
    expect(src).toMatch(/completionRequest > 0 && !job\.poster_completed_at\) \{ setCompletionStartMode\("choice"\); setSheetOpen\(true\); \}/);
    expect(src).toMatch(/if \(!o\) setCompletionStartMode\("choice"\);/);
    const flows = readFileSync(resolve(__dirname, "../pages/jobs/jobPage/usePosterPageFlows.tsx"), "utf8");
    expect(flows).toMatch(/revisionRequest=\{revisionRequest\}/);
    expect(flows).toMatch(/notRight: \(\) => setRevisionRequest\(\(n\) => n \+ 1\)/);
  });
});

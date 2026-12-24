/**
 * Fix queue 12-03 Q4-72 (Jobs: tips and reviews). One test per finding, named with its id.
 * The AutoTip finding (JOB-384) is in q4-72-autotip.test.tsx (it mocks the Supabase client for the whole file).
 *
 * @mutate src/components/job-card/ActivityDialogs.tsx |           isHelper={props.completionPromptJob.isHelper} |           isHelper={props.user.id === props.completionPromptJob.job.helper_id}
 * @mutate src/components/TipCostBreakdown.tsx | Tips are optional and final.`, { title | Optional.`, { title
 * @mutate src/components/reviewPanel/ReviewForm.tsx |       await sayReviewSent(inserted[0].id); |       void inserted;
 * @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx |       notice={guaranteeBy ? <DoneCardGuaranteeLine by={guaranteeBy} /> : undefined} |       notice={undefined}
 * @mutate src/components/guarantee/HelprGuaranteePanel.tsx |   const [open, setOpen] = useState(() => typeof window !== "undefined" && window.location.hash === "#guarantee-fix"); |   const [open, setOpen] = useState(false);
 */
import { Suspense, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { openMore } from "@/test/helpers/openMore";
import type { Job, CompletionPromptTarget } from "@/components/job-card/activityConstants";
import type { GuaranteeJob } from "@/lib/guarantee";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";

const s = vi.hoisted(() => ({ promptProps: [] as Array<Record<string, unknown>>, claim: null as unknown }));

vi.mock("@/components/CancellationDialog", () => ({ CancellationDialog: () => <p>cancel-sheet</p> }));
vi.mock("@/components/DisputeDialog", () => ({ DisputeDialog: () => <p>dispute-sheet</p> }));
vi.mock("@/components/ResponseDeadlineDialog", () => ({ ResponseDeadlineDialog: () => <p>deadline-sheet</p> }));
vi.mock("@/components/CompletionPrompts", () => ({
  CompletionPrompts: (p: Record<string, unknown>) => {
    s.promptProps.push(p);
    return <p>job-done-prompt</p>;
  },
}));
vi.mock("@/components/job-card/NoShowDialog", () => ({ NoShowDialog: () => null }));
vi.mock("@/hooks/useHelprTakesTips", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useHelprTakesTips")>()),
  useHelprTakesTips: () => null,
  useTipWaitsOnId: () => false,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useProofPhotoUrls", () => ({ useProofPhotoUrls: (v: string[]) => v.map(() => null) }));
vi.mock("@/lib/guarantee", async (orig) => ({
  ...(await orig<typeof import("@/lib/guarantee")>()),
  fetchGuaranteeClaim: async () => s.claim,
}));

import { ActivityDialogs } from "@/components/job-card/ActivityDialogs";
import { tipForJobLine } from "@/components/TipCostBreakdown";
import { CompletedStep } from "@/pages/posts/postedJobCard/steps/CompletedStep";
import { HelprGuaranteePanel } from "@/components/guarantee/HelprGuaranteePanel";
import { ReviewQuestionCard } from "@/components/reviewPanel/ReviewQuestionCard";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));

const POSTER = "00000000-0000-4000-8000-000000000002";
const HELPR = "00000000-0000-4000-8000-000000000003";

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

type DialogProps = Parameters<typeof ActivityDialogs>[0];
function dialogProps(over: Partial<DialogProps>): DialogProps {
  return {
    user: { id: HELPR }, editJob: null, setEditJob: vi.fn(), boostJobId: null, setBoostJobId: vi.fn(),
    tip: { target: null, open: vi.fn(), close: vi.fn() }, noShowJobId: null, setNoShowJobId: vi.fn(), onNoShow: vi.fn(),
    reportingNoShow: false, cancelDialogJob: null, setCancelDialogJob: vi.fn(), completionPromptJob: null,
    setCompletionPromptJob: vi.fn(), deadlineDialogApp: null, setDeadlineDialogApp: vi.fn(), onDeadlineConfirm: vi.fn(),
    disputeJob: null, setDisputeJob: vi.fn(), viewDisputeJob: null, setViewDisputeJob: vi.fn(), reviewJob: null,
    reviewTarget: null, setReviewJob: vi.fn(), setReviewTarget: vi.fn(), helperReviewJob: null, setHelperReviewJob: vi.fn(),
    onRefresh: vi.fn(), ...over,
  };
}

const crewJob = {
  id: "job-crew", title: "Move a piano", customer_id: POSTER, helper_id: null, is_group_job: true, helpers_needed: 2,
  status: "completed", payment_status: "payout_pending", budget: 200, category: "moving", proof_before_urls: [],
  proof_after_urls: [], date_needed: jobLocalDateISO(-8), start_time: null, recurrence_days: null, parent_job_id: null,
} as unknown as Job;

beforeEach(() => {
  s.promptProps.length = 0;
  s.claim = null;
});
afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("JOB-429: the first Cancel or Dispute tap never blanks the list", () => {
  // The route's own Suspense stands in for App.tsx routeEl: without a boundary of its own, the lazy sheet's first
  // load replaced the whole list with the route fallback.
  for (const [name, over, sheet] of [
    ["Cancel", { cancelDialogJob: crewJob }, "cancel-sheet"],
    ["Dispute", { disputeJob: crewJob }, "dispute-sheet"],
  ] as const) {
    it(`JOB-429: ${name} opens over the list, the route fallback never shows`, async () => {
      render(
        <Suspense fallback={<p>route-fallback</p>}>
          <p>the list</p>
          <ActivityDialogs {...dialogProps(over)} />
        </Suspense>,
      );
      expect(screen.queryByText("route-fallback")).toBeNull();
      expect(screen.getByText("the list")).toBeInTheDocument();
      expect(await screen.findByText(sheet)).toBeInTheDocument();
      expect(screen.queryByText("route-fallback")).toBeNull();
    });
  }

  it("JOB-429: JobListPage mounts ActivityDialogs inside its own boundary", () => {
    expect(src("src/components/job-card/JobListPage.tsx")).toMatch(/<Suspense fallback=\{null\}><ActivityDialogs\b[\s\S]*?\/><\/Suspense>/);
  });
});

describe("JOB-367: a crew member who finishes the job gets the Helpr's Job done prompt", () => {
  it("JOB-367: crew job (helper_id null), member's tap: the prompt is told isHelper", async () => {
    const target: CompletionPromptTarget = { job: crewJob, revieweeId: POSTER, revieweeName: "Dana", isHelper: true };
    render(<ActivityDialogs {...dialogProps({ user: { id: HELPR }, completionPromptJob: target })} />);
    await screen.findByText("job-done-prompt");
    expect(s.promptProps.slice(-1)[0]?.isHelper).toBe(true);
  });

  it("JOB-367: the poster's own tap still opens the poster's prompt", async () => {
    const target: CompletionPromptTarget = { job: { ...crewJob, helper_id: HELPR } as Job, revieweeId: HELPR, revieweeName: "Eli", isHelper: false };
    render(<ActivityDialogs {...dialogProps({ user: { id: POSTER }, completionPromptJob: target })} />);
    await screen.findByText("job-done-prompt");
    expect(s.promptProps.slice(-1)[0]?.isHelper).toBe(false);
  });

  it("JOB-367: both setters say which side tapped", () => {
    const code = src("src/components/job-card/activityActions/useLifecycleHandlers.ts");
    expect(code).toMatch(/revieweeName: app\?\.posterName \|\| "",\s*isHelper: true,/);
    expect(code).toMatch(/tipped: completedJobMeta\[jobId\]\?\.tipped === true,\s*isHelper: false,/);
  });
});

describe("JOB-388: the tip sheets say the price is the job's, and that tips are final", () => {
  it("JOB-388: the line names the job price as the job's and says optional and final", () => {
    expect(tipForJobLine({ title: "Lawn mowing", shareDollars: 80 })).toBe('For "Lawn mowing" ($80 job). Tips are optional and final.');
    expect(tipForJobLine(null)).toBe("Tips are optional and final.");
  });

  it("JOB-388: both sheets use it, and the old 'Optional. title · $price' line is gone", () => {
    for (const f of ["src/components/TipDialog.tsx", "src/components/CompletionPrompts.tsx"]) {
      const code = src(f);
      expect(code.length, f).toBeGreaterThan(5000);
      expect(code, f).toContain("{tipForJobLine(tipJob)}");
      expect(code, f).not.toMatch(/Optional\.\{tipJob/);
    }
  });

  it("JOB-388: the words are in Spanish too, and the receiver line under the breakdown stays", () => {
    expect(esJobPoster["jp.tipForJob"]).toContain("{title}");
    expect(esJobPoster["jp.tipForJob"]).toContain("${price}");
    expect(enJobPoster["jp.tipOptionalFinal"]).toBe("Tips are optional and final.");
    expect(esJobPoster["jp.tipOptionalFinal"]).toBeTruthy();
    expect(src("src/components/TipCostBreakdown.tsx")).toContain("receives the whole tip.");
  });
});

function posterCtx(job: Job, navigate = vi.fn()): PosterStepCtx {
  return {
    job, userId: POSTER, helperNames: { [HELPR]: "Eli" }, completedJobMeta: { [job.id]: { tipped: true, reviewed: true } },
    completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false, navigate,
    onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(), onNoShow: vi.fn(),
    onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(), onReport: vi.fn(), onViewDispute: vi.fn(), onConfirmArrival: vi.fn(),
    onConfirmWorking: vi.fn(), onActionComplete: vi.fn(), completionSheetOpen: false, setCompletionSheetOpen: vi.fn(),
    disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(), escalateConfirmOpen: false,
    setEscalateConfirmOpen: vi.fn(), escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(),
  };
}
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const doneJob = (doneHoursAgo: number) => ({
  id: "job-1", title: "Lawn mowing", customer_id: POSTER, helper_id: HELPR, is_group_job: false, status: "completed",
  payment_status: "payout_pending", completed_at: hoursAgo(doneHoursAgo), proof_before_urls: [], proof_after_urls: [],
  date_needed: jobLocalDateISO(-8), category: "yard",
}) as unknown as Job;

describe("JOB-461 / FTU-0400: the Helpr Guarantee on the poster's Done card", () => {
  it("JOB-461 FTU-0400: within 48 h, the card says until when and More has 'Not done right' to the open form", async () => {
    const navigate = vi.fn();
    wrap(<CompletedStep {...posterCtx(doneJob(2), navigate)} />);
    expect(await screen.findByText(/^Not done right\? Tell us by .+\.$/)).toBeInTheDocument();
    await openMore();
    fireEvent.click(screen.getByRole("button", { name: /^Not done right/ }));
    expect(navigate).toHaveBeenCalledWith("/jobs/job-1#guarantee-fix");
  });

  it("JOB-461: after 48 h, or with a request already open, neither shows", async () => {
    wrap(<CompletedStep {...posterCtx(doneJob(50))} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Not done right\?/)).toBeNull();
    cleanup();
    s.claim = { id: "c1", job_id: "job-1", status: "awaiting_helpr" };
    wrap(<CompletedStep {...posterCtx(doneJob(2))} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Not done right\?/)).toBeNull();
  });

  it("JOB-461: the job page opened from the card has the form open", async () => {
    window.location.hash = "#guarantee-fix";
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <HelprGuaranteePanel job={doneJob(2) as unknown as GuaranteeJob} userId={POSTER} side="poster" />
      </QueryClientProvider>,
    );
    await screen.findByLabelText("What wasn't done right?");
    expect(container.querySelector("[data-guarantee-form]")).not.toBeNull();
  });

  it("JOB-461: the approve sheet says the guarantee still holds after approving (one-Helpr jobs), in both languages", () => {
    const code = src("src/pages/posts/CompletionChoiceSheet.tsx");
    expect(code).toMatch(/\{groupJob \? null : \(\s*<p[^>]*data-approve-guarantee=""[^>]*>\s*\{wordInLang\("jp\.approveGuarantee"/);
    expect(enJobPoster["jp.approveGuarantee"]).toBe("Approved and then found a problem? You have 48 hours to tell us (Helpr Guarantee).");
    expect(esJobPoster["jp.approveGuarantee"]).toBeTruthy();
  });
});

describe("JOB-382: the review stays private until both review, and sending says so (Job done prompt by Q3-23; the Done card review sheet moved to the same line here)", () => {
  it("JOB-382: the review card says, before sending, the other side won't see it until they review or 14 days pass", () => {
    render(<ReviewQuestionCard question="How did Eli do?" rating={5} onRating={vi.fn()} tags={[]} feedback="" onFeedback={vi.fn()} otherName="Eli" />);
    expect(screen.getByText(/Eli won't see your review until they leave theirs, or after 14 days/)).toBeInTheDocument();
  });

  it("JOB-382: both review sheets confirm after the insert, before any tip step", () => {
    const form = src("src/components/reviewPanel/ReviewForm.tsx");
    const confirmAt = form.indexOf("await sayReviewSent(inserted[0].id)");
    expect(form).not.toContain("whichever comes first");
    const tipAt = form.indexOf("if (offerTipAfterReview(rating)");
    expect(confirmAt).toBeGreaterThan(0);
    expect(tipAt).toBeGreaterThan(confirmAt);
    expect(src("src/components/CompletionPrompts.tsx")).toContain("if (insertedId) void sayReviewSent(insertedId);");
  });
});

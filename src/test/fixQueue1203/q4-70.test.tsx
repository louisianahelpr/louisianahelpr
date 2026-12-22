/**
 * Fix queue 12-03, packet Q4-70 (Jobs: cancellations, no-shows and expired listings).
 *
 * JOB-287 the release failure toast says create-payment's own reason; the Posted card's Approve stands down while a
 *         refund request waits (InProgressStep disabled + reason, posterFaceAction's Message face).
 * JOB-297 the Helpr's card Mark it done announces what happens next (board 81's sheet, else the toast).
 * JOB-428 the poster's no-show toast never names the Helpr's rung (a 7-day restriction is the Helpr's own business).
 * JOB-304 the Job done popup holds the photos' and money note's places while the job loads.
 * JOB-413 is proven in PGlite: src/test/pglite/q470BlockHonoursWaivers.pglite.mjs (the source checks below keep the
 *         migration wired).
 *
 * @mutate src/components/job-card/activityActions/useLifecycleHandlers.ts |         { duration: 8000 }, |         { duration: 1 },
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts |       if (h.refundWaiting) { |       if (false) {
 */
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  rpc: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
  toastError: vi.fn(),
  toast: vi.fn(),
  announce: vi.fn(),
  confirmConsequential: vi.fn(),
  fetchLatest: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "or", "in", "neq", "order", "limit"]) chain[m] = () => chain;
  chain.single = () => h.single();
  chain.maybeSingle = () => h.maybeSingle();
  return { supabase: { functions: { invoke: (...a: unknown[]) => h.invoke(...a) }, rpc: (...a: unknown[]) => h.rpc(...a), from: () => chain } };
});
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => h.toast(...a), { error: (...a: unknown[]) => h.toastError(...a), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: (...a: unknown[]) => h.confirmConsequential(...a) }));
vi.mock("@/components/whatNext/HelperDoneWhatNext", () => ({ announceTransition: (...a: unknown[]) => h.announce(...a) }));
vi.mock("@/lib/arrivalGate", () => ({ arrivalEstablished: () => true, arrivalGateMessage: () => "" }));
vi.mock("@/lib/photoProofPolicy", () => ({ hasRequiredProof: () => true, requiredProof: () => ({ reason: "" }) }));
vi.mock("@/lib/refundRequests", async (orig) => ({ ...(await orig<object>()), fetchLatestRefundRequest: (...a: unknown[]) => h.fetchLatest(...a) }));

import { createLifecycleHandlers, type LifecycleHandlersDeps } from "@/components/job-card/activityActions/useLifecycleHandlers";
import { posterFaceAction, type PosterFaceHandlers } from "@/pages/posts/postedJobCard/posterFaceAction";
import { useRefundWaiting } from "@/components/refund/useRefundWaiting";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import type { Job, AppliedApp } from "@/components/job-card/activityConstants";

const root = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(root, p), "utf8");

function deps(over: Partial<LifecycleHandlersDeps> = {}): LifecycleHandlersDeps {
  const noop = () => undefined;
  return {
    user: { id: "poster-1" } as LifecycleHandlersDeps["user"],
    postedJobs: [{ id: "job-1", helper_id: "helpr-1" } as unknown as Job],
    appliedApps: [],
    refresh: () => undefined,
    setStatusFilter: noop,
    helperNames: { "helpr-1": "Bea Landry" },
    completedJobMeta: {},
    optimisticallyPatchJob: (() => undefined) as unknown as LifecycleHandlersDeps["optimisticallyPatchJob"],
    rollbackActivity: (() => undefined) as unknown as LifecycleHandlersDeps["rollbackActivity"],
    setCompletingJobId: noop,
    setReportingNoShow: noop,
    setNoShowJobId: noop,
    setCancelDialogJob: noop,
    setCompletionPromptJob: noop,
    setReviewTarget: noop,
    setReviewJob: noop,
    setConfirmingArrivalJobId: noop,
    setConfirmingWorkingJobId: noop,
    completeInFlight: { current: new Set<string>() },
    ...over,
  };
}

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.single.mockResolvedValue({ data: {}, error: null });
  h.maybeSingle.mockResolvedValue({ data: null, error: null });
});

describe("Q4-70", () => {
  it("JOB-287: Approve and release's failure shows create-payment's own reason, for 8 seconds", async () => {
    const reason = "Kim asked for a refund on this job. Answer it before the payment can be released.";
    h.invoke.mockResolvedValue({ data: { error: reason }, error: null });
    await createLifecycleHandlers(deps()).completeJob("job-1");
    expect(h.toastError).toHaveBeenCalledWith(reason, { duration: 8000 });
  });

  it("JOB-287: a database internal falls back to 'Nothing was moved', never 'mark this job complete'", async () => {
    h.invoke.mockResolvedValue({ data: { error: 'duplicate key value violates unique constraint "x"' }, error: null });
    await createLifecycleHandlers(deps()).completeJob("job-1");
    expect(h.toastError).toHaveBeenCalledWith("We couldn't release the payment just now. Nothing was moved. Please try again.", { duration: 8000 });
    expect(src("src/components/job-card/activityActions/useLifecycleHandlers.ts")).not.toContain("We couldn't mark this job complete — please try again.");
  });

  it("JOB-287: create-payment's release refusal for a job that moved on says what to do", () => {
    const fn = src("supabase/functions/create-payment/index.ts");
    expect(fn).not.toContain('"Job is not in progress"');
    expect(fn.split("This job has already moved on. Refresh to see where it stands.").length - 1).toBe(2);
  });

  it("JOB-287: the card face offers Message, with the reason, while a refund request waits", () => {
    const noop = () => undefined;
    const handlers = {
      pendingApplicants: 0, helperName: "Bea Landry", confirmingArrival: false, completing: false,
      openApplicants: noop, confirmArrival: noop, approve: noop, review: noop, tip: noop, postAgain: noop,
      message: noop, manage: noop, confirm: noop, noShow: noop, cancel: noop, viewDispute: noop,
    } satisfies PosterFaceHandlers;
    const waiting = posterFaceAction("approve", { is_group_job: false, helper_id: "helpr-1" }, { ...handlers, refundWaiting: true });
    expect(waiting.label).toBe("Message Bea");
    expect(waiting.onClick).toBe(handlers.message);
    expect(waiting.note).toBe("Waiting on Bea's answer to your refund request");
    expect(posterFaceAction("approve", { is_group_job: false, helper_id: "helpr-1" }, handlers).label).toBe("Approve and release");
  });

  it("JOB-287: useRefundWaiting reads the open request, and InProgressStep disables Approve with the reason", async () => {
    h.fetchLatest.mockResolvedValue({ status: "open" });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const on = renderHook(() => useRefundWaiting("job-1", true), { wrapper });
    await waitFor(() => expect(on.result.current).toBe(true));
    const off = renderHook(() => useRefundWaiting("job-2", false), { wrapper });
    expect(off.result.current).toBe(false);
    expect(h.fetchLatest).toHaveBeenCalledTimes(1);
    const step = src("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(step).toMatch(/disabled=\{completingJobId === job\.id \|\| !!job\.poster_completed_at \|\| refundWaiting\}/);
    expect(step).toContain("{refundWaitReason}");
  });

  it("JOB-297: the Helpr's Mark it done (poster not yet approved) announces the wait and skips the poster's Instant Release offer", async () => {
    h.invoke.mockResolvedValue({ data: { bothDone: false }, error: null });
    const app = { job_id: "job-9", helper_id: "helpr-1", posterName: "Sam Guidry", job: { id: "job-9" } } as unknown as AppliedApp;
    await createLifecycleHandlers(deps({ user: { id: "helpr-1" } as LifecycleHandlersDeps["user"], appliedApps: [app] })).completeJob("job-9");
    expect(h.announce).toHaveBeenCalledTimes(1);
    const [status, message, moment] = h.announce.mock.calls[0];
    expect(status).toBe("done");
    expect(message).toBe("Marked done. Waiting on Sam to approve.");
    expect(moment).toMatchObject({ jobId: "job-9" });
    expect(h.toast).not.toHaveBeenCalled();
  });

  it("JOB-428: the poster's no-show toast is the same on every rung and never tells another member's restriction", async () => {
    const messages: string[] = [];
    for (const action of ["warning", "pending_ban_review", "permanent_ban"]) {
      h.confirmConsequential.mockReset();
      h.rpc.mockResolvedValue({ data: { action, helper_id: "helpr-1" }, error: null });
      await createLifecycleHandlers(deps()).handleNoShow("job-1");
      messages.push(h.confirmConsequential.mock.calls[0][0] as string);
    }
    expect(new Set(messages).size).toBe(1);
    expect(messages[0]).toMatch(/^No-show reported\. Bea is off your job\. To hire someone else/);
    expect(messages[0]).not.toMatch(/restricted|banned|warned|admin/i);
    // JOB-433: the sheet and void-cancelled-payments give a full refund; the toast says the same.
    expect(messages[0]).toContain("Otherwise it's cancelled and you get a full refund.");
    expect(messages[0]).not.toMatch(/most of your payment/);
  });

  it("JOB-297 JOB-287 JOB-428: every new line has its Spanish", () => {
    for (const k of ["jw.markedDoneWaitOn", "jw.markedDoneWait", "jw.releaseFailed", "jw.markDoneFailed", "jw.noShowReportedName", "jw.noShowReported", "jw.noShowNext", "jw.refundWaitingOn", "jw.refundWaiting"] as const) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/—/);
    }
  });

  it("JOB-413: the newest block_user_and_settle applies poster_cancel_job's ID and frozen waivers and gates the crew strike", () => {
    const sql = effectiveDefs("supabase/migrations").get("block_user_and_settle")?.stmt ?? "";
    expect(sql).toContain("public.payout_waits_on_identity(v_job.helper_id)");
    expect(sql).toContain("public.cancel_fee_payee_frozen(v_job.helper_id)");
    expect(sql).toMatch(/ELSIF v_id_outstanding THEN\s+INSERT INTO public\.job_cancel_id_waivers/);
    expect(sql).toMatch(/IF v_committed AND public\.is_late_cancellation\(v_committed, v_hours\) AND to_regprocedure/);
  });
});

describe("JOB-304: the Job done popup keeps its places while the job loads", () => {
  it("draws the title, two photo boxes and the note before the stars, until the job arrives", async () => {
    vi.resetModules();
    vi.doMock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => undefined, gatedProps: () => ({}) }) }));
    vi.doMock("@/hooks/useProofPhotoUrls", () => ({ useProofPhotoUrls: () => [null, null] }));
    vi.doMock("@/components/useInAppPhotoViewer", () => ({ useInAppPhotoViewer: () => ({ open: () => undefined, viewer: null }) }));
    vi.doMock("@/hooks/useHelprTakesTips", () => ({ useHelprPayoutWaitsOnBank: () => null, paidWaitsOnBankLine: () => "" }));
    h.maybeSingle.mockReturnValue(new Promise(() => undefined));
    const { JobDoneSummary } = await import("@/components/jobDone/JobDoneSummary");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <JobDoneSummary jobId="job-1" side="poster" otherName="Bea L." viewerId="poster-1">
          <div data-testid="stars">stars</div>
        </JobDoneSummary>
      </QueryClientProvider>,
    );
    const skeleton = container.querySelector("[data-job-done-skeleton]");
    expect(skeleton).not.toBeNull();
    expect(skeleton!.querySelectorAll(".aspect-\\[16\\/10\\]").length).toBe(2);
    expect(skeleton!.compareDocumentPosition(screen.getByTestId("stars")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

/**
 * JOB-317: the one-time Instant Release offer sat in completeJob's !bothDone branch, which a poster's normal approval
 * never reaches (it answers bothDone), and its button reloaded the whole app. It now runs on the poster's completing
 * approval, its label is sentence case, and the button moves in the app without a reload.
 *
 * @mutate src/components/job-card/activityActions/useLifecycleHandlers.ts | await offerInstantRelease(jobId); |
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  toasts: [] as Array<{ title: unknown; opts: { action?: { label: string; onClick: () => void } } }>,
  store: new Map<string, string>(),
}));
vi.mock("sonner", () => {
  const t = Object.assign((title: unknown, opts: never) => { h.toasts.push({ title, opts }); return 1; }, { error: vi.fn(), success: vi.fn() });
  return { toast: t };
});
vi.mock("@/lib/safeStorage", () => ({
  safeStorage: { getItem: (k: string) => h.store.get(k) ?? null, setItem: (k: string, v: string) => h.store.set(k, v), removeItem: (k: string) => h.store.delete(k) },
}));
vi.mock("@/lib/successMoment", () => ({ fireSuccessMoment: vi.fn() }));
vi.mock("@/lib/celebrate", () => ({ maybeCelebrate: vi.fn() }));
vi.mock("@/lib/jobCompletedEvent", () => ({ trackJobCompleted: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: { auto_release_on_complete: false }, error: null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ count: 3, data: null, error: null }).then(ok);
  return {
    supabase: {
      from: () => q,
      functions: { invoke: async () => ({ data: { bothDone: true }, error: null }) },
    },
  };
});

import { createLifecycleHandlers, type LifecycleHandlersDeps } from "@/components/job-card/activityActions/useLifecycleHandlers";

function deps(over: Partial<LifecycleHandlersDeps>): LifecycleHandlersDeps {
  const noop = () => {};
  return {
    user: { id: "poster" } as LifecycleHandlersDeps["user"],
    postedJobs: [{ id: "j1", helper_id: "h1" } as never],
    appliedApps: [],
    refresh: async () => undefined,
    setStatusFilter: noop,
    helperNames: { h1: "Lexi" },
    completedJobMeta: {},
    optimisticallyPatchJob: noop as never,
    rollbackActivity: noop as never,
    setCompletingJobId: noop as never,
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
  } as LifecycleHandlersDeps;
}

describe("JOB-317: the Instant Release offer", () => {
  beforeEach(() => { h.toasts.length = 0; h.store.clear(); });

  it("reaches a poster whose approval completes the job, and opens the setting in the app", async () => {
    const navigate = vi.fn();
    await createLifecycleHandlers(deps({ navigate })).completeJob("j1");
    const offer = h.toasts.find((t) => t.title === "Enjoying smooth jobs?");
    expect(offer, "the poster never saw the offer").toBeTruthy();
    expect(offer?.opts.action?.label).toBe("Turn it on");
    offer?.opts.action?.onClick();
    expect(navigate).toHaveBeenCalledWith("/profile?tab=auto_tip");
  });

  it("without a navigate function it still moves in the app (no full reload)", async () => {
    await createLifecycleHandlers(deps({})).completeJob("j1");
    const offer = h.toasts.find((t) => t.title === "Enjoying smooth jobs?");
    const heard = vi.fn();
    window.addEventListener("popstate", heard);
    offer?.opts.action?.onClick();
    window.removeEventListener("popstate", heard);
    expect(window.location.pathname).toBe("/profile");
    expect(heard).toHaveBeenCalled();
  });
});

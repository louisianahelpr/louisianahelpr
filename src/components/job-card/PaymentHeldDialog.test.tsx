// Q997 (owner, 2026-10-07): "when the poster sends the offer, and when the
// Helpr accepts, a pop-up says the payment is held by Louisiana Helpr until the
// job is done." Not on the cards. The Helpr's half is pinned in
// useActivityActions.inFlight.test.tsx; this file pins the pop-up itself and
// the poster's half (a sent offer opens it).
//
// @mutate src/components/job-card/activityActions/useOfferHandlers.ts |     window.setTimeout(() => setPaymentHeldSide("poster"), SUCCESS_MOMENT_LIFETIME_MS + 250); |
// @mutate src/components/job-card/PaymentHeldDialog.tsx | export const PAYMENT_HELD_SENTENCE = "The payment is held by Louisiana Helpr until the job is done."; | export const PAYMENT_HELD_SENTENCE = "";
import { describe, it, expect, vi } from "vitest";
import { render, screen, renderHook, act, waitFor } from "@testing-library/react";

const rpcMock = vi.hoisted(() => vi.fn());
const rpcData = vi.hoisted(() => ({ value: null as unknown }));
const applicants = vi.hoisted(() => ({ rows: [] as Array<{ id: string; status: string }> }));
const JOB = vi.hoisted(() => ({
  id: "job-1",
  title: "Hang shelves",
  status: "open",
  date_needed: "2099-01-10",
  start_time: null,
  is_group_job: false,
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "or", "in", "neq", "not", "order", "limit", "maybeSingle", "single", "update"]) {
    chain[m] = () => chain;
  }
  chain.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null, count: 2 });
  return {
    supabase: {
      from: () => chain,
      functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
      rpc: async (name: string, args: unknown) => {
        rpcMock(name, args);
        return { data: rpcData.value, error: null };
      },
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/successMoment", () => ({ fireSuccessMoment: vi.fn(), SUCCESS_MOMENT_LIFETIME_MS: 0 }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn(async () => undefined) }));
vi.mock("@/lib/pushPermissionNudge", () => ({ usePushPermissionNudge: () => vi.fn() }));
vi.mock("@/hooks/useStripeConnectCheck", () => ({
  useStripeConnectCheck: () => ({ checkHelperAwardEligibility: async () => ({ ok: true }) }),
}));
vi.mock("./activityActions/useOptimisticJobCache", () => ({
  useOptimisticJobCache: () => ({ optimisticallyPatchJob: () => undefined, rollbackActivity: vi.fn() }),
}));
vi.mock("./activityActions/useApplicantsState", () => ({
  useApplicantsState: () => ({
    selectedJob: JOB, setSelectedJob: vi.fn(),
    applications: applicants.rows, setApplications: vi.fn(),
    applicationsLoading: false, applicationsError: null,
    inlineApplicants: {}, setInlineApplicants: vi.fn(),
    loadingApplicants: {}, applicantErrors: {},
    loadApplications: vi.fn(), loadInlineApplicants: vi.fn(),
  }),
}));

import { PaymentHeldDialog, PAYMENT_HELD_SENTENCE } from "./PaymentHeldDialog";
import { useActivityActions } from "./useActivityActions";

type Args = Parameters<typeof useActivityActions>[0];

describe("Q997: the 'payment is held' pop-up", () => {
  it("says the owner's sentence, for either side, and closes", () => {
    const onClose = vi.fn();
    const { rerender } = render(<PaymentHeldDialog side="poster" onClose={onClose} />);
    expect(screen.getByText("Offer sent")).toBeInTheDocument();
    expect(screen.getByText(PAYMENT_HELD_SENTENCE)).toBeInTheDocument();
    expect(PAYMENT_HELD_SENTENCE).toBe("The payment is held by Louisiana Helpr until the job is done.");
    rerender(<PaymentHeldDialog side="helpr" onClose={onClose} />);
    expect(screen.getByText("You're hired")).toBeInTheDocument();
    act(() => { screen.getByRole("button", { name: "Got it" }).click(); });
    expect(onClose).toHaveBeenCalled();
    rerender(<PaymentHeldDialog side={null} onClose={onClose} />);
    expect(screen.queryByText(PAYMENT_HELD_SENTENCE)).toBeNull();
  });

  it("a sent offer opens it for the poster", async () => {
    const { result } = renderHook(() =>
      useActivityActions({
        user: { id: "poster-1" } as unknown as Args["user"],
        postedJobs: [],
        appliedApps: [],
        refresh: async () => undefined,
        setStatusFilter: vi.fn(),
      }),
    );
    const app = { id: "app-1", job_id: "job-1", helper_id: "helper-1", profiles: { full_name: "Hal" } };
    await act(async () => { await result.current.acceptApplication(app as never); });
    expect(result.current.paymentHeldSide).toBeNull();
    await act(async () => { await result.current.confirmAcceptWithDeadline(24); });
    expect(rpcMock).toHaveBeenCalledWith("accept_application", expect.objectContaining({ p_application_id: "app-1" }));
    await waitFor(() => expect(result.current.paymentHeldSide).toBe("poster"));
  });

  // W-CREWNEXT (walk 12-29): an offer for 1 of 2 crew spots told the poster about a day-before confirm and a repost a
  // crew does not have, said nothing of the open spot, and left them on Waiting, where the job is not listed.
  // @mutate src/components/job-card/PaymentHeldDialog.tsx | ...(crew ? crewSteps(crew, who?.dateNeeded ?? null) : [ | ...(false ? [] : [
  // @mutate src/components/job-card/activityActions/useOfferHandlers.ts |     if (crew && crew.filled < crew.total) { |     if (false) {
  // @mutate src/components/job-card/activityActions/useOfferHandlers.ts | cardHeld: selectedJob.payment_status === "held", crew }); | cardHeld: selectedJob.payment_status === "held" });
  it("one spot of a crew: the sheet names the open spot, no one-Helpr step, and the list goes where the job is", async () => {
    Object.assign(JOB, { is_group_job: true, helpers_needed: 2 });
    applicants.rows = [{ id: "app-1", status: "pending" }, { id: "app-2", status: "pending" }];
    try {
      const offer = async (filled: number) => {
        rpcData.value = [{ slots_filled: filled, slots_total: 2, roster_complete: filled === 2 }];
        const setStatusFilter = vi.fn();
        const { result } = renderHook(() => useActivityActions({ user: { id: "poster-1" } as unknown as Args["user"], postedJobs: [], appliedApps: [], refresh: async () => undefined, setStatusFilter }));
        await act(async () => { await result.current.acceptApplication({ id: "app-1", job_id: "job-1", helper_id: "helper-1", profiles: { full_name: "Eli H." } } as never); });
        await act(async () => { await result.current.confirmAcceptWithDeadline(24); });
        await waitFor(() => expect(result.current.paymentHeldSide).toBe("poster"));
        const { unmount } = render(<PaymentHeldDialog side="poster" who={result.current.paymentHeldWho} onClose={() => {}} />);
        const text = document.body.textContent ?? "";
        unmount();
        return { text, filter: setStatusFilter.mock.calls.map((c) => c[0]) };
      };
      const first = await offer(1);
      expect(first.text).toContain("Eli accepts");
      expect(first.text).toContain("1 spot still open");
      expect(first.filter).toEqual(["needs_you"]);
      const last = await offer(2);
      expect(last.text).not.toContain("still open");
      expect(last.filter).toEqual(["waiting"]);
      for (const { text } of [first, last]) {
        expect(text).toContain("confirm each Helpr arrived");
        expect(text).not.toMatch(/day before|repost/i);
      }
    } finally {
      Object.assign(JOB, { is_group_job: false });
      delete (JOB as { helpers_needed?: number }).helpers_needed;
      applicants.rows = [];
      rpcData.value = null;
    }
  });
});

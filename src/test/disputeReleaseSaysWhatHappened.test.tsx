/**
 * JOB-311 (Jobs deep audit 12-03): "Resolve & pay" / Close and release always toasted "payment released" even when
 * create-payment only recorded the poster's half (bothDone false). Harness: q4-67-dispute.test.tsx.
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx | releaseData?.bothDone === false ? t("jp.disputeClosedWaitsForHelprDone") : t("jp.disputeResolvedReleased") | t("jp.disputeResolvedReleased")
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { rpcMock, invokeMock, consequential, toastError } = vi.hoisted(() => ({
  rpcMock: vi.fn(), invokeMock: vi.fn(), consequential: vi.fn(), toastError: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const build = () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "not", "in", "order", "limit", "is", "or", "neq", "gte", "lte", "eq", "maybeSingle", "single"]) b[m] = () => b;
    b.then = (res: (v: unknown) => void) => res({ data: [], error: null });
    return b;
  };
  return {
    supabase: {
      from: () => build(),
      auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
      rpc: (...args: unknown[]) => rpcMock(...args),
      functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError, success: vi.fn() }) }));
vi.mock("@/lib/toastPolicy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/toastPolicy")>()),
  confirmConsequential: (...a: unknown[]) => consequential(...a),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));
vi.mock("@/components/PhotoProof", () => ({ PhotoProofGroup: () => null, PhotoProofDialog: () => null, PhotoProofRequirementNote: () => null }));

import { PostedJobActions } from "@/pages/posts/postedJobCard/PostedJobActions";

function renderCard(helperDone: string | null, onActionComplete = vi.fn()) {
  const job = {
    id: "job-1", title: "Fence", budget: 100, status: "disputed",
    customer_id: "poster-1", helper_id: "helper-1", helper_completed_at: helperDone,
    disputed_by: "poster-1", dispute_status: "open",
    dispute_deadline: new Date(Date.now() + 86_400_000).toISOString(),
    proof_before_urls: [], proof_after_urls: [],
  } as never;
  const noop = vi.fn();
  render(
    <MemoryRouter>
      <PostedJobActions
        job={job} userId="poster-1" helperNames={{ "helper-1": "Hallie H." }} completedJobMeta={{}}
        onBoost={noop} onEdit={noop} onCancel={noop} onComplete={noop} completingJobId={null}
        onNoShow={noop} onTip={noop} onReview={noop} onDispute={noop} onReport={noop}
        onViewDispute={noop} onConfirmArrival={noop} confirmingArrivalJobId={null}
        onConfirmWorking={noop} confirmingWorkingJobId={null} onActionComplete={onActionComplete}
      />
    </MemoryRouter>,
  );
  return { onActionComplete };
}

async function closeAndRelease() {
  fireEvent.click(screen.getByRole("button", { name: /Close and release|Close this dispute and release/i }));
  await act(async () => { fireEvent.click(await screen.findByRole("button", { name: /^Release payment$/i })); });
}

describe("JOB-311: Close and release says released only when it was", () => {
  beforeEach(() => {
    rpcMock.mockReset().mockResolvedValue({ data: null, error: null });
    invokeMock.mockReset();
    consequential.mockReset();
    toastError.mockReset();
  });

  it("bothDone: the payment is released", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, bothDone: true }, error: null });
    renderCard(new Date(Date.now() - 3600e3).toISOString());
    await closeAndRelease();
    await waitFor(() => expect(consequential).toHaveBeenCalledWith("Dispute resolved. The payment is released to your Helpr."));
  });

  it("not bothDone: only the poster's approval was recorded, so it does not say released", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, bothDone: false }, error: null });
    renderCard(new Date(Date.now() - 3600e3).toISOString());
    await closeAndRelease();
    await waitFor(() => expect(consequential).toHaveBeenCalledWith("Dispute closed. Your Helpr is paid once they mark the job done."));
    expect(String(consequential.mock.calls[0][0])).not.toMatch(/released/);
  });
});

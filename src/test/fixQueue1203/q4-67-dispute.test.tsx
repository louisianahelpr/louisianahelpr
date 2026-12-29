/**
 * Fix queue 1203, packet Q4-67, JOB-288's ripple on the poster's dispute card: create-payment now refuses the
 * poster's release before the Helpr marked the job done, so "Close and release" on a disputed job the Helpr never
 * marked done closes the case and says the Helpr is paid once they mark it done and the poster approves, instead of
 * a release that would come back as "the payment didn't release, contact support".
 * Since W-NOWITHDRAW (walk 12-29) the button before the Helpr's done says what it does: "Take it back".
 *
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx |       if (!job.helper_completed_at) { |       if (false) {
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx | : t("jp.disputeClosedWaitsForDone")); | : "Dispute closed. Your Helpr is paid once they mark the job done and you approve it.");
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

/** Before the Helpr's done there is nothing to release: the card and its confirm say "Take it back", in the reader's language. */
async function takeItBack(label = "Take it back") {
  expect(screen.queryByRole("button", { name: /Close and release|Release payment/i })).toBeNull();
  fireEvent.click(document.querySelector<HTMLElement>("[data-job-step-primary] button")!);
  const dialog = await screen.findByRole("alertdialog");
  expect(rpcMock, "it asks first").not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: label })); });
}

describe("Q4-67 JOB-288: closing a dispute before the Helpr marked done", () => {
  beforeEach(() => {
    rpcMock.mockReset().mockResolvedValue({ data: null, error: null });
    invokeMock.mockReset().mockResolvedValue({ data: { success: true, bothDone: true }, error: null });
    consequential.mockReset();
    toastError.mockReset();
  });

  it("JOB-288: the case closes, no release is sent, and the poster is told when the Helpr gets paid", async () => {
    const { onActionComplete } = renderCard(null);
    await takeItBack();
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("rpc_withdraw_dispute", { _job_id: "job-1" }));
    await waitFor(() => expect(consequential).toHaveBeenCalledWith("Dispute closed. Your Helpr is paid once they mark the job done and you approve it."));
    expect(invokeMock).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
    expect(onActionComplete).toHaveBeenCalled();
  });

  it("JOB-288 review: a Spanish poster reads the dispute-closed line in Spanish", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    const { esJobPoster } = await import("@/lib/i18n/esJobPoster");
    const { esJobWorking } = await import("@/lib/i18n/esJobWorking");
    setLang("es");
    await ensureLangLoaded();
    try {
      renderCard(null);
      await takeItBack(esJobWorking["jw.crewTakeBack"]);
      await waitFor(() => expect(consequential).toHaveBeenCalledWith(esJobPoster["jp.disputeClosedWaitsForDone"]));
      expect(String(consequential.mock.calls[0][0])).toMatch(/^Disputa cerrada\./);
    } finally {
      __resetLangForTests();
    }
  });

  it("JOB-288 control: with the Helpr's done, closing the case releases the payment as before", async () => {
    renderCard(new Date(Date.now() - 3600e3).toISOString());
    await closeAndRelease();
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("create-payment", { body: { action: "resolve_dispute_release", jobId: "job-1" } }));
  });
});

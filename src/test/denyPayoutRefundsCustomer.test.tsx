/**
 * JOB-576 (owner, 2026-12-22): "Deny" on a held payout refunds the customer, after a confirm step. Before, Deny only
 * froze the Helpr's payout and its dialog said nothing was refunded, so the customer's money stayed with us.
 *
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx |         const problem = await refundDeniedJob(job.id); |         const problem = null;
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | onClick={() => setStep("confirm")} | onClick={() => void run()}
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx |         if (!ok) return; |         void ok;
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx |       if (!denied) { |       if (true) {
 * @mutate src/components/admin/adminPayoutBatches/denyRefunds.ts |     if (answer?.refunded !== true) throw new Error("Couldn’t refund this job. Try again."); |
 * @mutate src/components/admin/adminPayoutBatches/denyRefunds.ts |     if (job?.payment_status === "refunded") return null; |
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | filter((j) => !j.crew && !done.has(j.id)) | filter((j) => !done.has(j.id))
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | !denied ? "Deny with no refund?" : byHand | true ? "Deny with no refund?" : byHand
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | byHand.length > 0 ? "Refund by hand" | byHand.length < 0 ? "Refund by hand"
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | body={denied ? "The denial is saved. | body={!denied ? "The denial is saved.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

type JobRow = { id: string; title: string; budget: number; status: string; payment_status: string; is_group_job: boolean };
let jobs: JobRow[] = [];
let jobIdsError: unknown = null;
const invoke = vi.fn();
const gate = vi.fn();

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn(), reportNonCritical: vi.fn() }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: (...a: unknown[]) => gate(...a) }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => (jobIdsError ? { data: null, error: jobIdsError } : { data: jobs.map((j) => ({ job_id: j.id })), error: null }),
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
    from: () => ({
      select: () => ({
        in: async (_c: string, ids: string[]) => ({ data: jobs.filter((j) => ids.includes(j.id)), error: null }),
        eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: jobs.find((j) => j.id === id) ?? null, error: null }) }),
      }),
    }),
  },
}));

import { DenyPayoutDialog } from "@/components/admin/adminPayoutBatches/DenyPayoutDialog";
import { DENY_REFUND_REASON } from "@/components/admin/adminPayoutBatches/denyRefunds";

const job = (id: string, title: string): JobRow => ({ id, title, budget: 80, status: "completed", payment_status: "escrow", is_group_job: false });
const denyHold = vi.fn();
const onClose = vi.fn();
const onRefunded = vi.fn();

const open = (alreadyDenied = false) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DenyPayoutDialog helperId="helpr-1" alreadyDenied={alreadyDenied} denyHold={denyHold} onRefunded={onRefunded} onClose={onClose} />
    </QueryClientProvider>,
  );
const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const toConfirm = async () => {
  open();
  fireEvent.change(screen.getByLabelText("Denial reason"), { target: { value: "The photos show another yard" } });
  press(/^Deny Payout$/);
  await screen.findByText("Mow the yard");
};
const refundedIds = () => invoke.mock.calls.map((c) => (c[1] as { body: { jobId: string } }).body.jobId);

beforeEach(() => {
  vi.clearAllMocks();
  jobs = [job("j1", "Mow the yard"), job("j2", "Haul the brush")];
  jobIdsError = null;
  gate.mockResolvedValue(true);
  denyHold.mockResolvedValue(true);
  invoke.mockResolvedValue({ data: { success: true, refunded: true }, error: null });
});

describe("JOB-576: Deny refunds the customer after a confirm step", () => {
  it("shows the jobs first, writes nothing, then denies once and refunds each job in full", async () => {
    await toConfirm();
    expect(screen.getByText("Haul the brush")).toBeTruthy();
    expect(screen.getByText(/can't be undone/)).toBeTruthy();
    expect(denyHold).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    press(/^Deny and Refund$/);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(denyHold).toHaveBeenCalledTimes(1);
    expect(denyHold).toHaveBeenCalledWith("helpr-1", "The photos show another yard");
    // The words written for the Helpr never go to the customer.
    expect(invoke.mock.calls).toEqual(["j1", "j2"].map((jobId) => [
      "create-payment", { body: { action: "admin_refund_general", jobId, everything: true, reason: DENY_REFUND_REASON } },
    ]));
    expect(onRefunded).toHaveBeenCalled();
  });

  it("DenyPayoutDialog: a refused Face ID denies nothing and refunds nothing", async () => {
    gate.mockResolvedValue(false);
    await toConfirm();
    press(/^Deny and Refund$/);
    await waitFor(() => expect(gate).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /^Deny and Refund$/ })).toBeEnabled());
    expect(denyHold).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("refunds nobody when the denial itself was not saved", async () => {
    denyHold.mockResolvedValue(false);
    await toConfirm();
    press(/^Deny and Refund$/);
    await waitFor(() => expect(denyHold).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /^Deny and Refund$/ })).toBeEnabled());
    expect(invoke).not.toHaveBeenCalled();
  });

  it("a refund that did not go through stays listed; Try Again does only that job and denies no second time", async () => {
    invoke.mockImplementation(async (_f: string, o: { body: { jobId: string } }) =>
      ({ data: o.body.jobId === "j2" ? { success: true } : { success: true, refunded: true }, error: null }));
    await toConfirm();
    press(/^Deny and Refund$/);
    expect(await screen.findByRole("alert")).toHaveTextContent(/refund this job/);
    expect(screen.queryByText("Mow the yard")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // It had really gone through and only the answer was lost: Try Again sees that and sends nothing more.
    jobs[1].payment_status = "refunded";
    press(/^Try Again$/);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(refundedIds()).toEqual(["j1", "j2"]);
    expect(denyHold).toHaveBeenCalledTimes(1);
  });

  it("a payout already denied opens on the refund step and never notifies the Helpr again", async () => {
    open(true);
    await screen.findByText("Mow the yard");
    press(/^Deny and Refund$|^Refund$/);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(denyHold).not.toHaveBeenCalled();
    expect(refundedIds()).toEqual(["j1", "j2"]);
  });

  it("a crew job is named for a hand refund and never refunded in full", async () => {
    jobs[1].is_group_job = true;
    await toConfirm();
    expect(document.querySelector("[data-deny-crew]")).toHaveTextContent("Haul the brush");
    expect(document.querySelector("[data-deny-refund-jobs]")).not.toHaveTextContent("Haul the brush");
    press(/^Deny and Refund$/);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(refundedIds()).toEqual(["j1"]);
  });

  it("when the jobs can't be read, nothing can be denied", async () => {
    jobIdsError = { message: "boom" };
    open();
    fireEvent.change(screen.getByLabelText("Denial reason"), { target: { value: "x" } });
    press(/^Deny Payout$/);
    expect(await screen.findByText(/Nothing was denied or refunded/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Deny/ })).toBeDisabled();
  });

  it("a payout already denied never asks to deny again, or says nothing was denied", async () => {
    jobs = [];
    const first = open(true);
    expect(await screen.findByText("No refund to send")).toBeTruthy();
    expect(screen.queryByText("Deny with no refund?")).toBeNull();
    first.unmount();
    // Only a crew job left: someone still has to refund it by hand, so the title never says there is nothing to send.
    jobs = [{ ...job("j2", "Haul the brush"), is_group_job: true }];
    const crew = open(true);
    expect(await screen.findByText("Refund by hand")).toBeTruthy();
    expect(screen.queryByText("No refund to send")).toBeNull();
    crew.unmount();
    jobIdsError = { message: "boom" };
    open(true);
    expect(await screen.findByText(/The denial is saved/)).toBeTruthy();
    expect(screen.queryByText(/Nothing was denied/)).toBeNull();
  });

  it("the Helpr's cancelled notice reads in Spanish", () => {
    const es = noticeInSpanish(`"Mow the yard" was cancelled by support and refunded to the person who posted it. Reason: ${DENY_REFUND_REASON}`);
    expect(es).toContain("Mow the yard");
    expect(es).toContain("no aprobó el pago");
  });
});

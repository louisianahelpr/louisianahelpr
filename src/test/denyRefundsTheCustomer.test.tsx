/**
 * JOB-576 (owner, 2026-12-22): "Deny" on a held payout refunds the customer, after a confirm step. Before, Deny only
 * recorded a note: the Helpr was never paid and the customer's money stayed held with nobody.
 *
 * @mutate src/components/admin/adminPayoutBatches/refundDeniedJobs.ts | jobs.filter((j) => !j.crew) | jobs
 * @mutate src/components/admin/adminPayoutBatches/refundDeniedJobs.ts | action: "admin_refund_general", jobId: job.id, reason } | action: "admin_refund_general", jobId: job.id }
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | if (!(await denyHold(draft.helperId, reason))) return; | await denyHold(draft.helperId, reason);
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx | onClick={() => (confirming ? void denyAndRefund() : setConfirming(true))} | onClick={() => void denyAndRefund()}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DenyPayoutDialog } from "@/components/admin/adminPayoutBatches/DenyPayoutDialog";

vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));

const invokeMock = vi.fn();
let jobs: Array<{ id: string; title: string; budget: number; is_group_job: boolean; helpers_needed: number }> = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: jobs.map((j) => ({ job_id: j.id })), error: null }),
    from: () => ({ select: () => ({ in: async () => ({ data: jobs, error: null }) }) }),
    functions: { invoke: (...a: unknown[]) => invokeMock(...a) },
  },
}));

const denyHold = vi.fn(async (_id: string, _reason: string) => true);
const onClose = vi.fn();
const onSettled = vi.fn();
const job = (id: string, title: string, over = {}) => ({ id, title, budget: 80, is_group_job: false, helpers_needed: 1, ...over });

async function toConfirm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <DenyPayoutDialog draft={{ helperId: "h1", reason: "Work was not done" }} onChange={vi.fn()} onClose={onClose} denyHold={denyHold} onSettled={onSettled} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Continue$/ }));
  expect(await screen.findByText("Refund the customer?")).toBeInTheDocument();
}

beforeEach(() => {
  invokeMock.mockReset().mockResolvedValue({ data: { success: true }, error: null });
  denyHold.mockReset().mockResolvedValue(true);
  onClose.mockReset();
  onSettled.mockReset();
  toastError.mockReset();
  jobs = [];
});

describe("JOB-576: Deny refunds the customer after a confirm step", () => {
  it("names the job and its price first, moves nothing until confirmed, then denies and refunds with the reason", async () => {
    jobs = [job("j1", "Mow the lawn")];
    await toConfirm();
    expect(await screen.findByText("Mow the lawn: $80")).toBeInTheDocument();
    expect(denyHold).not.toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Deny and Refund$/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(denyHold).toHaveBeenCalledWith("h1", "Work was not done");
    expect(invokeMock.mock.calls).toEqual([
      ["create-payment", { body: { action: "admin_refund_general", jobId: "j1", reason: "Work was not done" } }],
    ]);
    expect(onSettled).toHaveBeenCalled();
  });

  it("refunds nothing when the denial did not save", async () => {
    jobs = [job("j1", "Mow the lawn")];
    denyHold.mockResolvedValue(false);
    await toConfirm();
    fireEvent.click(await screen.findByRole("button", { name: /^Deny and Refund$/ }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(invokeMock).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("never refunds a crew job in full: it is named for a hand refund", async () => {
    jobs = [job("j1", "Mow the lawn"), job("j2", "Move a piano", { is_group_job: true, helpers_needed: 3 })];
    await toConfirm();
    expect(await screen.findByText("Move a piano")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Deny and Refund$/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(invokeMock.mock.calls.map((c) => (c[1] as { body: { jobId: string } }).body.jobId)).toEqual(["j1"]);
  });

  it("one failed refund is named and the others still go back", async () => {
    jobs = [job("j1", "Mow the lawn"), job("j2", "Paint a fence")];
    invokeMock.mockResolvedValueOnce({ data: { error: "This job is in a dispute." }, error: null });
    await toConfirm();
    fireEvent.click(await screen.findByRole("button", { name: /^Deny and Refund$/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(String(toastError.mock.calls[0][0])).toContain("Mow the lawn");
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });
});

/**
 * Fix queue 1203, packet Q1-01, JOB-563 (deep audit 12-03), the stalled-release half (the Manual Override half is
 * q1-01-admin.test.tsx): a job on the Stuck Jobs list (in progress, past its end, nobody marked it done) had no admin
 * button that paid the Helpr. Its row sent the admin to Jobs, whose only money controls were a refund and the old
 * money-trapping "Mark complete". Admin > Jobs now offers "Pay the Helpr" on such a job: a confirm that names the
 * amount and the Helpr, then create-payment release with forPoster + stalled (server rule and audit:
 * q1-01-stalled.edge.test.ts). Stuck Jobs itself still moves no money; its note now names this path.
 *
 * @mutate src/components/admin/adminJobs/JobDetailDialog.tsx | {!viewerIsParty && onStuckHelprPaid && canPayStuckHelpr(detailJob) && ( | {false && (
 * @mutate src/components/admin/adminJobs/PayStuckHelprButton.tsx |   return Number.isFinite(hours) && hours >= STALLED_ESCALATE_AFTER_HOURS; |   return Number.isFinite(hours);
 * @mutate src/components/admin/adminJobs/PayStuckHelprButton.tsx |         body: { action: "release", jobId: job.id, forPoster: true, stalled: true }, |         body: { action: "release", jobId: job.id, forPoster: true },
 * @mutate src/components/admin/adminStalledJobs/stalledQueue.ts |   "If the work was clearly done, open the job in Jobs and tap Pay the Helpr. " + |   "" +
 * @mutate src/components/admin/adminStalledJobs/stalledQueue.ts |   "You can still pay the Helpr from Jobs after that."; |   "";
 * @mutate src/lib/i18n/enJobPoster.ts | the ${amount} job price (plus any rush bonus) goes to {name}, | the ${amount} held goes to {name},
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Job } from "@/components/admin/adminJobs/types";

const invokeMock = vi.hoisted(() => vi.fn());
const partyMock = vi.hoisted(() => ({ value: false }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: null, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) },
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
  },
}));
vi.mock("@/components/admin/useViewerIsJobParty", () => ({ useViewerIsJobParty: () => partyMock.value }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(async () => true) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { JobDetailDialog } from "@/components/admin/adminJobs/JobDetailDialog";
import { canPayStuckHelpr } from "@/components/admin/adminJobs/PayStuckHelprButton";
import { withStuckHelprPaid } from "@/components/admin/adminJobs/adminJobsHelpers";
import { STALLED_NO_MONEY_NOTE } from "@/components/admin/adminStalledJobs/stalledQueue";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";

// Five days ago, so the scheduled end (midnight after that day) is well past the 48 hours the sweep escalates at.
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const stuck = (over: Partial<Job> = {}) =>
  ({
    id: "job-1", title: "Haul off storm debris", description: "d", category: "yard_work", status: "in_progress",
    payment_status: "escrow", budget: 120, location: "Lafayette", date_needed: daysAgo(5), start_time: null,
    estimated_hours: 3, helper_id: "h-1", customer_id: "p-1", is_group_job: false, has_active_dispute: false,
    helper_completed_at: null, poster_completed_at: null, created_at: "2026-11-01T00:00:00Z", ...over,
  }) as unknown as Job;
const props = (detailJob: Job, onStuckHelprPaid = vi.fn()) => ({
  detailJob, deleteOpen: false, jobFlags: new Map(), resolvedFlags: new Set<string>(), posterName: "Pat", helperName: "Hallie Boudreaux",
  onClose: vi.fn(), onReopenFlag: vi.fn(), onMarkFlagResolved: vi.fn(), onOpenDelete: vi.fn(), onOpenOverride: vi.fn(), onOpenRefund: vi.fn(),
  onStuckHelprPaid,
});

beforeEach(() => {
  invokeMock.mockReset();
  partyMock.value = false;
  toastMock.mockReset();
  toastMock.success.mockReset();
  toastMock.error.mockReset();
});

describe("Q1-01 JOB-563: Admin > Jobs can pay the Helpr on a stuck job", () => {
  it("JOB-563: offered only on a job the sweep would put on Stuck Jobs (in progress, held, solo, nobody done, 48h past its end)", () => {
    expect(canPayStuckHelpr(stuck())).toBe(true);
    // A day past its end is not escalated yet (the sweep waits 48 hours).
    expect(canPayStuckHelpr(stuck({ date_needed: daysAgo(1) } as Partial<Job>))).toBe(false);
    // date_needed is typed non-null on Job; a row without one still has to be refused, so the test builds it anyway.
    expect(canPayStuckHelpr(stuck({ date_needed: null } as unknown as Partial<Job>))).toBe(false);
    expect(canPayStuckHelpr(stuck({ helper_completed_at: "2026-11-02T00:00:00Z" } as Partial<Job>))).toBe(false);
    // Q4-67 JOB-288: approved by the poster before the Helpr marked it done is filed on Stuck Jobs too, and payable.
    expect(canPayStuckHelpr(stuck({ poster_completed_at: "2026-11-02T00:00:00Z" } as Partial<Job>))).toBe(true);
    expect(canPayStuckHelpr(stuck({ poster_completed_at: "2026-11-02T00:00:00Z", helper_completed_at: "2026-11-02T00:00:00Z" } as Partial<Job>))).toBe(false);
    expect(canPayStuckHelpr(stuck({ is_group_job: true, helper_id: null } as Partial<Job>))).toBe(false);
    expect(canPayStuckHelpr(stuck({ has_active_dispute: true } as Partial<Job>))).toBe(false);
    expect(canPayStuckHelpr(stuck({ payment_status: "payout_pending" } as Partial<Job>))).toBe(false);
    expect(canPayStuckHelpr(stuck({ status: "accepted" } as Partial<Job>))).toBe(false);
  });

  it("JOB-563: Pay the Helpr asks first, naming the amount and the Helpr, then pays through the stuck-job release", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, bothDone: true }, error: null });
    const onPaid = vi.fn();
    render(<JobDetailDialog {...props(stuck(), onPaid)} />);
    expect(screen.getByTestId("admin-job-stuck-note").textContent).toBe("This job is past its end and nobody marked it done, so it went on the Stuck Jobs list. If the work was done, you can pay the Helpr here.");
    fireEvent.click(screen.getByRole("button", { name: "Pay the Helpr" }));
    expect(await screen.findByText("Pay Hallie Boudreaux for this job?")).toBeTruthy();
    expect(screen.getByText(/the \$120 job price \(plus any rush bonus\) goes to Hallie Boudreaux, less the Helpr fee, and is sent in 3 days/)).toBeTruthy();
    expect(invokeMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Pay Hallie Boudreaux" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("create-payment", {
      body: { action: "release", jobId: "job-1", forPoster: true, stalled: true },
    }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith("job-1"));
    // The confirmation is shown: bare toast(), not toast.success (which renders nothing, src/lib/toastPolicy.ts).
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(String(toastMock.mock.calls[0]?.[0])).toBe("Paid. Hallie Boudreaux's payout is sent in 3 days. Both sides were told the day.");
  });

  it("JOB-563: Cancel pays nothing, and a refusal from the server is shown with nothing marked paid", async () => {
    const onPaid = vi.fn();
    render(<JobDetailDialog {...props(stuck(), onPaid)} />);
    fireEvent.click(screen.getByRole("button", { name: "Pay the Helpr" }));
    const title = await screen.findByText("Pay Hallie Boudreaux for this job?");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(title.isConnected).toBe(false));
    expect(invokeMock).not.toHaveBeenCalled();

    invokeMock.mockResolvedValue({ data: { error: "This job isn't waiting on the Stuck Jobs list, so it can't be paid this way." }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Pay the Helpr" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pay Hallie Boudreaux" }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(onPaid).not.toHaveBeenCalled();
  });

  it("JOB-563: no Pay the Helpr for an admin on the job, or on a job that is not stuck", () => {
    partyMock.value = true;
    const { unmount } = render(<JobDetailDialog {...props(stuck())} />);
    expect(screen.queryByRole("button", { name: "Pay the Helpr" })).toBeNull();
    unmount();
    partyMock.value = false;
    render(<JobDetailDialog {...props(stuck({ helper_completed_at: "2026-11-02T00:00:00Z" } as Partial<Job>))} />);
    expect(screen.getByRole("button", { name: /Refund Poster/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay the Helpr" })).toBeNull();
  });

  it("JOB-563: a paid row reads completed and payout pending without a reload", () => {
    const rows = withStuckHelprPaid([stuck(), stuck({ id: "job-2" } as Partial<Job>)], "job-1");
    expect([rows[0].status, rows[0].payment_status]).toEqual(["completed", "payout_pending"]);
    expect([rows[1].status, rows[1].payment_status]).toEqual(["in_progress", "escrow"]);
  });

  it("JOB-563: Stuck Jobs names the Pay the Helpr path in Jobs and still moves no money itself", () => {
    expect(STALLED_NO_MONEY_NOTE).toMatch(/If the work was clearly done, open the job in Jobs and tap Pay the Helpr\./);
    expect(STALLED_NO_MONEY_NOTE).toMatch(/Nothing here moves money\./);
    // JOB-563 review: create-payment pays a reviewed flag too, so the note says Mark reviewed doesn't end that path.
    expect(STALLED_NO_MONEY_NOTE).toMatch(/Marking one reviewed only records that a person looked\. You can still pay the Helpr from Jobs after that\.$/);
    expect(STALLED_NO_MONEY_NOTE).not.toMatch(/—/);
  });

  it("JOB-563: every new string has Spanish, and none reads like a template (no em dash, no exclamation)", () => {
    const keys = Object.keys(enJobPoster).filter((k) => k.startsWith("jp.adminPayStuck."));
    expect(keys.length).toBeGreaterThan(8);
    const es = esJobPoster as Record<string, string>;
    const en = enJobPoster as Record<string, string>;
    for (const k of keys) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      expect(`${en[k]} ${es[k]}`, k).not.toMatch(/—|!/);
    }
  });
});

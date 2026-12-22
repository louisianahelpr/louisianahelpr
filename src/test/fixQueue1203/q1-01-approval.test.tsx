/**
 * Fix queue 12-03, packet Q1-01, follow-ups after the train moved:
 *  - JOB-566: in "Waiting on the poster's approval", Mark reviewed ran on one tap and took the job out of the queue
 *    for good (includeResolved was stuck at false), and create-payment then refused to approve it for the poster.
 *    It is confirmed now, "Including reviewed" brings the row back with Approve for the poster, and the server
 *    accepts a request closed by Mark reviewed (src/test/edge/create-payment.test.ts, "JOB-566: ..."). Stuck Jobs'
 *    subtitle no longer sends the admin to a dispute path a stalled job does not have.
 *  - JOB-562: admin_cancel_job writes a job_cancel_id_waivers row with reason 'admin_removed', and JOB-406's
 *    20261206163412 re-added the reason check without it. The newest check must allow every reason any
 *    migration writes (PGlite: src/test/pglite/adminRemovedWaiverKept.pglite.mjs).
 *
 * @mutate src/components/admin/AdminApprovalEscalations.tsx | onClick={() => { setReviewNote(""); setConfirmingReview(row); }} | onClick={() => void run(row, "review")}
 * @mutate src/components/admin/AdminApprovalEscalations.tsx |   const shown = includeResolved ? data.rows : open; |   const shown = open;
 * @mutate supabase/migrations/20261207101551_admin_removed_waiver_kept_with_helpr_blocked.sql | 'helpr_blocked', 'admin_removed')); | 'helpr_blocked'));
 * @mutate src/components/admin/adminStalledJobs/stalledQueue.ts | "You can still pay the Helpr from Jobs after that."; | "You can still pay the Helpr from Jobs after that. Release or refund goes through the job's own dispute path.";
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankSqlComments } from "../helpers/blankNonCode";

const rpcMock = vi.hoisted(() => vi.fn());
const invokeMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }));

vi.mock("@/components/admin/seedRows", async (orig) => ({ ...(await orig<typeof import("@/components/admin/seedRows")>()), withoutTestPeople: async <T,>(rows: T[]) => rows }));
vi.mock("@/integrations/supabase/client", () => {
  const build = () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "order", "limit"]) b[m] = () => b;
    b.then = (res: (v: unknown) => void) => res({ data: [], error: null });
    return b;
  };
  return {
    supabase: {
      from: () => build(),
      rpc: (...args: unknown[]) => rpcMock(...args),
      functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    },
  };
});
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(async () => true) }));

import { AdminApprovalEscalations } from "@/components/admin/AdminApprovalEscalations";
import { STALLED_NO_MONEY_NOTE } from "@/components/admin/adminStalledJobs/stalledQueue";

const row = (over: Record<string, unknown> = {}) => ({
  job_id: "job-1", reason: "approval", title: "Mow two lawns", customer_id: "poster-1", helper_id: "helpr-1",
  budget: 100, status: "in_progress", payment_status: "escrow", helper_completed_at: "2026-10-22T17:18:33Z",
  revision_completed_at: null, is_group_job: false, escalated_at: "2026-10-23T17:30:00Z",
  resolved_at: null, resolution: null, still_waiting: true, ...over,
});
const REVIEWED = row({ job_id: "job-2", title: "Rake the yard", resolved_at: "2026-10-24T15:00:00Z", resolution: "reviewed" });

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><AdminApprovalEscalations /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q1-01 follow-ups: the approval queue keeps a way to pay the Helpr", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    invokeMock.mockReset();
    toastMock.mockReset();
    toastMock.success.mockReset();
  });

  it("JOB-566: Mark reviewed asks first, says the money stays held, and Cancel records nothing", async () => {
    rpcMock.mockImplementation(async (name: string) =>
      name === "admin_approval_escalation_queue" ? { data: [row()], error: null } : { data: true, error: null });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Mark reviewed" }));
    expect(await screen.findByText("Mark this reviewed?")).toBeTruthy();
    expect(screen.getByText(/The \$100 stays held and nobody is paid or refunded/)).toBeTruthy();
    expect(screen.getByText(/approve it for the poster under Including reviewed/)).toBeTruthy();
    expect(rpcMock).not.toHaveBeenCalledWith("resolve_approval_escalation", expect.anything());
    // Wait on the title that WAS on screen leaving (a positive wait, waitForEmptyIsVacuous), then assert it is gone.
    const askTitle = screen.getByText("Mark this reviewed?");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(askTitle.isConnected).toBe(false));
    expect(screen.queryByText("Mark this reviewed?")).toBeNull();
    expect(rpcMock).not.toHaveBeenCalledWith("resolve_approval_escalation", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    const dialog = await screen.findByRole("alertdialog");
    const confirm = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Mark reviewed");
    expect(confirm).toBeTruthy();
    fireEvent.change(screen.getByLabelText("What did you do? (required)"), { target: { value: "Called the poster" } });
    fireEvent.click(confirm as HTMLButtonElement);
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("resolve_approval_escalation", { p_job_id: "job-1", p_note: "Called the poster" }));
  });

  it("JOB-566: Including reviewed brings a reviewed job back with Approve for the poster, and no second Mark reviewed", async () => {
    rpcMock.mockImplementation(async (name: string, args: { p_include_resolved?: boolean }) =>
      name === "admin_approval_escalation_queue"
        ? { data: args?.p_include_resolved ? [row(), REVIEWED] : [row()], error: null }
        : { data: true, error: null });
    invokeMock.mockResolvedValue({ data: { success: true, bothDone: true }, error: null });
    mount();
    expect(await screen.findByText("Mow two lawns")).toBeTruthy();
    expect(screen.queryByText("Rake the yard")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /Including reviewed/ }));
    expect(await screen.findByText("Rake the yard")).toBeTruthy();
    expect(rpcMock).toHaveBeenCalledWith("admin_approval_escalation_queue", { p_include_resolved: true });
    expect(screen.getByText(/^Reviewed /)).toBeTruthy();
    // One Mark reviewed (the open row), two Approve for the poster (both still waiting).
    expect(screen.getAllByRole("button", { name: "Mark reviewed" })).toHaveLength(1);
    const approves = screen.getAllByRole("button", { name: "Approve for the poster" });
    expect(approves).toHaveLength(2);
    fireEvent.click(approves[1]);
    fireEvent.click(await screen.findByRole("button", { name: "Approve and release" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("create-payment", {
      body: { action: "release", jobId: "job-2", forPoster: true },
    }));
  });

  it("JOB-566: Stuck Jobs names the real ways to refund or pay, never a dispute path a stalled job does not have", () => {
    expect(STALLED_NO_MONEY_NOTE).toMatch(/past their end time and nobody marked them done\. The money is still held\./);
    expect(STALLED_NO_MONEY_NOTE).toMatch(/To refund the poster, open the job in Jobs\./);
    expect(STALLED_NO_MONEY_NOTE).toMatch(/To pay the Helpr, ask them to mark it done/);
    expect(STALLED_NO_MONEY_NOTE).not.toMatch(/dispute/i);
    expect(STALLED_NO_MONEY_NOTE).not.toMatch(/—/);
  });
});

describe("Q1-01 follow-ups: the waiver reason check allows every reason the migrations write", () => {
  const DIR = "supabase/migrations";
  const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
  const sqlOf = (f: string) => blankSqlComments(readFileSync(`${DIR}/${f}`, "utf8"));

  it("JOB-562: the newest job_cancel_id_waivers reason check lists admin_removed, helpr_blocked and every other written reason", () => {
    const checkRe = /ADD\s+CONSTRAINT\s+job_cancel_id_waivers_reason_check\s+CHECK\s*\(\s*reason\s+IN\s*\(([^)]*)\)\s*\)/i;
    const withCheck = files.filter((f) => checkRe.test(sqlOf(f)));
    expect(withCheck.length).toBeGreaterThan(2);
    const newest = withCheck[withCheck.length - 1];
    const allowed = new Set((sqlOf(newest).match(checkRe)?.[1] ?? "").match(/'([a-z_]+)'/g)?.map((s) => s.slice(1, -1)) ?? []);

    // Every reason a migration inserts: VALUES (<anything>, '<reason>') straight after INSERT INTO job_cancel_id_waivers.
    const written = new Set<string>();
    const insertRe = /INSERT\s+INTO\s+public\.job_cancel_id_waivers\s*\(\s*job_id\s*,\s*reason\s*\)\s*(?:VALUES\s*\([^,]+,\s*'([a-z_]+)'\s*\)|SELECT\s+[^,]+,\s*'([a-z_]+)')/gi;
    for (const f of files) {
      for (const m of sqlOf(f).matchAll(insertRe)) written.add(m[1] ?? m[2]);
    }
    expect(written.size).toBeGreaterThan(2);
    expect([...written].filter((r) => !allowed.has(r)), `${newest} must allow every written reason`).toEqual([]);
    expect(allowed.has("admin_removed") && allowed.has("helpr_blocked")).toBe(true);
  });
});

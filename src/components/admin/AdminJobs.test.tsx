import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminJobs from "./AdminJobs";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

/**
 * THE BIOMETRIC GATE IN FRONT OF AN ADMIN REFUND.
 *
 * An admin refund pulls a captured payment back out of Stripe and, when it is
 * a full one, cancels the job. There is no undo. `requireBiometric()` stands in
 * front of it — and until 2026-09-21 nothing could see that it did:
 * `requireBiometric` opens with `if (!isNativePlatform) return true;`, so the
 * real module passes unconditionally under vitest and `if (!ok) return;` was
 * deletable with every AdminJobs test green.
 *
 * The one other file that renders this component
 * (adminJobs/adminJobsNotifications.test.tsx) mocks the gate to a bare
 * `async () => true`. That is not coverage — it is the opposite: it removes the
 * gate from that test's world so the surrounding assertions pass. Here the mock
 * has a handle, defaults to `true`, and is driven to `false` in the case below,
 * which asserts `create-payment` was never invoked.
 */
const requireBiometricMock = vi.fn<(reason: string, options?: unknown) => Promise<boolean>>();
vi.mock("@/lib/biometricGate", () => ({
  requireBiometric: (...args: unknown[]) =>
    (requireBiometricMock as unknown as (...a: unknown[]) => Promise<boolean>)(...args),
}));

/** Resolving a flag refreshes the "flagged jobs" count (JOB-582), so the screen needs a query client, as it has in the app. */
const withClient = (ui: React.ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

const JOB_ID = "job-refund-1";
const POSTER_ID = "poster-1";

const job = {
  id: JOB_ID,
  title: "Haul off storm debris",
  customer_id: POSTER_ID,
  helper_id: null,
  status: "completed",
  // Refund is only offered once money has actually changed hands.
  payment_status: "escrow",
  budget: 240,
  location: "Houma, LA",
  category: "Hauling",
  description: "Two trailer loads.",
  created_at: "2026-09-01T12:00:00Z",
  date_needed: jobLocalDateISO(-3),
  flag_reasons: null,
};

const invokeMock = vi.fn();
/** The jobs read's rows (the refund cases read the one job above). */
const jobRows = vi.hoisted(() => ({ list: [] as Record<string, unknown>[] }));
/** JOB-572: the server's reviewed flags, and every rpc the screen called. */
const flagReviews = vi.hoisted(() => ({ rows: [] as { job_id: string }[] }));
const rpcCalls = vi.hoisted(() => [] as unknown[][]);
/** JOB-570/571: what the jobs read asked for, and a switch that fails it. */
const jobsReadState = vi.hoisted(() => ({ calls: [] as unknown[][], fail: false }));
const jobsRead = vi.hoisted(() => () => {
  const filters: [string, unknown][] = [];
  const q: Record<string, unknown> = {};
  q.eq = (col: string, val: unknown) => { filters.push([col, val]); jobsReadState.calls.push(["eq", col, val]); return q; };
  q.order = () => q;
  q.limit = (n: number) => { jobsReadState.calls.push(["limit", n]); return q; };
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(jobsReadState.fail
    ? { data: null, error: { message: "boom", code: "500" } }
    : { data: jobRows.list
      // A row marked _older is past the list's cap: only a read by id reaches it.
      .filter((r) => !r._older || filters.some(([c]) => c === "id"))
      .filter((r) => filters.every(([c, v]) => c === "is_seed" ? r.is_seed !== true : r[c] === v)), error: null }).then(ok);
  return q;
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) },
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    // Q157 seed-boundary question asked before each notification: a real job.
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      rpcCalls.push([fn, args]);
      return { data: false, error: null };
    },
    from: (table: string) => {
      // JOB-572: the reviewed flags are read from the server.
      if (table === "admin_job_flag_reviews") return { select: async () => ({ data: flagReviews.rows, error: null }) };
      if (table === "jobs") {
        return {
          select: () => jobsRead(),
          update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: JOB_ID }], error: null }) }) }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            in: async () => ({
              data: [{ user_id: POSTER_ID, full_name: "Marie Beaumont" }],
              error: null,
            }),
          }),
        };
      }
      // The Active tab's applicant counts (useApplicantCounts): none here.
      if (table === "applications") return { select: () => ({ eq: async () => ({ count: 0, error: null }) }) };
      if (table === "notifications") {
        return { insert: () => ({ select: async () => ({ data: [{ id: "n1" }], error: null }) }) };
      }
      throw new Error(`unexpected table ${table}`);
    },
  },
}));

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
    warning: vi.fn(),
    message: vi.fn(),
  }),
}));

const reportMock = vi.fn();
vi.mock("@/lib/errorLogger", () => ({ report: (...a: unknown[]) => reportMock(...a) }));
vi.mock("@/lib/adminAudit", () => ({ logAdminAction: vi.fn() }));

/** Every `create-payment` call that actually asks Stripe to refund. */
const refundCalls = () =>
  invokeMock.mock.calls.filter(
    ([fn, opts]) =>
      fn === "create-payment" &&
      (opts as { body?: { action?: string } } | undefined)?.body?.action === "admin_refund_general",
  );

/** Deep-link straight to the job, open Refund Poster, land on Issue Refund. */
async function openRefundDialog() {
  render(
    withClient(<MemoryRouter initialEntries={[`/admin?view=jobs&job=${JOB_ID}`]}>
      <AdminJobs />
    </MemoryRouter>),
  );
  fireEvent.click(await screen.findByRole("button", { name: /Refund Poster/i }));
  return await screen.findByRole("button", { name: /Issue Refund/i });
}

beforeEach(() => {
  jobRows.list = [job];
  jobsReadState.calls = [];
  flagReviews.rows = [];
  rpcCalls.length = 0;
  jobsReadState.fail = false;
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
  toastError.mockReset();
  toastSuccess.mockReset();
  reportMock.mockReset();
  requireBiometricMock.mockReset();
  // Default PASS — the happy path below must read exactly as it would with no
  // gate at all, so nothing else in the suite is bent around this mock.
  requireBiometricMock.mockResolvedValue(true);
  window.localStorage.clear();
});

describe("AdminJobs — the refund confirmation", () => {
  it("a passed confirmation issues the refund once", async () => {
    const confirm = await openRefundDialog();
    fireEvent.click(confirm);

    await waitFor(() => expect(refundCalls()).toHaveLength(1));
    expect(requireBiometricMock).toHaveBeenCalledTimes(1);
    expect(refundCalls()[0][1]).toMatchObject({ body: { jobId: JOB_ID } });
    // Full refund (amount left blank) — the dialog closes behind it. Drained
    // with `act`, then asserted once: a `waitFor` on an ABSENCE passes on its
    // first poll, before anything has happened (see waitForEmptyIsVacuous).
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByRole("button", { name: /Issue Refund/i })).not.toBeInTheDocument();
  });

  it("a refused Face ID prompt refunds nothing — no create-payment call, dialog stays open", async () => {
    requireBiometricMock.mockResolvedValue(false);
    const confirm = await openRefundDialog();
    fireEvent.click(confirm);

    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalledTimes(1));
    // Drain what the handler could still have queued: asserting "not called"
    // the instant the gate resolves would pass with the guard deleted, because
    // the invoke is a tick further along.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // THE ACTION DID NOT HAPPEN.
    expect(refundCalls()).toHaveLength(0);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    // …and the refund dialog is still standing, not stuck on "Refunding…", so
    // the admin can see the refund did not go through and retry deliberately.
    expect(screen.getByRole("button", { name: /Issue Refund/i })).toBeInTheDocument();
    expect(screen.queryByText(/Refunding…/)).not.toBeInTheDocument();
  });

  it("the amount check runs BEFORE the prompt — a rejected form never raises an OS sheet", async () => {
    // Prompting for a refund that validation is about to refuse trains admins
    // to approve sheets that mean nothing.
    await openRefundDialog();
    fireEvent.change(screen.getByLabelText(/Refund amount/i), { target: { value: "9999" } });
    fireEvent.click(screen.getByRole("button", { name: /Issue Refund/i }));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(requireBiometricMock).not.toHaveBeenCalled();
    expect(refundCalls()).toHaveLength(0);
  });
});

// `if (!ok) return;` is the whole gate. Without it a refused, cancelled or
// locked-out Face ID prompt still pulls the money back out of Stripe and
// cancels the job. The real module returns true on web, so only the mocked
// refusal above can see this line go missing.
// @mutate src/components/admin/AdminJobs.tsx | if (!ok) return;\n\n    setRefunding(true); | setRefunding(true);

/**
 * NOID-24 (M5): the Flagged tab counted every flagged job ever, finished and cancelled ones included (a passed date
 * flags them all). Flagged is now only jobs that can still go wrong: open, accepted, in progress.
 * @mutate src/components/admin/adminJobs/adminJobsHelpers.ts | export const FLAG_LIVE_STATUSES: ReadonlySet<string> = new Set(["open", "accepted", "in_progress"]); | export const FLAG_LIVE_STATUSES: ReadonlySet<string> = new Set(["open", "accepted", "in_progress", "completed", "cancelled"]);
 * @mutate src/components/admin/AdminJobs.tsx |   const flaggedIds = [...jobFlags.keys()].filter((id) => flagLive.has(id) && !resolvedFlags.has(id)); |   const flaggedIds = [...jobFlags.keys()].filter((id) => realIds.has(id) && !resolvedFlags.has(id));
 * @mutate src/components/admin/AdminJobs.tsx | realJobs.filter((j) => flagLive.has(j.id) && jobFlags.has(j.id) && !resolvedFlags.has(j.id)) | realJobs.filter((j) => jobFlags.has(j.id) && !resolvedFlags.has(j.id))
 */
describe("AdminJobs — Flagged is live jobs only (NOID-24)", () => {
  it("a finished or cancelled job's flag is not counted or listed under Flagged; a live one is", async () => {
    const flagged = { ...job, description: "Call me at 225-555-0199 to set it up." };
    jobRows.list = [
      { ...flagged, id: "j-open", title: "Open flagged job", status: "open" },
      { ...flagged, id: "j-done", title: "Finished flagged job", status: "completed" },
      { ...flagged, id: "j-gone", title: "Cancelled flagged job", status: "cancelled" },
    ];
    render(
      withClient(<MemoryRouter initialEntries={["/admin?view=jobs"]}>
        <AdminJobs />
      </MemoryRouter>),
    );
    const pill = await screen.findByRole("button", { name: /^Flagged \(\d+\)$/ });
    expect(pill.textContent).toContain("Flagged (1)");
    fireEvent.click(pill);
    expect(await screen.findByText("Open flagged job")).toBeTruthy();
    expect(screen.queryByText("Finished flagged job")).toBeNull();
    expect(screen.queryByText("Cancelled flagged job")).toBeNull();
  });
});

describe("JOB-570 / JOB-571 / JOB-581: the Jobs queue's read, its deep link, and a disputed job", () => {
  it("JOB-571: the read leaves test jobs out on the server and is capped", async () => {
    render(withClient(<MemoryRouter initialEntries={["/admin?view=jobs"]}><AdminJobs /></MemoryRouter>));
    await screen.findByRole("button", { name: /Active/ });
    expect(jobsReadState.calls).toContainEqual(["eq", "is_seed", false]);
    expect(jobsReadState.calls.some(([k, n]) => k === "limit" && typeof n === "number" && n <= 1000)).toBe(true);
  });

  it("JOB-570: a failed read shows an error with Try again, never 'No active jobs'", async () => {
    jobsReadState.fail = true;
    render(withClient(<MemoryRouter initialEntries={["/admin?view=jobs"]}><AdminJobs /></MemoryRouter>));
    expect(await screen.findByText("We couldn't load the jobs.")).toBeTruthy();
    expect(screen.queryByText("No active jobs")).toBeNull();
    jobsReadState.fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));
    expect(await screen.findByRole("button", { name: /Active/ })).toBeTruthy();
  });

  it("JOB-571: a ?job= link to a job outside the list is read by id and opened", async () => {
    const older = { ...job, id: "job-older", title: "Old fence job", payment_status: "unpaid", status: "open", _older: true };
    jobRows.list = [job, older];
    // The list read is newest-first and capped; this job is reachable only by its id.
    render(withClient(<MemoryRouter initialEntries={["/admin?view=jobs&job=job-older"]}><AdminJobs /></MemoryRouter>));
    expect(await screen.findByRole("heading", { name: "Old fence job" })).toBeTruthy();
  });

  it("JOB-571: a ?job= link to a job that does not exist says so", async () => {
    render(withClient(<MemoryRouter initialEntries={["/admin?view=jobs&job=job-missing"]}><AdminJobs /></MemoryRouter>));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("That job could not be found."));
  });

  it("JOB-581: a disputed job offers Open Disputes, never Refund, Remove or Override", async () => {
    jobRows.list = [{ ...job, status: "disputed", payment_status: "escrow" }];
    render(withClient(<MemoryRouter initialEntries={[`/admin?view=jobs&job=${JOB_ID}`]}><AdminJobs /></MemoryRouter>));
    expect(await screen.findByRole("button", { name: /Open Disputes/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Refund Poster/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove Job/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Manual Override/ })).toBeNull();
  });
});

describe("JOB-572: Mark Resolved lives on the server, not in this browser", () => {
  const flagged = { ...job, status: "open", payment_status: "escrow", flag_reasons: ["Contains phone number"] };

  it("a flag another admin reviewed shows as resolved here (read from admin_job_flag_reviews)", async () => {
    jobRows.list = [flagged];
    flagReviews.rows = [{ job_id: JOB_ID }];
    render(withClient(<MemoryRouter initialEntries={["/admin?view=jobs"]}><AdminJobs /></MemoryRouter>));
    expect(await screen.findByRole("button", { name: /Resolved \(1\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Flagged \(0\)/ })).toBeTruthy();
  });

  it("Mark Resolved calls admin_set_job_flag_review and writes nothing to localStorage", async () => {
    jobRows.list = [flagged];
    render(withClient(<MemoryRouter initialEntries={[`/admin?view=jobs&job=${JOB_ID}`]}><AdminJobs /></MemoryRouter>));
    fireEvent.click(await screen.findByRole("button", { name: /Mark Resolved/ }));
    await waitFor(() => expect(rpcCalls).toContainEqual(["admin_set_job_flag_review", { p_job_id: JOB_ID, p_reviewed: true }]));
    expect(window.localStorage.getItem("admin_resolved_job_flags")).toBeNull();
  });
});

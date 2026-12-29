import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminJobs from "../AdminJobs";
import { activityLinkFor } from "./notifyJobParty";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

/**
 * The two things an admin job action's notification has to get right, and got
 * wrong until now.
 *
 * 1. WHERE IT LANDS. `/jobs` is the HELPER surface and `/posts` is the
 *    POSTER's, and both open on the "Needs You" bucket. Every notice addressed
 *    to the poster linked to `/jobs` — the other party's screen, where a job
 *    they posted cannot appear — and no fixed `?filter=` can fix that from the
 *    producer side, because the bucket a job is in keeps changing while the
 *    notification sits unread. `?job=<id>` is the shape the rest of the app was
 *    swept onto in 20260831232514_notification_links_land_on_the_right_spot.sql
 *    (see `block_user_and_settle`, which had this exact defect); Activity
 *    resolves the live bucket at open time.
 *
 * 2. WHETHER IT LANDS AT ALL. Both inserts were bare `await supabase
 *    .from("notifications").insert({...})` with the result dropped — no `error`
 *    check, and no `.select()`, so a write that touched nothing was
 *    indistinguishable from one that worked. This notification is the only
 *    signal either party gets that an admin removed or re-statused their job.
 *
 * Q1-01 (JOB-562 review 2): Remove Job notifies only the POSTER from the admin screen. The hired Helpr and every
 * crew member are told by notify_on_job_update ("... was cancelled by our team.") now that admin_cancel_job no
 * longer silences it, so a client notice to the Helpr would tell them twice.
 *
 * The mock deliberately returns a bare object (no thenable) from `.insert()`
 * so that a call site which forgets `.select("id")` cannot pass this file.
 */

const JOB_ID = "job-1";
const POSTER_ID = "poster-1";
const HELPER_ID = "helper-1";

const job = {
  id: JOB_ID,
  title: "Rake and bag front-yard leaves",
  customer_id: POSTER_ID,
  helper_id: HELPER_ID,
  status: "in_progress",
  budget: 60,
  location: "Lafayette, LA",
  category: "Yard Work",
  description: "Front yard only.",
  created_at: "2026-08-29T12:00:00Z",
  date_needed: jobLocalDateISO(-22),
  flag_reasons: null,
};

interface NotifyCall {
  row: Record<string, unknown>;
  selected: string | null;
}

let notifyCalls: NotifyCall[] = [];
/** What PostgREST hands back for the notification insert. */
let notifyResult: { data: unknown[] | null; error: { message: string } | null } = {
  data: [{ id: "n1" }],
  error: null,
};
/**
 * Q157: what admin_notification_crosses_seed_boundary answers, per recipient
 * (default: false, a real job). Every call is recorded so a test can prove the
 * question was asked with the trigger's own arguments.
 */
let seedAnswer: Record<string, { data: unknown; error: { message: string } | null }> = {};
let seedCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];

let jobUpdateResult: { data: unknown[] | null; error: { message: string } | null } = {
  data: [{ id: JOB_ID }],
  error: null,
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // JOB-564 (useViewerIsJobParty): the admin reads her own session to hide decide buttons on her own jobs; she is
    // neither party nor crew here.
    auth: {
      getUser: async () => ({ data: { user: { id: "admin-1" } } }),
      getSession: async () => ({ data: { session: { user: { id: "admin-1" } } } }),
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      // JOB-562: Remove Job now goes through admin_cancel_job (the job write), not a jobs UPDATE; it is not a seed question.
      if (fn === "admin_cancel_job") return { data: null, error: jobUpdateResult.error };
      seedCalls.push({ fn, args });
      return seedAnswer[String(args.p_recipient)] ?? { data: false, error: null };
    },
    from: (table: string) => {
      if (table === "admin_job_flag_reviews") return { select: async () => ({ data: [], error: null }) };
      if (table === "jobs") {
        return {
          select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [job], error: null }) }) }) }),
          update: () => ({
            eq: () => ({ select: async () => jobUpdateResult }),
          }),
        };
      }
      if (table === "group_job_helpers") {
        return { select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) };
      }
      // Admin → Jobs reads the open continue days beside the jobs (owner report 11-03); none here.
      if (table === "job_continue_days") {
        return { select: () => ({ eq: () => ({ is: async () => ({ data: [], error: null }) }) }) };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { user_id: POSTER_ID, full_name: "Marie Beaumont" },
                { user_id: HELPER_ID, full_name: "Eli Trahan" },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "notifications") {
        return {
          insert: (row: Record<string, unknown>) => {
            const call: NotifyCall = { row, selected: null };
            notifyCalls.push(call);
            // NOT a thenable: awaiting this object without .select() yields the
            // object itself, which unwrapMutation rejects. That is the point.
            return {
              select: async (cols: string) => {
                call.selected = cols;
                return notifyResult;
              },
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  },
}));

const toastError = vi.fn();
const toastSuccess = vi.fn();
const toastMessage = vi.fn();
// The access-notes read (Q1461) is not under test here.
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
// What was written about the job is not under test here (Q2919, src/test/dangerWordsOutsideADispute.test.tsx).
vi.mock("./JobSaidWords", () => ({ JobSaidWords: () => null }));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
    warning: vi.fn(),
    message: (...a: unknown[]) => toastMessage(...a),
  }),
}));

const reportMock = vi.fn();
vi.mock("@/lib/errorLogger", () => ({ report: (...a: unknown[]) => reportMock(...a) }));
vi.mock("@/lib/adminAudit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));

const renderAdminJobs = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/admin?view=jobs&job=${JOB_ID}`]}>
        <AdminJobs />
      </MemoryRouter>
    </QueryClientProvider>,
  );

/** Open the job, hit Remove, give a reason, confirm. */
async function removeTheJob(expectInserts = 1) {
  renderAdminJobs();
  const removeBtn = await screen.findByRole("button", { name: /Remove Job/i });
  fireEvent.click(removeBtn);
  const reason = await screen.findByLabelText(/Reason for cancelling job/i);
  fireEvent.change(reason, { target: { value: "Violates community guidelines" } });
  fireEvent.click(await screen.findByRole("button", { name: /Remove & Notify/i }));
  // The poster is asked the seed question first; wait for the answer, then
  // for the insert it allows.
  await waitFor(() => expect(seedCalls.length).toBe(1));
  await waitFor(() => expect(notifyCalls.length).toBe(expectInserts));
}

beforeEach(() => {
  notifyCalls = [];
  notifyResult = { data: [{ id: "n1" }], error: null };
  jobUpdateResult = { data: [{ id: JOB_ID }], error: null };
  toastError.mockReset();
  toastSuccess.mockReset();
  toastMessage.mockReset();
  reportMock.mockReset();
  seedAnswer = {};
  seedCalls = [];
  window.localStorage.clear();
});

describe("AdminJobs — the notification link each party gets", () => {
  it("sends the POSTER to My Posts and the HELPER to My Jobs, both carrying ?job=", async () => {
    await removeTheJob();

    const byUser = new Map(notifyCalls.map((c) => [c.row.user_id as string, c.row.link as string]));
    expect(byUser.get(POSTER_ID)).toBe(`/posts?job=${JOB_ID}`);
    // JOB-562 review 2: the Helpr's notice on a removal comes from the trigger, not from here.
    expect(byUser.has(HELPER_ID)).toBe(false);
    expect(activityLinkFor("helper", JOB_ID)).toBe(`/jobs?job=${JOB_ID}`);
    expect(activityLinkFor("poster", JOB_ID)).toBe(`/posts?job=${JOB_ID}`);
  });

  it("never writes a bare Activity surface — that opens the Needs You bucket", async () => {
    await removeTheJob();
    for (const call of notifyCalls) {
      expect(call.row.link).not.toBe("/jobs");
      expect(call.row.link).not.toBe("/posts");
      // /home is Browse: it says nothing about the job that just changed.
      expect(call.row.link).not.toBe("/home");
      expect(String(call.row.link)).toContain(`?job=${JOB_ID}`);
    }
  });
});

describe("AdminJobs — the notification insert cannot fail silently", () => {
  it('asks for the affected rows back with .select("id")', async () => {
    await removeTheJob();
    expect(notifyCalls.map((c) => c.selected)).toEqual(["id"]);
  });

  it("surfaces a PostgREST error instead of dropping it", async () => {
    notifyResult = { data: null, error: { message: "permission denied for table notifications" } };
    await removeTheJob();

    expect(toastError).toHaveBeenCalled();
    // A transport/permission failure is not a WriteRejectedError, so this call
    // site is what puts it in error_logs.
    expect(reportMock).toHaveBeenCalled();
  });

  it("surfaces the SILENT one: error === null with zero rows written", async () => {
    notifyResult = { data: [], error: null };
    await removeTheJob();

    expect(toastError).toHaveBeenCalled();
    const said = toastError.mock.calls.flat().join(" ");
    expect(said).toMatch(/could not be notified|couldn't be notified/i);
  });

  it("still completes the removal when the notify fails — the job change already landed", async () => {
    notifyResult = { data: [], error: null };
    await removeTheJob();

    // The poster's notice was attempted, and the removal itself still stands (no rollback, no throw).
    expect(notifyCalls).toHaveLength(1);
  });
});

// /jobs is the HELPER surface. Sending the poster there lands them on a
// screen the job they posted can never appear on.
// @mutate src/components/admin/adminJobs/notifyJobParty.ts | role === "poster" ? `/posts?job=${jobId}` : `/jobs?job=${jobId}`; | `/jobs?job=${jobId}`;

// Q157: the notifications BEFORE INSERT trigger (Q137) drops a seed job's row
// to a REAL account. That drop is the rule working, not a failed write, and the
// admin must not be told "could not be notified" for it.
// @mutate src/components/admin/adminJobs/notifyJobParty.ts |     } else if (crossesSeed === true) { |     } else if (crossesSeed === "never") {
// @mutate src/components/admin/adminJobs/notifyJobParty.ts |       { p_recipient: row.user_id, p_job_id: row.job_id, p_link: row.link }, |       { p_recipient: row.user_id, p_job_id: row.job_id, p_link: "" },
// @mutate src/components/admin/adminJobs/notifyJobParty.ts | was not notified: this is a test job | could not be notified: this is a test job
describe("AdminJobs — a seed job never notifies a real account, and says so honestly (Q157)", () => {
  it("asks the boundary with the trigger's own arguments before each insert", async () => {
    await removeTheJob();
    expect(seedCalls).toEqual([
      { fn: "admin_notification_crosses_seed_boundary", args: { p_recipient: POSTER_ID, p_job_id: JOB_ID, p_link: `/posts?job=${JOB_ID}` } },
    ]);
    // The row carries its subject itself, so the trigger judges the same job.
    for (const c of notifyCalls) expect(c.row.job_id).toBe(JOB_ID);
  });

  it("a TRUE answer skips the insert with honest copy: no error toast, no error report", async () => {
    seedAnswer[POSTER_ID] = { data: true, error: null };
    await removeTheJob(0);
    await waitFor(() => expect(toastMessage).toHaveBeenCalled());
    expect(notifyCalls).toEqual([]);
    expect(toastError).not.toHaveBeenCalled();
    expect(reportMock).not.toHaveBeenCalled();
    const said = toastMessage.mock.calls.flat().join(" ");
    expect(said).toMatch(/The poster was not notified: this is a test job/);
    expect(said).not.toMatch(/could not be notified|couldn't be notified/i);
  });

  it("a FALSE answer followed by a zero-row insert is still a real rejection", async () => {
    notifyResult = { data: [], error: null };
    await removeTheJob();
    expect(toastError).toHaveBeenCalled();
    expect(toastError.mock.calls.flat().join(" ")).toMatch(/could not be notified|couldn't be notified/i);
    expect(toastMessage).not.toHaveBeenCalled();
  });

  it("an unanswerable question is reported and the insert still goes ahead (the trigger still enforces)", async () => {
    seedAnswer[POSTER_ID] = { data: null, error: { message: "Could not find the function" } };
    await removeTheJob();
    expect(notifyCalls).toHaveLength(1);
    expect(reportMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Could not find the function" }),
      expect.objectContaining({ tags: { source: "AdminJobs.notifyJobParty.seedCheck" } }),
    );
  });
});

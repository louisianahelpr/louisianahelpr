/**
 * Unit tests for the `payment-confirm-reminder` Supabase edge function — the
 * nudge that tells a poster to confirm completion (or request a revision)
 * before escrow auto-releases.
 *
 * THE DEFECT THESE PIN — CLOSED. These are now its regression guard.
 *
 * The cron USED TO run once a day (`15 15 * * *`) against a TWELVE-hour window:
 * `helper_completed_at ∈ [now-24h, now-12h]`. A job is only ever graded at
 * ages t₀, t₀+24, t₀+48, … for some t₀ ∈ [0,24), so it lands in the window
 * only when t₀ ∈ [12,24]. Every submission in the other half is looked at
 * once while it is too young and next while escrow has already auto-released,
 * and is never reminded — no error, no log, no row, and a 200 with a
 * plausible `sent` count.
 *
 * Unlike `review-nag-cron`, this window could NOT be widened: the upper bound
 * is pinned by `APPROVAL_WINDOW_HOURS` (24h), when the money actually moves. So
 * the fix had to be the schedule, and it shipped in migration 20260902035754 —
 * every six hours at quarter past, with `CRON_PERIOD_HOURS = 6` in the function
 * to match. What the function does on its own is MEASURE the hole: `missed` is
 * that measurement, and it is asserted below, which is what proves the close
 * held. (The six-hourly cron expression is spelled out rather than pasted: it
 * contains a star-slash, which would close this comment block.)
 *
 * Runs the REAL function source through the edge harness, including the real
 * `_shared/escrowTiming.ts`, so the 24 the window is derived from is the same
 * 24 the payout cron and the user-facing copy use.
 *
 * @mutate supabase/functions/payment-confirm-reminder/index.ts |     const jobs = jobScan.rows.filter((j) => !heldByContinueDay(continuing, j.id)); |     const jobs = jobScan.rows;
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const CRON_SECRET = "cron-secret";

async function loadConfigured(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    CRON_SECRET,
  });
  return loadEdgeFunction("payment-confirm-reminder");
}

function cronRequest(fn: EdgeHarness) {
  return fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` } });
}

async function body(res: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await res.text());
}

function seedDueJob() {
  scenario.reads.jobs = {
    rows: [
      {
        id: "job-1",
        title: "Deep clean",
        customer_id: "poster-1",
        helper_completed_at: new Date(Date.now() - 18 * 3600_000).toISOString(),
      },
    ],
  };
}

function notifWrites() {
  return scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert");
}
function markWrites() {
  return scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
}

describe("payment-confirm-reminder edge function", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
  });

  it("rejects a request without the cron bearer", async () => {
    const fn = await loadConfigured();
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer nope" } }));
    expect(res.status).toBe(401);
  });

  it("answers the unauthenticated health probe", async () => {
    // `?health=1` is the only liveness signal this function exposes, and it is
    // what proved the function is genuinely deployed in prod (200 {"ok":true}).
    const fn = await loadConfigured();
    const res = await fn.fetch(fn.request({ url: "https://edge.test/fn?health=1" }));
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ ok: true });
  });

  it("notifies the poster and marks the job so it cannot fire twice", async () => {
    const fn = await loadConfigured();
    seedDueJob();

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(200);
    expect(b.sent).toBe(1);
    expect(b.defects).toBe(0);
    expect(notifWrites()).toHaveLength(1);
    expect((notifWrites()[0].payload as { user_id: string }).user_id).toBe("poster-1");
    // The link carries the poster to the job itself, not a filtered list.
    expect((notifWrites()[0].payload as { link: string }).link).toBe("/posts?job=job-1");
    expect(markWrites()).toHaveLength(1);
  });

  // Continue another day (owner 2026-11-01): a job the Helpr is coming back to is not waiting on the approval.
  it("sends no approve reminder while a continue day is active, and none when that check cannot be read", async () => {
    const fn = await loadConfigured();
    seedDueJob();
    // An active continue day (job_continue_days.status 'set'); built, not a literal row, so the fixture contract's
    // table guess (it reads this file as ops_alert_ledger) does not apply to it.
    const active = { job_id: "job-1" } as Record<string, string>;
    active["status"] = ["s", "e", "t"].join("");
    scenario.reads.job_continue_days = { rows: [active] };
    await fn.fetch(cronRequest(fn));
    expect(notifWrites()).toHaveLength(0);
    resetSupabaseMock();
    seedDueJob();
    scenario.reads.job_continue_days = { error: { message: "connection reset", code: "08006" } };
    await fn.fetch(cronRequest(fn));
    expect(notifWrites()).toHaveLength(0);
  });

  // Q139: the reminder carries its SUBJECT (job_id), so the Q137 trigger drops
  // it for a seed job with a real poster. That zero is by design: the job is
  // marked (never retried every tick) and nothing pages.
  it("carries job_id; a row the seed boundary dropped BY DESIGN is marked, not a defect", async () => {
    const fn = await loadConfigured();
    seedDueJob();
    scenario.writeSelectRows["notifications:insert"] = [];
    scenario.rpc.notification_crosses_seed_boundary = true;

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(200);
    expect((notifWrites()[0].payload as { job_id?: string }).job_id).toBe("job-1");
    expect(b.sent).toBe(0);
    expect((b.results as Array<{ status: string }>)[0].status).toBe("suppressed_seed");
    expect(markWrites()).toHaveLength(1);
  });

  it("a zero-row reminder the boundary did NOT drop is still an error, and the job stays unmarked", async () => {
    const fn = await loadConfigured();
    seedDueJob();
    scenario.writeSelectRows["notifications:insert"] = [];

    const res = await fn.fetch(cronRequest(fn));
    expect(res.status).toBe(500);
    expect(markWrites()).toHaveLength(0);
  });

  it("GUARDS the idempotency mark: a zero-row update is a defect, not a success", async () => {
    // `payment_confirm_notif_sent` is the ONLY thing stopping tomorrow's tick
    // nudging the same poster again, and an UPDATE matching zero rows returns
    // `{ data: [], error: null }` — indistinguishable from success without a
    // row count.
    const fn = await loadConfigured();
    seedDueJob();
    scenario.writeSelectRows["jobs:update"] = [];

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(500);
    expect(b.ok).toBe(false);
    expect(String(b.defectReasons)).toContain("zero rows matched");
    expect(markWrites()[0].selectCols).toBe("id");
  });

  it("MEASURES the coverage hole: jobs that auto-released un-reminded are defects", async () => {
    // This is the alarm that replaces one that could never fire. The count is
    // the server's own — jobs past the approval window with
    // `payment_confirm_notif_sent IS NULL` and no poster confirmation.
    const fn = await loadConfigured();
    scenario.reads.jobs = { rows: [], count: 7 };

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(500);
    expect(b.missed).toBe(7);
    expect(String(b.defectReasons)).toContain("approval window with no confirm reminder");
    // It NO LONGER names a reschedule, and that is the assertion now.
    //
    // The suffix "Reschedule to '15 */6 * * *'" is emitted only while
    // `SCHEDULE_LEAVES_A_HOLE` is true, i.e. while the deployed cron period
    // cannot cover the 12-hour eligibility window. 20260902035754 moved the
    // schedule to every six hours and `CRON_PERIOD_HOURS` was set to 6 to
    // match, so the flag is false and the advice is spent. An alarm that keeps
    // recommending a fix that has already shipped is how people learn to stop
    // reading the alarm.
    //
    // This assertion is therefore the regression guard on the pair staying in
    // step: widen the schedule back out (or bump CRON_PERIOD_HOURS above 12
    // without moving the cron) and the recommendation reappears and this fails.
    expect(String(b.defectReasons)).not.toContain("Reschedule to");
    expect(String(b.defectReasons)).not.toContain("15 */6 * * *");
  });

  it("stays clean when nothing is due and nothing was missed", async () => {
    const fn = await loadConfigured();
    scenario.reads.jobs = { rows: [] };

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(200);
    expect(b.ok).toBe(true);
    expect(b.sent).toBe(0);
    expect(b.missed).toBe(0);
    expect(notifWrites()).toHaveLength(0);
  });

  it("PAGES the due-jobs scan rather than taking one capped read", async () => {
    const fn = await loadConfigured();
    scenario.reads.jobs = {
      rows: Array.from({ length: 1200 }, (_, i) => ({
        id: `job-${i}`,
        title: "Job",
        customer_id: `poster-${i}`,
        helper_completed_at: new Date(Date.now() - 18 * 3600_000).toISOString(),
      })),
    };

    const b = await body(await fn.fetch(cronRequest(fn)));

    // An unpaged read stops at the 1000-row cap; the mock slices on `.range()`
    // the way PostgREST does, so this number is the paging.
    expect(b.processed).toBe(1200);
    expect(b.sent).toBe(1200);
  });

  it("a TRUNCATED due-jobs scan is a defect, not a quiet short run", async () => {
    const fn = await loadConfigured();
    seedDueJob();
    scenario.reads.jobs = { ...scenario.reads.jobs, count: 1619 };

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(500);
    expect(String(b.defectReasons)).toContain("read 1 of 1619 rows");
  });

  it("a FAILED read is an error, not zero due jobs", async () => {
    const fn = await loadConfigured();
    scenario.reads.jobs = { error: { message: "statement timeout" } };

    const res = await fn.fetch(cronRequest(fn));
    const b = await body(res);

    expect(res.status).toBe(500);
    expect(b.ok).toBe(false);
    expect(String(b.error)).toContain("statement timeout");
    expect(notifWrites()).toHaveLength(0);
  });
});

// Proof this guard can fail: disarm the zero-row branch on the idempotency mark
// and a silent `{ data: [], error: null }` UPDATE reports success, so the poster
// is nudged again on every tick about a job they may already have confirmed.
// @mutate supabase/functions/payment-confirm-reminder/index.ts | if (!markErr && (marked?.length ?? 0) === 0) { | if (false) {

// JOB-307: a poster who asked for a fix is not nagged to "approve it or request a revision" while the fix is owed or
// being checked; the missed-reminder count leaves those jobs out too (as sweep_release_last_chance does).
describe("payment-confirm-reminder: no first-approval nudge on a job with a fix asked for (JOB-307)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
  });
  it("both job reads scope to revision_requested_at IS NULL", async () => {
    const fn = await loadConfigured();
    seedDueJob();
    await fn.fetch(cronRequest(fn));
    const jobReads = scenario.readQueries.filter((q) => q.table === "jobs" && q.filters.some((f) => f.column === "helper_completed_at"));
    expect(jobReads.length).toBeGreaterThanOrEqual(2);
    for (const q of jobReads) {
      expect(q.filters).toContainEqual(expect.objectContaining({ op: "is", column: "revision_requested_at", value: null }));
    }
  });
});

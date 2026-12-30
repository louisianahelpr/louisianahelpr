/**
 * Fix queue 1203, packet Q1-23, JOB-412: applicants were never told when a listing closed without a hire. GRO-02 b (owner
 * 2026-12-29) moved that notice into the jobs trigger that closes their applications, so a job its poster cancels tells
 * them too (src/test/applicantsToldWhenNobodyHired.test.ts). This holds the sweep to the poster's own notice: a second
 * writer here would tell every applicant twice. Runs the REAL function source through the edge harness.
 *
 * @mutate supabase/functions/auto-expire-jobs/index.ts |         title: "Your job expired", |         title: "This job closed",
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const CRON_SECRET = "cron-secret-q123-expired";

async function load(): Promise<EdgeHarness> {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
  return loadEdgeFunction("auto-expire-jobs");
}

const lastWeek = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" })
  .format(new Date(Date.now() - 7 * 24 * 3_600_000));

function seed(job: Record<string, unknown>, apps: Array<{ helper_id: string | null }>) {
  scenario.reads.jobs = {
    rows: [],
    selectOverrides: [
      { includes: "accepted_at", result: { rows: [] } },
      { includes: "*", result: { rows: [job] } },
    ],
  };
  scenario.reads.applications = { rows: apps };
  scenario.writeSelectRows.jobs = [{ id: job.id }];
  scenario.rpc.start_underfilled_crews = 0;
  scenario.rpc.expire_unanswered_offers = 0;
  scenario.rpc.expire_pending_direct_offers = 0;
}

const job = (over: Record<string, unknown> = {}) => ({
  id: "job-exp", title: "Deep clean 2 bedroom house", customer_id: "poster-1", helper_id: null, status: "open",
  payment_status: "escrow", date_needed: lastWeek, expires_at: null, is_group_job: false,
  offered_to_helper_id: null, direct_offer_status: null, ...over,
});

async function run(fn: EdgeHarness, status = 200): Promise<string> {
  const res = await fn.fetch(fn.request({
    method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` }, url: "https://edge.test/auto-expire-jobs",
  }));
  const body = await res.text();
  expect(res.status, body).toBe(status);
  return body;
}

const notices = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert")
  .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[]);

describe("Q1-23 JOB-412: an expired listing", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });

  it("JOB-412: the sweep tells the poster only; the applicants are the trigger's, never told twice", async () => {
    const fn = await load();
    seed(job(), [{ helper_id: "helpr-a" }, { helper_id: "helpr-b" }]);
    await run(fn);
    expect(notices().map((n) => [n.user_id, n.title])).toEqual([["poster-1", "Your job expired"]]);
  });

  it("JOB-412: a never-funded listing (never shown to anyone) is closed quietly, no applicant notice", async () => {
    const fn = await load();
    seed(job({ payment_status: "pending" }), [{ helper_id: "helpr-a" }]);
    await run(fn);
    expect(notices()).toEqual([]);
  });
});

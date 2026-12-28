/**
 * Fix queue 1203, packet Q1-13 (edge half). JOB-255 (Jobs deep audit 12-03, High): arrival-confirm-reminder scanned
 * every arrival without poster_confirmed_arrival_at, GPS-verified ones and ones the Helpr already marked done
 * included. It told the poster "tap Confirm they've arrived so they can start work" (false: they already could),
 * then at 24h paged every admin, posted a Slack ops alert and told the Helpr "our team is reviewing it", on a healthy
 * job. Measured on prod 12-03: both job_arrival_confirm_nudges rows were GPS-verified real jobs.
 *
 * The REAL function through the edge harness. The harness hands every seeded row to the function regardless of
 * filters, so the scan's WHERE is asserted on the recorded query (readQueries), which is what PostgREST would apply.
 *
 * Red before (origin/train/ftux-1203 9d13421c84): the jobs scan carried no helper_arrival_verified_at or
 * helper_completed_at filter.
 *
 * @mutate supabase/functions/arrival-confirm-reminder/index.ts |         .is("helper_arrival_verified_at", null)\n        .is("helper_completed_at", null)\n |         .is("helper_completed_at", null)\n
 * @mutate supabase/functions/arrival-confirm-reminder/index.ts |         .is("helper_completed_at", null)\n        .not("customer_id", "is", null) |         .not("customer_id", "is", null)
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const CRON_SECRET = "cron-secret-arrival";

describe("Q1-13 arrival-confirm-reminder (JOB-255)", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });

  it("JOB-255: the scan skips GPS-verified arrivals and jobs the Helpr already marked done, so a verified arrival gets no nudge and no escalation", async () => {
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
    scenario.reads.jobs = { rows: [] };
    scenario.reads.job_arrival_confirm_nudges = { rows: [] };
    const fn = await loadEdgeFunction("arrival-confirm-reminder");
    const res = await fn.fetch(
      fn.request({ method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` }, url: "https://edge.test/arrival-confirm-reminder" }),
    );
    expect(res.status).toBe(200);

    const scans = scenario.readQueries.filter((q) => q.table === "jobs");
    // Not vacuous: the scan ran, and still carries its existing scope.
    expect(scans.length).toBeGreaterThan(0);
    for (const q of scans) {
      const isNull = q.filters.filter((f) => f.op === "is" && f.value === null).map((f) => f.column);
      expect(isNull).toContain("poster_confirmed_arrival_at");
      expect(isNull, "a GPS-verified arrival needs no poster tap (10-08 rule)").toContain("helper_arrival_verified_at");
      expect(isNull, "a job the Helpr marked done is past arrival").toContain("helper_completed_at");
    }
    // Nothing was sent for the empty scan.
    expect(scenario.writes.filter((w) => w.table === "notifications")).toEqual([]);
  });
});

/**
 * Fix queue 1203, packet Q3-44 (edge half). FTU-0385 (first-time user audit 12-03, High, trust): the arrival reminders
 * told the poster "tap Confirm they've arrived so they can start work", then "your Helpr has been waiting 2 hours",
 * and at 24h paged admins and told the Helpr our team was reviewing it. JOB-255 (Q1-13) already dropped GPS-verified
 * arrivals and jobs the Helpr marked done from the scan. What was left: a Helpr who tapped Start working (job_tracking
 * 'working' or 'done', the same rows public.job_work_started reads) was still nudged and escalated, and the words said
 * the Helpr was blocked and how long they waited, without naming them.
 *
 * The REAL function through the edge harness.
 *
 * Red before (origin/train/ftux-1203 8f979a65f1): a working job got the first nudge; the copy read "so they can start
 * work" / "has been waiting 2 hours" and never named the Helpr.
 *
 * @mutate supabase/functions/arrival-confirm-reminder/index.ts |       if (working.has(job.id)) continue; |       if (working.has("never")) continue;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const CRON_SECRET = "cron-secret-arrival";
const HOUR = 3_600_000;
const POSTER = "poster-1";
const HELPR = "helpr-1";

const job = (id: string, arrivedHoursAgo: number) => ({
  id,
  title: `Rake the yard ${id}`,
  customer_id: POSTER,
  helper_id: HELPR,
  helper_arrived_at: new Date(Date.now() - arrivedHoursAgo * HOUR).toISOString(),
  helper_arrival_verified_at: null,
  helper_arrival_near_miss_at: null,
  helper_arrival_near_miss_ft: null,
});

async function run() {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
  const fn = await loadEdgeFunction("arrival-confirm-reminder");
  const res = await fn.fetch(
    fn.request({ method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` }, url: "https://edge.test/arrival-confirm-reminder" }),
  );
  expect(res.status).toBe(200);
}

const notifs = () =>
  scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .map((w) => w.payload as { user_id: string; job_id: string; title: string; message: string });

describe("Q3-44 arrival-confirm-reminder (FTU-0385)", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
    scenario.reads.user_blocks = { rows: [] };
    scenario.reads.profiles = { rows: [{ full_name: "Marie Broussard" }] };
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    scenario.writeSelectRows.job_arrival_confirm_nudges = [{ job_id: "claimed" }];
    scenario.writeSelectRows.notifications = [{ id: "n-1" }];
  });

  it("FTU-0385: a Helpr who already tapped Start working gets no nudge; an unverified arrival still does, naming the Helpr", async () => {
    scenario.reads.jobs = { rows: [job("job-working", 0.5), job("job-waiting", 0.5)] };
    scenario.reads.job_arrival_confirm_nudges = { rows: [] };
    scenario.reads.job_tracking = { rows: [{ job_id: "job-working", helper_id: HELPR, status: "working" }] };
    await run();

    // The tracking read asks only for started work.
    const tracking = scenario.readQueries.filter((q) => q.table === "job_tracking");
    expect(tracking.length).toBe(1);
    expect(tracking[0].filters.find((f) => f.op === "in" && f.column === "status")?.value).toEqual(["working", "done"]);

    const sent = notifs();
    // Not vacuous: the waiting job was nudged.
    expect(sent.map((n) => n.job_id)).toEqual(["job-waiting"]);
    expect(sent[0].user_id).toBe(POSTER);
    expect(sent[0].message).toBe('"Rake the yard job-waiting": Marie B. says they\'re at the job. Tap Confirm they\'ve arrived so they can start.');
    expect(sent[0].message).not.toMatch(/—/);
  });

  it("FTU-0385: the second nudge never says how long the Helpr waited, and another Helpr's tracking row does not count", async () => {
    scenario.reads.jobs = { rows: [job("job-waiting", 3)] };
    scenario.reads.job_arrival_confirm_nudges = {
      rows: [{ job_id: "job-waiting", first_sent_at: new Date(Date.now() - 2.5 * HOUR).toISOString(), second_sent_at: null, escalated_at: null }],
    };
    // A crew member's or a replaced Helpr's row is not the hired Helpr starting.
    scenario.reads.job_tracking = { rows: [{ job_id: "job-waiting", helper_id: "someone-else", status: "working" }] };
    await run();

    const sent = notifs();
    expect(sent).toHaveLength(1);
    expect(sent[0].message).toBe(
      '"Rake the yard job-waiting": Marie B. is still waiting for you to confirm they arrived. If they aren\'t there, open the job to report it.',
    );
    expect(sent[0].message).not.toMatch(/2 hours|can start work/);
  });

  it("FTU-0385: a started job is never escalated to admins or the Helpr at 24h", async () => {
    scenario.reads.jobs = { rows: [job("job-done-ish", 25)] };
    scenario.reads.job_arrival_confirm_nudges = {
      rows: [{ job_id: "job-done-ish", first_sent_at: new Date(Date.now() - 24 * HOUR).toISOString(), second_sent_at: new Date(Date.now() - 22 * HOUR).toISOString(), escalated_at: null }],
    };
    scenario.reads.job_tracking = { rows: [{ job_id: "job-done-ish", helper_id: HELPR, status: "done" }] };
    await run();
    expect(notifs()).toEqual([]);
    expect(scenario.writes.filter((w) => w.table === "job_arrival_confirm_nudges")).toEqual([]);
  });
});

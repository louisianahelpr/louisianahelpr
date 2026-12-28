/**
 * JWO-05 / JWO-23, the edge half (review of 8858d68e05).
 *   - arrival-confirm-reminder skipped every crew: it read jobs with a helper_id, and a crew has none. A member who
 *     checked in with location off waited for a tap nobody was reminded about. Each member is reminded about on their own.
 *   - process-scheduled-payouts left a crew out for good once a report on it had been taken back (disputed_at stays).
 * The REAL reminder through the edge harness; its filters are asserted on the recorded query.
 *
 * @mutate supabase/functions/arrival-confirm-reminder/index.ts |     for (const job of [...scan.rows, ...crewArrivals]) { |     for (const job of [...scan.rows]) {
 * @mutate supabase/functions/arrival-confirm-reminder/index.ts |         .in("jobs.status", ["accepted", "in_progress", "disputed"]) |         .in("jobs.status", ["accepted", "in_progress"])
 * @mutate supabase/functions/arrival-confirm-reminder/index.ts |           .upsert({ slot_id: job.slot_id, first_sent_at: stamp }, { onConflict: "slot_id", ignoreDuplicates: true }) |           .upsert({ slot_id: job.id, first_sent_at: stamp }, { onConflict: "slot_id", ignoreDuplicates: true })
 * @mutate supabase/functions/process-scheduled-payouts/index.ts |         .or("disputed_at.is.null,dispute_status.in.(resolved,auto_resolved)"); |         .is("disputed_at", null);
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { loadEdgeFunction } from "./edge/harness";
import { resetEnv, setEnv } from "./edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "./edge/mocks/supabase";
import { resetSharedMocks } from "./edge/mocks/shared";
import { blankComments } from "./helpers/blankNonCode";
import { noticeEmailBranches } from "./helpers/noticeEmailList";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const CRON_SECRET = "cron-secret-arrival";
const HOUR = 3_600_000;
const member = (slot: string, helper: string, hoursAgo: number, nearMissFt: number | null = null) => ({
  id: slot, job_id: "crew-1", helper_id: helper,
  helper_arrived_at: new Date(Date.now() - hoursAgo * HOUR).toISOString(), helper_arrival_verified_at: null,
  helper_arrival_near_miss_at: nearMissFt === null ? null : new Date(Date.now() - hoursAgo * HOUR).toISOString(), helper_arrival_near_miss_ft: nearMissFt,
  jobs: { title: "Clean gutters", customer_id: "poster-1" },
});
const run = async () => {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
  const fn = await loadEdgeFunction("arrival-confirm-reminder");
  const res = await fn.fetch(fn.request({ method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` }, url: "https://edge.test/arrival-confirm-reminder" }));
  expect(res.status).toBe(200);
};
const sent = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => w.payload as { user_id: string; title: string; message: string; link: string });
const claims = () => scenario.writes.filter((w) => w.table === "crew_arrival_confirm_nudges").map((w) => w.payload as Record<string, string>);

describe("the poster of a crew is reminded about each arrival nobody proved", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
    scenario.reads.user_blocks = { rows: [] };
    scenario.reads.profiles = { rows: [{ full_name: "Marie Broussard" }] };
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    scenario.reads.jobs = { rows: [] };
    scenario.reads.crew_arrival_confirm_nudges = { rows: [] };
    scenario.writeSelectRows.crew_arrival_confirm_nudges = [{ slot_id: "claimed" }];
    scenario.writeSelectRows.notifications = [{ id: "n-1" }];
  });

  it("30 minutes on: by name, once per member, and never 'report it'", async () => {
    scenario.reads.group_job_helpers = { rows: [member("slot-1", "m1", 0.6), member("slot-2", "m2", 0.7), member("slot-3", "m3", 0.2)] };
    await run();
    expect(sent().map((n) => [n.user_id, n.title, n.message])).toEqual(Array(2).fill([
      "poster-1", "Did your Helpr arrive?", '"Clean gutters": Marie B. says they\'re at the job. Tap Confirm they\'ve arrived so they can finish their part.',
    ]));
    expect(sent()[0].link).toBe("/posts?job=crew-1");
    expect(claims().map((c) => c.slot_id)).toEqual(["slot-1", "slot-2"]);
    expect(scenario.writes.filter((w) => w.table === "job_arrival_confirm_nudges")).toEqual([]);
  });

  it("2 hours after that: asked again, with what to do if they aren't there", async () => {
    scenario.reads.group_job_helpers = { rows: [member("slot-1", "m1", 3), member("slot-2", "m2", 3, 900)] };
    scenario.reads.crew_arrival_confirm_nudges = { rows: ["slot-1", "slot-2"].map((slot_id) => ({ slot_id, first_sent_at: new Date(Date.now() - 2.4 * HOUR).toISOString(), second_sent_at: null, escalated_at: null })) };
    await run();
    expect(sent().map((n) => n.message)).toEqual([
      '"Clean gutters": Marie B. is still waiting for you to confirm they arrived. If they aren\'t there, message them from the job.',
      '"Clean gutters": Marie B. checked in 900 ft from the map pin. If they\'re there, tap Confirm they\'ve arrived. If they aren\'t, message them from the job.',
    ]);
    // Read once: each read replays every migration (three reads took 7 s here and passed 20 s in CI, 2026-12-28).
    const emailed = noticeEmailBranches();
    expect(emailed.length).toBeGreaterThan(5);
    for (const n of sent()) {
      expect(noticeInSpanish(n.message)).toMatch(/Marie B\./);
      expect(noticeInSpanish(n.message)).not.toBe(n.message);
      // This function emails it; the database must not email the same title again.
      expect(emailed.some((b) => b.titles.includes(n.title) || b.likes.some((re) => re.test(n.title))), n.title).toBe(false);
    }
  });

  it("a day on: an admin and that member hear it", async () => {
    scenario.reads.group_job_helpers = { rows: [member("slot-1", "m1", 25)] };
    scenario.reads.crew_arrival_confirm_nudges = { rows: [{ slot_id: "slot-1", first_sent_at: new Date(Date.now() - 24 * HOUR).toISOString(), second_sent_at: new Date(Date.now() - 22 * HOUR).toISOString(), escalated_at: null }] };
    await run();
    expect(sent().map((n) => [n.user_id, n.title])).toEqual([["admin-1", "Arrival not confirmed in 24h"], ["m1", "We've asked support to step in"]]);
  });

  it("asks for exactly the arrivals the poster can still confirm, on live and held crews", async () => {
    scenario.reads.group_job_helpers = { rows: [] };
    await run();
    const [q] = scenario.readQueries.filter((r) => r.table === "group_job_helpers");
    const nulls = q.filters.filter((f) => f.op === "is" && f.value === null).map((f) => f.column).sort();
    expect(nulls).toEqual(["helper_arrival_verified_at", "helper_completed_at", "poster_confirmed_arrival_at"]);
    expect(q.filters.find((f) => f.column === "jobs.status")?.value).toEqual(["accepted", "in_progress", "disputed"]);
    expect(q.filters.find((f) => f.column === "jobs.is_seed")?.value).toBe(false);
  });
});

describe("a report taken back leaves early pay on its day", () => {
  it("the payout run's early pass reads an open report, not an old one: the main pass's own condition", () => {
    const src = blankComments(readFileSync("supabase/functions/process-scheduled-payouts/index.ts", "utf8"));
    const early = src.slice(src.indexOf("let earlyQuery"), src.indexOf("const { data: earlyRows"));
    expect(early).toContain('.or("disputed_at.is.null,dispute_status.in.(resolved,auto_resolved)")');
    expect(early).not.toContain('.is("disputed_at", null)');
  });
});

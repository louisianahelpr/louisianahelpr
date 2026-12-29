/**
 * W-NEEDS (release 8): a crew member's card follows that member's own part, and a report about someone else on the crew
 * never reads as a report about them. The two reads behind it landed with no test, which took src/hooks under its
 * coverage floor (main Vitest 52505390346, #5419). Each failed read is reported and leaves the card as it was.
 *
 * @mutate src/hooks/useActivityData.ts | .map((d) => [d.job_id, mine.has(d.id)]) | .map((d) => [d.job_id, true])
 * @mutate src/hooks/useActivityData.ts | .filter((s) => s.report_words) | .filter(() => true)
 * @mutate src/hooks/useActivityData.ts |     report(error, { severity: "warning", tags: { source: "useActivityData.crewReportsAboutMe" } });\n |
 * @mutate src/hooks/useActivityData.ts |     report(res.error, { severity: "warning", tags: { source: "useActivityData.myCrewSlots" } });\n |
 * @mutate src/hooks/useActivityData.ts | a.status === "accepted" && jobMap.get(a.job_id)?.is_group_job === true | a.status === "accepted"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  errors: {} as Record<string, { message: string; code: string } | undefined>,
  jobs: [] as unknown[],
  asked: [] as { table: string; col: string; ids: unknown }[],
}));
const report = vi.hoisted(() => vi.fn());

vi.mock("@/lib/errorLogger", () => ({ report }));
vi.mock("@/lib/jobSeriesState", () => ({ fetchJobSeriesState: async () => new Map() }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "is", "or", "order", "limit", "not", "gte", "lte"]) b[m] = () => b;
    b.in = (col: string, ids: unknown) => { db.asked.push({ table, col, ids }); return b; };
    b.then = (ok: (r: unknown) => unknown) => ok(db.errors[table] ? { data: null, error: db.errors[table], count: null } : { data: db.rows[table] ?? [], error: null, count: 0 });
    return b;
  };
  const rpc = (name: string) => ({ then: (ok: (r: unknown) => unknown) => ok({ data: name === "get_jobs_for_my_applications" ? db.jobs : [], error: null }) });
  return { supabase: { from, rpc } };
});

import { fetchAppliedActivity } from "./useActivityData";

const crew = (id: string, status: string) => ({ id, status, is_group_job: true, customer_id: "p1", parent_job_id: null, recurrence_days: null });
const slot = (job_id: string) => ({ job_id, helper_confirmed_at: "2026-12-20T12:00:00Z", helper_completed_at: null });
const jobOf = async (id: string) => (await fetchAppliedActivity("me")).appliedApps.find((a) => a.job_id === id)?.job as unknown as Record<string, unknown>;
const sources = () => report.mock.calls.map(([, o]) => (o as { tags?: { source?: string } })?.tags?.source);

beforeEach(() => {
  report.mockClear();
  db.asked = [];
  db.errors = {};
  db.jobs = [crew("mine", "disputed"), crew("theirs", "disputed"), crew("calm", "in_progress"), { ...crew("solo", "accepted"), is_group_job: false }];
  db.rows = {
    applications: ["mine", "theirs", "calm", "solo"].map((job_id, i) => ({ id: `a${i}`, job_id, helper_id: "me", status: "accepted", created_at: `2026-12-0${i + 1}` })),
    group_job_helpers: [slot("mine"), slot("theirs"), slot("calm")],
    disputes: [{ id: "d-mine", job_id: "mine" }, { id: "d-theirs", job_id: "theirs" }],
    // A side with no words is a crew mate who was only asked; it is not a report about them.
    crew_dispute_sides: [{ dispute_id: "d-mine", report_words: "Left early" }, { dispute_id: "d-theirs", report_words: null }],
  };
});

describe("a crew member's applied rows carry their own part", () => {
  it("their roster row rides on each crew job, and on no one-person job", async () => {
    expect((await jobOf("calm")).crew_slot).toMatchObject({ job_id: "calm", helper_confirmed_at: "2026-12-20T12:00:00Z" });
    expect(await jobOf("solo")).not.toHaveProperty("crew_slot");
    expect(db.asked.find((q) => q.table === "group_job_helpers")?.ids).toEqual(["mine", "theirs", "calm"]);
  });

  it("a report reads as about me only when it is; a job with no report is not asked about", async () => {
    expect((await jobOf("mine")).crew_report_about_me).toBe(true);
    expect((await jobOf("theirs")).crew_report_about_me).toBe(false);
    expect(await jobOf("calm")).not.toHaveProperty("crew_report_about_me");
    expect(db.asked.find((q) => q.table === "disputes")?.ids).toEqual(["mine", "theirs"]);
  });

  it.each(["disputes", "crew_dispute_sides"])("a failed %s read is reported and claims nothing about me", async (table) => {
    db.errors[table] = { message: "down", code: "500" };
    const job = await jobOf("mine");
    expect(job).toHaveProperty("crew_slot");
    expect(job).not.toHaveProperty("crew_report_about_me");
    expect(sources()).toContain("useActivityData.crewReportsAboutMe");
  });

  it("a failed roster read is reported and leaves the job's own row", async () => {
    db.errors.group_job_helpers = { message: "down", code: "500" };
    const job = await jobOf("mine");
    expect(job.status).toBe("disputed");
    expect(job).not.toHaveProperty("crew_slot");
    expect(sources()).toContain("useActivityData.myCrewSlots");
  });
});

/**
 * CLASS GUARD (Q167): every cleanup_/prune_/sweep_ function is actually run.
 *
 * THE BUG (measured on prod, 2026-09-23): cleanup_stripe_webhook_events() and
 * cleanup_observability_tables() existed with no cron.job, trigger or caller,
 * while three webhook functions said events "prune at 30 days". 9 webhook rows
 * and 221 analytics rows sat past their windows. Fixed by
 * 20260923143321_schedule_unscheduled_pruners.sql.
 *
 * THE CLASS, from the migrations: every function named cleanup_*, prune_* or
 * sweep_* that no later migration drops must appear inside some
 * cron.schedule(...) call, or be listed in MANUAL with its reason. Two-way:
 * a MANUAL entry that is scheduled, or no longer defined, fails too.
 *
 * @mutate supabase/migrations/20260923143321_schedule_unscheduled_pruners.sql | PERFORM cron.schedule('cleanup-stripe-webhook-events', | PERFORM cron.unschedule_x('cleanup-stripe-webhook-events',
 * @mutate supabase/migrations/20260925231818_cron_work_visibility.sql | CREATE FUNCTION public.cleanup_stripe_webhook_events() | CREATE FUNCTION public.cleanup_stripe_webhook_events_gone()
 * @mutate supabase/functions/signup-lead-reminders/index.ts | supabase.rpc("sweep_signup_leads") | supabase.rpc("sweep_signup_leads_x")
 * @mutate supabase/migrations/20261009223714_signup_leads.sql | '/functions/v1/signup-lead-reminders', | '/functions/v1/signup-lead-reminders-x',
 *
 * EDGE-RUN pruners (2026-10-09, sign-up leads): a pruner may also be run by a
 * scheduled EDGE function, i.e. a function directory that some cron.schedule
 * posts to (`/functions/v1/<dir>`) and whose code calls `.rpc("<pruner>")`.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const MIG = join(process.cwd(), "supabase", "migrations");
const sql = readdirSync(MIG)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => blankSqlComments(readFileSync(join(MIG, f), "utf8")))
  .join("\n");

/** Pruners that are deliberately run by hand, each with why. Empty on 2026-09-23. */
// @two-way src/test/prunersAreScheduled.test.ts:listed as manual but scheduled or gone
// Not scheduled by name: each runs inside a wrapper sweep that cron runs every few minutes.
const MANUAL: Record<string, string> = {
  sweep_come_back_reminders: "run by sweep_job_continue_day_reminders (20261228101502, JWO-07), which cron 'sweep-job-continue-day-reminders' runs every 10 minutes",
  sweep_declutter_free_asks: "run by sweep_deadline_reminders (20261102011547), which cron 'declutter-book-by-reminders' runs every 10 minutes",
  sweep_declutter_talk_reminders: "run by sweep_chat_unread_reminders (20261101200929), which cron 'sweep-unread-message-reminders' runs every 5 minutes",
  sweep_home_talk_reminders: "run by sweep_chat_unread_reminders (20261228141836, HOM-22), which cron 'sweep-unread-message-reminders' runs every 5 minutes",
  sweep_jobs_needs_you_reminders: "run by sweep_deadline_reminders (20261221203040), which cron 'declutter-book-by-reminders' runs every 10 minutes",
  sweep_needs_you_reminders: "run by sweep_deadline_reminders (20261102002011, 20261102011547), which cron 'declutter-book-by-reminders' runs every 10 minutes",
  sweep_shop_talk_reminders: "run by sweep_chat_unread_reminders (20261206172129, SHO-383), which cron 'sweep-unread-message-reminders' runs every 5 minutes",
};

const NAME = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?((?:cleanup|prune|sweep)_\w+)\s*\(/gi;
const DROP = /DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?((?:cleanup|prune|sweep)_\w+)/gi;

// Dropped = its last DROP comes after its last CREATE. A DROP followed by a
// CREATE is a return-type change (CJ-007, 20260925231818), not a removal.
const lastAt = (re: RegExp) => {
  const at = new Map<string, number>();
  for (const m of sql.matchAll(re)) at.set(m[1].toLowerCase(), m.index!);
  return at;
};
const created = lastAt(NAME);
const droppedAt = lastAt(DROP);
const pruners = [...created.keys()]
  .filter((n) => !((droppedAt.get(n) ?? -1) > created.get(n)!))
  .sort();
const sqlScheduled = (name: string) => new RegExp(`cron\\.schedule\\s*\\([^;]*\\b${name}\\b`, "i").test(sql);

/** Edge functions some cron.schedule posts to, mapped to the source they run. */
const FUNCTIONS = join(process.cwd(), "supabase", "functions");
const scheduledEdge = [...sql.matchAll(/cron\.schedule\s*\([^;]*?\/functions\/v1\/([a-z0-9-]+)/gi)]
  .map((m) => m[1])
  .filter((dir, i, a) => a.indexOf(dir) === i && existsSync(join(FUNCTIONS, dir, "index.ts")))
  .map((dir) => blankComments(readFileSync(join(FUNCTIONS, dir, "index.ts"), "utf8")));
const edgeScheduled = (name: string) =>
  scheduledEdge.some((src) => new RegExp(`\\.rpc\\(\\s*["']${name}["']`).test(src));
const scheduled = (name: string) => sqlScheduled(name) || edgeScheduled(name);

describe("every prune/cleanup/sweep function runs (Q167)", () => {
  it("finds the pruners (the parse is not empty)", () => {
    expect(pruners).toContain("cleanup_stripe_webhook_events");
    expect(pruners.length).toBeGreaterThan(10);
  });

  it("reads the scheduled edge functions (the edge parse is not empty)", () => {
    expect(scheduledEdge.length).toBeGreaterThan(10);
    expect(edgeScheduled("sweep_signup_leads")).toBe(true);
  });

  it("each one is scheduled by cron or listed as manual", () => {
    const unrun = pruners.filter((n) => !scheduled(n) && !(n in MANUAL));
    expect(unrun).toEqual([]);
  });

  it("MANUAL lists only defined, unscheduled pruners", () => {
    const stale = Object.keys(MANUAL).filter((n) => !pruners.includes(n) || scheduled(n));
    expect(stale).toEqual([]);
  });
});

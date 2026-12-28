/**
 * CLASS CHECK (Q1647) — the Helpr's day-before confirm has ONE window and ONE
 * deadline, in every layer.
 *
 * THE BUG. The owner's rule (docs/JOB-LIFECYCLE.md, approved 2026-10-08): the
 * "Confirm you'll be at the job" button turns on at midnight the day before
 * (greyed with "turns on ..." until then), and the answer is owed until 2 hours
 * before the START, when sweep_confirm_reminders_and_repost (SQL) reposts the
 * job. JobConfirmation printed that and the SQL enforced it, but
 * supabase/functions/_shared/confirmDeadline.ts still said 12 hours after the
 * window opened (noon the day before), and auto-expire-jobs reopened on that.
 * Two more client readers (confirmationOpensClock, JobTracking) each hand-rolled
 * their own copy of the window or deadline.
 *
 * THE RULE THIS HOLDS, built from the inventory of every reader:
 *   1. The SQL sweep's repost interval (newest effective definition, any
 *      dollar tag) equals CONFIRM_DEADLINE_HOURS_BEFORE_START, and the copy in
 *      it and in nudge_confirm says the same number.
 *   2. confirmDeadlineMs is exactly the SQL's instant: the start in
 *      America/Chicago minus that many hours.
 *   3. confirmDeadline.ts exports one deadline constant, not two.
 *   4. Every TS reader (client + edge) gets the deadline and the window from
 *      the shared helpers: it calls them, never subtracts hours from a start by
 *      hand, never gates on "within 24 hours", and never types the number of
 *      hours into its copy.
 *
 * @mutate supabase/functions/_shared/confirmDeadline.ts | export const CONFIRM_DEADLINE_HOURS_BEFORE_START = 2; | export const CONFIRM_DEADLINE_HOURS_BEFORE_START = 12;
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | GREATEST(q.starts_at - interval '2 hours', q.settled_at + interval '1 hour') | GREATEST(q.starts_at - interval '3 hours', q.settled_at + interval '1 hour')
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | q.settled_at + interval '1 hour')) AS due | q.settled_at + interval '0 hours')) AS due
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql |       IF v_rule.reposts AND now() >= v_rule.due THEN |       IF r.starts_at <= now() + interval '2 hours' THEN
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | GREATEST(j.accepted_at, j.helper_confirmed_at, p_hired_at, | GREATEST(j.accepted_at, p_hired_at,
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | WHERE c.job_id = j.id AND c.status = 'accepted')) AS settled_at, | WHERE false)) AS settled_at,
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | INTO v_reposts, v_when FROM public.job_confirm_rule(p_job_id) rule;$q$, ''), | INTO v_reposts, v_when FROM public.job_confirm_rule_old(p_job_id) rule;$q$, ''),
 * @mutate supabase/functions/_shared/confirmDeadline.ts | Math.max(ruleMs, hiredMs + CONFIRM_GRACE_AFTER_HIRE_MINUTES * 60_000, known(hire?.confirm_due_at)) | Math.max(ruleMs, hiredMs + CONFIRM_GRACE_AFTER_HIRE_MINUTES * 60_000)
 * @mutate supabase/functions/_shared/confirmDeadline.ts | Math.max(known(hire?.accepted_at), known(hire?.helper_confirmed_at)) | known(hire?.accepted_at)
 * @mutate src/hooks/useActivityData.ts | ...(due ? { confirm_due_at: due } : {}) | ...{}
 * @mutate src/components/JobConfirmation.tsx |   const deadlineMs = confirmDeadlineMs(dateNeeded, startTime, hire); |   const deadlineMs = jobDate.getTime() - 2 * 3_600_000;
 * @mutate src/components/job-card/confirmationOpensClock.ts | confirmByWhen(confirmDeadlineMs(dateNeeded, startTime), now.getTime()) | confirmByWhen(opensMs + 12 * 3_600_000, now.getTime())
 * @mutate supabase/functions/auto-expire-jobs/index.ts | ${CONFIRM_DEADLINE_HOURS_BEFORE_START} hours before it started | 2 hours before it started
 */
import { describe, it, expect } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join, relative, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { jobLocalStartMs } from "../../supabase/functions/_shared/cancellationFee";
import {
  CONFIRM_DEADLINE_HOURS_BEFORE_START,
  CONFIRM_GRACE_AFTER_HIRE_MINUTES,
  confirmDeadlineMs,
} from "../../supabase/functions/_shared/confirmDeadline";

const ROOT = resolve(__dirname, "..", "..");
const SHARED = "supabase/functions/_shared/confirmDeadline.ts";
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(relative(ROOT, p));
  }
  return out;
}

/** Comments blanked; string and template literals kept (they hold the copy). */
const code = (rel: string) => blankComments(read(rel));

const DEADLINE_COPY = /(\$\{[^}]*\}|\d+)\s*(?:hours?|hrs?)\s+before\s+(?:it\s+)?(?:the\s+)?start(?:s|ed)?\b/gi;
/**
 * "N hours before the start" in a CANCEL line is the late-cancel strike window (24 h, is_late_cancellation) or how
 * late a cancel came ("less than 3 hours before the start"), not this confirm deadline: those lines are not readers.
 * Their clause starts at the word "cancel" in the same string, within the 80 characters before the match, or the
 * same sentence goes straight on to say it "counts as a late cancel" (the Community rules' crew removal line).
 */
const CANCEL_CLAUSE = /cancel[^"`'\n]{0,80}$/i;
const LATE_CANCEL_NEXT = /^,? counts as a late cancel\b/i;
const confirmCopy = (c: string) => [...c.matchAll(DEADLINE_COPY)].filter((m) => {
  const at = m.index ?? 0;
  return !CANCEL_CLAUSE.test(c.slice(Math.max(0, at - 80), at)) && !LATE_CANCEL_NEXT.test(c.slice(at + m[0].length));
});
const CALLS_SHARED = /\b(confirmDeadlineMs|confirmOpensMs)\s*\(/;
// "Confirm window passed" in jobStatusLine is the OFFER's answer clock
// (response_deadline, owned by expire_unanswered_offers), not this one.
const MENTIONS_CONFIRM = /\bConfirm by\b|\bconfirmation opens\b/i;

/** Every non-test TS file, client or edge, that reads the day-before confirm. */
// noticeEs.ts is the push/email TRANSLATION table: its English side is the server's own notice words, matched
// verbatim (including "2 hours before it starts"), so it reads no window and decides no deadline.
const NOT_READERS = new Set(["supabase/functions/_shared/noticeEs.ts"]);
const readers = [...walk(join(ROOT, "src")), ...walk(join(ROOT, "supabase", "functions"))]
  .filter((rel) => rel !== SHARED && !NOT_READERS.has(rel))
  .filter((rel) => {
    const c = code(rel);
    return CALLS_SHARED.test(c) || MENTIONS_CONFIRM.test(c) || confirmCopy(c).length > 0;
  })
  .sort();

/** The SQL layer: the newest effective definitions the migrations leave in the database. */
const defs = effectiveDefs(join(ROOT, "supabase", "migrations"));
function sqlBody(fn: string): string {
  const d = defs.get(fn);
  if (!d) throw new Error(`no migration defines public.${fn}`);
  return blankSqlComments(d.stmt);
}

describe("the day-before confirm: one window, one deadline (Q1647)", () => {
  it("the inventory is real: client and edge readers both found", () => {
    expect(readers.length).toBeGreaterThan(4);
    expect(readers).toContain("src/components/JobConfirmation.tsx");
    expect(readers).toContain("src/components/job-card/confirmationOpensClock.ts");
    expect(readers).toContain("src/components/JobTrackingView.tsx"); // the open tracker's view (Q806: its JSX left JobTracking.tsx)
    expect(readers).toContain("supabase/functions/auto-expire-jobs/index.ts");
  });

  // FTU-1728: the deadline is LEAST(start, GREATEST(start - N hours, settled + G hour)): N is
  // CONFIRM_DEADLINE_HOURS_BEFORE_START, G the hire grace, settled the last of the offer, the yes and an accepted move.
  const DUE = /LEAST\(\s*q\.starts_at\s*,\s*GREATEST\(\s*q\.starts_at\s*-\s*interval\s*'(\d+)\s*hours?'\s*,\s*q\.settled_at\s*\+\s*interval\s*'(\d+)\s*hours?'\s*\)\s*\)\s*AS due/gi;
  it("SQL: job_confirm_rule_at works it out once, from the last of the offer, the yes and a move", () => {
    const body = sqlBody("job_confirm_rule_at");
    const due = [...body.matchAll(DUE)];
    expect(due, "exactly one deadline in job_confirm_rule_at").toHaveLength(1);
    expect(Number(due[0][1])).toBe(CONFIRM_DEADLINE_HOURS_BEFORE_START);
    expect(Number(due[0][2]) * 60).toBe(CONFIRM_GRACE_AFTER_HIRE_MINUTES);
    expect(body.replace(/\s+/g, " ")).toContain("GREATEST(j.accepted_at, j.helper_confirmed_at, p_hired_at, (SELECT max(c.decided_at) FROM public.job_schedule_change_requests c WHERE c.job_id = j.id AND c.status = 'accepted')) AS settled_at");
    // BDQ-06: a deadline that ended while the app was down is an hour after it came back.
    expect(body).toMatch(/LEFT JOIN public\.recent_outage\(\) o ON true/);
  });

  it("SQL: the repost sweep and every notice that names the deadline ask it, and none counts hours itself", () => {
    const sweep = sqlBody("sweep_confirm_reminders_and_repost");
    expect(sweep).toMatch(/SELECT \* INTO v_rule FROM public\.job_confirm_rule\(r\.id\);/);
    expect(sweep).toMatch(/IF\s+v_rule\.reposts\s+AND\s+now\(\)\s*>=\s*v_rule\.due\s+THEN/i);
    expect(sweep).toMatch(/v_by\s*:=\s*to_char\(\s*v_rule\.due\b/i);
    expect(sqlBody("job_confirm_rule")).toContain("public.job_confirm_rule_at(p_job_id, NULL)");
    for (const fn of ["confirm_job_still_on", "nudge_confirm", "sweep_dayof_confirm_reminders", "sweep_helpr_start_reminders", "my_confirm_deadlines"]) {
      expect(sqlBody(fn), fn).toContain("public.job_confirm_rule(");
    }
    expect(sqlBody("notify_on_payment_escrowed")).toContain("public.job_confirm_rule_at(NEW.id, now())");
    for (const fn of ["sweep_confirm_reminders_and_repost", "confirm_job_still_on", "notify_on_payment_escrowed"]) {
      expect(sqlBody(fn), fn).not.toMatch(/interval '(?:2 hours|150 minutes|2 hours 30 minutes)'/);
    }
  });

  it("the cards carry the server's answer: a time moved close to the start, or an outage, is never called a repost", () => {
    const startMs = jobLocalStartMs("2026-01-15", "10:00");
    const iso = (ms: number) => new Date(ms).toISOString();
    const old = iso(startMs - 9 * 86_400_000);
    // The start itself: nothing is reposted. An hour after an outage: later than the ordinary 2 hours.
    expect(confirmDeadlineMs("2026-01-15", "10:00", { accepted_at: old, confirm_due_at: iso(startMs) })).toBe(startMs);
    expect(confirmDeadlineMs("2026-01-15", "10:00", { accepted_at: old, confirm_due_at: iso(startMs - 30 * 60_000) })).toBe(startMs - 30 * 60_000);
    // Read before the time moved: a later answer is capped at the new start, an earlier one is ignored.
    expect(confirmDeadlineMs("2026-01-15", "10:00", { accepted_at: old, confirm_due_at: iso(startMs + 5 * 3_600_000) })).toBe(startMs);
    expect(confirmDeadlineMs("2026-01-15", "10:00", { accepted_at: old, confirm_due_at: iso(startMs - 9 * 3_600_000) })).toBe(startMs - 2 * 3_600_000);
    // The lists and the job page both put it on the job.
    expect(code("src/hooks/useActivityData.ts")).toMatch(/\.\.\.\(due \? \{ confirm_due_at: due \} : \{\}\)/);
    expect(code("src/pages/jobs/jobPage/useJobPage.ts")).toContain("await withConfirmDue(toRow(own))");
  });

  it("SQL: every deadline the SQL copy states is the same number", () => {
    const said: Array<[string, number]> = [];
    // JWO-03 (20261228101502): the notices no longer work it out; they ask job_confirm_rule, so ITS number is the copy's.
    expect(sqlBody("nudge_confirm")).toContain("public.job_confirm_rule(v_job.id)");
    for (const m of sqlBody("job_confirm_rule_at").matchAll(DUE)) said.push(["job_confirm_rule_at", Number(m[1])]);
    for (const fn of ["sweep_confirm_reminders_and_repost", "nudge_confirm"]) {
      for (const m of sqlBody(fn).matchAll(/(\d+)\s*hours?\s+before\s+(?:it\s+)?(?:the\s+)?start/gi)) said.push([fn, Number(m[1])]);
      // JOB-612 (12-03): the copy names the deadline as a clock time ("by Thu 7:00 AM"), computed as the start minus
      // this interval, so the interval IS the number the copy states.
      for (const m of sqlBody(fn).matchAll(/v_by\s*:=\s*to_char\([\s\S]{0,160}?-\s*interval\s*'(\d+)\s*hours?'/gi)) said.push([fn, Number(m[1])]);
    }
    expect(said.length).toBeGreaterThan(0);
    for (const [fn, n] of said) expect(n, `${fn} says ${n} hours`).toBe(CONFIRM_DEADLINE_HOURS_BEFORE_START);
  });

  it("confirmDeadlineMs is the SQL's instant: (date + start) AT TIME ZONE Chicago minus the interval", () => {
    const n = Number([...sqlBody("job_confirm_rule_at").matchAll(DUE)][0][1]);
    for (const [date, start] of [["2026-01-15", "10:00"], ["2026-07-04", "18:30:00"], ["2026-03-08", "03:30"], ["2026-11-01", "01:30"], ["2026-01-15", null]] as const) {
      expect(confirmDeadlineMs(date, start), `${date} ${start}`).toBe(jobLocalStartMs(date, start) - n * 3_600_000);
    }
    // FTU-1728: with the hire time, the later of the rule and the hire + grace, never past the start.
    const startMs = jobLocalStartMs("2026-01-15", "10:00");
    const iso = (ms: number) => ({ accepted_at: new Date(ms).toISOString() });
    // An offer sent 200 minutes before the start and accepted 145 minutes before it: the yes is the hire.
    expect(confirmDeadlineMs("2026-01-15", "10:00", { ...iso(startMs - 200 * 60_000), helper_confirmed_at: iso(startMs - 145 * 60_000).accepted_at })).toBe(startMs);
    expect(confirmDeadlineMs("2026-01-15", "10:00", iso(startMs - 3 * 86_400_000))).toBe(startMs - n * 3_600_000);
    // Hired 2h50m out: FTU-1728's hour (start - 1h50m). Hired inside 2.5 h (JOB-236, owner Q1 A): never reposted, so
    // the deadline is the start (confirmLateHireNoRepostWords.test.ts pins the 2.5 h to the SQL).
    expect(confirmDeadlineMs("2026-01-15", "10:00", iso(startMs - 170 * 60_000))).toBe(startMs - 110 * 60_000);
    expect(confirmDeadlineMs("2026-01-15", "10:00", iso(startMs - 129 * 60_000))).toBe(startMs);
    expect(confirmDeadlineMs("2026-01-15", "10:00", iso(startMs - 90 * 60_000))).toBe(startMs);
    expect(confirmDeadlineMs("2026-01-15", "10:00", iso(startMs - 20 * 60_000))).toBe(startMs);
    expect(confirmDeadlineMs("2026-01-15", "10:00", null)).toBe(startMs - n * 3_600_000);
  });

  it("the shared module exports one deadline constant", () => {
    const src = blankComments(read(SHARED));
    const consts = [...src.matchAll(/export\s+const\s+(\w+)/g)].map((m) => m[1]).sort();
    expect(consts).toEqual(["CONFIRM_DEADLINE_HOURS_BEFORE_START", "CONFIRM_GRACE_AFTER_HIRE_MINUTES", "CONFIRM_NO_REPOST_INSIDE_MINUTES", "CONFIRM_OPENS_HOURS_BEFORE"]);
  });

  it("every TS reader takes the window and deadline from the shared helpers", () => {
    const bad: string[] = [];
    for (const rel of readers) {
      const c = code(rel);
      // A dictionary (src/lib/i18n, F260q) holds words only; its callers compute the window. Its copy is still checked below.
      if (!CALLS_SHARED.test(c) && !rel.startsWith("src/lib/i18n/")) bad.push(`${rel}: reads the confirm window without confirmOpensMs/confirmDeadlineMs`);
      // A deadline typed into copy instead of interpolated from the constant.
      for (const m of confirmCopy(c)) {
        if (/^\d+$/.test(m[1])) bad.push(`${rel}: types "${m[0]}" (interpolate CONFIRM_DEADLINE_HOURS_BEFORE_START)`);
      }
      // A window gated on "within 24 hours" instead of confirmOpensMs.
      if (/hoursUntil\w*\s*(<=|>)\s*24\b/.test(c)) bad.push(`${rel}: gates the confirm window on hoursUntil… vs 24`);
      if (/<=\s*24\s*\*\s*3_?600_?000/.test(c)) bad.push(`${rel}: gates the confirm window on <= 24 * 3_600_000`);
    }
    // The two that print "Confirm by …" never subtract hours from a start by hand.
    for (const rel of ["src/components/JobConfirmation.tsx", "src/components/job-card/confirmationOpensClock.ts"]) {
      const c = code(rel);
      if (!/\bconfirmDeadlineMs\s*\(/.test(c)) bad.push(`${rel}: prints a deadline without confirmDeadlineMs`);
      if (/-\s*\d+\s*\*\s*3_?600_?000/.test(c)) bad.push(`${rel}: subtracts hours from a start by hand`);
    }
    const edge = code("supabase/functions/auto-expire-jobs/index.ts");
    if (!/from\s+"\.\.\/_shared\/confirmDeadline\.ts"/.test(edge) || !/\bconfirmDeadlineMs\s*\(/.test(edge)) {
      bad.push("supabase/functions/auto-expire-jobs/index.ts: reopens without the shared confirmDeadlineMs");
    }
    expect(bad).toEqual([]);
  });
});

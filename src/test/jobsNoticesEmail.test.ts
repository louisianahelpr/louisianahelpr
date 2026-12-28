/**
 * Jobs audit 11-08 #2 (High) and #6 (Medium), migration 20261108201000.
 *
 * Behaviour (real Postgres): src/test/pglite/jobsNoticesEmail.pglite.mjs (2026-11-08: 34 PASS; 28 FAIL with
 * NEW_MIGRATION=skip; 7 plants each red).
 *
 * This guard holds the CLASS on the effective definitions:
 *   - every title the email matcher lists is written by a live sender (SQL or edge), so the list cannot rot into
 *     titles nobody sends;
 *   - every party notice the Jobs senders below write is on the list (the schedule-change, dispute, cancel, hire and
 *     payout senders), so a new notice from them cannot be push-only again;
 *   - the admins' "Job disputed" is never on it (test disputes must never mail the owner);
 *   - the three restated senders never skip the in-app row on a switch (#6).
 *
 * @mutate supabase/migrations/20261221212002_ftu0442_review_reminder_titles.sql |       'Date or time request withdrawn', 'New date or time not applied', 'Your new time wasn''t answered') THEN 'job_updates' |       'Date or time request withdrawn', 'New date or time not applied') THEN 'job_updates'
 * @mutate supabase/migrations/20261221212002_ftu0442_review_reminder_titles.sql |     WHEN p_type = 'work_status' AND p_title IN ('Start time passed', 'Job day ended', 'Please review the work') THEN 'work_status' |     WHEN p_type = 'work_status' AND p_title IN ('Start time passed', 'Job day ended', 'Please review the work', 'Job disputed') THEN 'work_status'
 * @mutate supabase/migrations/20261221212002_ftu0442_review_reminder_titles.sql |     WHEN p_type = 'financial_alerts' AND p_title IN ('You''re booked', 'Payout released', 'You received a tip!') THEN p_type |     WHEN p_type = 'financial_alerts' AND p_title IN ('You''re booked', 'Payout released', 'You received a tip!', 'Nobody sends this') THEN p_type
 * @mutate supabase/migrations/20261221212002_ftu0442_review_reminder_titles.sql |     WHEN p_type = 'review' AND (p_title IN ('You have a new review') OR p_title LIKE 'New review from %') THEN 'review' |     WHEN p_type = 'review' AND p_title IN ('Nobody gets this') THEN 'review'
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { newestTriggerText } from "./helpers/migrationTriggers";

const defs = effectiveDefs("supabase/migrations");
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");
const sqlLits = (s: string) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));

const matcher = body("jobs_notice_email_type");
/** The exact titles the matcher lists (IN lists only; the LIKE patterns are checked separately). */
const listed = [...matcher.matchAll(/p_title IN \(([^)]*)\)/g)].flatMap((m) => sqlLits(m[1]));

function edgeSources(): string {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.ts$/.test(e.name) && !/test/.test(e.name)) out.push(blankComments(readFileSync(p, "utf8")));
    }
  };
  walk("supabase/functions");
  return out.join("\n");
}
const EDGE = edgeSources();
/** Every live SQL function but the matcher itself (its own list would vouch for its titles). */
const ALL_SQL = [...defs.entries()].filter(([n]) => n !== "jobs_notice_email_type").map(([, d]) => blankSqlComments(d.stmt)).join("\n");

describe("Jobs notices email (Jobs audit 11-08 #2)", () => {
  it("the matcher lists a real set", () => {
    expect(listed.length).toBeGreaterThan(20);
    // Newest definition: 20261203220649 (JOB-169/JOB-237) adds the direct offer, the day-of confirm set and the start
    // reminders to the 20261203183925 (JOB-371) set, which added
    // review-nag-cron's two reminders to the 20261110205345 (F508) set. 20261207154035 (FTU-0567) restates it with
    // 'You''re booked' in place of 'Job funded'. 20261209214119 (Q4-61 JOB-610) restates that with the 'Running late'
    // notice on the Job updates switch. 20261209235000 (job visits, owner 12-09) restates that with the visit notices'
    // titles on the Job updates switch.
    // 20261217110200 (JOB-180) restates that with the offer endings (accepted, withdrawn, lost) and the booking clash;
    // 20261217110430 (JOB-377) restates that with the review notices themselves;
    // 20261221202007 (JOB-171) restates that with the hire offer;
    // 20261221212002 (FTU-0442) restates that with the review reminders that name the person and the job.
    expect(defs.get("jobs_notice_email_type")?.file).toMatch(/^20261221212002_/);
    expect(matcher).toContain(`p_title LIKE 'How did % do on "%"?'`);
  });
  it("every listed title is written by a live sender (SQL or edge)", () => {
    const missing = listed.filter((t) => !ALL_SQL.includes(`'${t.replace(/'/g, "''")}'`) && !EDGE.includes(`"${t}"`));
    expect(missing).toEqual([]);
  });
  it("the check-in patterns are the endings continue_day_check_in writes", () => {
    const ci = body("continue_day_check_in");
    for (const end of [" is on the way back", " is back at the job", " started working again"]) {
      expect(ci).toContain(`v_name || '${end}'`);
      expect(matcher).toContain(`p_title LIKE '%${end}'`);
    }
  });
  // JWO-33 (audit 12-27): a crew's steps were never emailed. The class: every notice a crew function writes, by its title.
  // @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql | IN ('A Helpr left your crew', 'Your crew is starting', | IN ('Nobody left your crew', 'Your crew is starting',
  // @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql | p_title LIKE '% asked for a fix' THEN 'job_updates' | p_title LIKE '% asked for nothing' THEN 'job_updates'
  it("every notice the crew functions and a fix request write is emailed", () => {
    const like = [...matcher.matchAll(/p_title LIKE '((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
    const emailed = (t: string) => listed.includes(t) || matcher.includes(`p_title = '${t.replace(/'/g, "''")}'`)
      || like.some((p) => new RegExp(`^${p.split("%").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(t));
    const written: string[] = [];
    for (const fn of ["rpc_group_member_mark_done", "rpc_group_member_confirm", "rpc_group_member_mark_arrival", "rpc_poster_approve_member",
      "approve_early_crew_members", "start_underfilled_crews", "helper_cancel_booking", "rpc_request_fix", "sweep_come_back_reminders"]) {
      const b = body(fn);
      expect(b, fn).not.toBe("");
      for (const t of sqlLits(b)) {
        if (!t.endsWith("\"") && /^(Your crew (finished|is starting|job is going ahead)|A Helpr left your crew|Your work was (confirmed|approved)|Back on your job|Your Helpr is back)/.test(t)) written.push(t);
        if (/^('s part was approved| finished their part| confirmed their spot| has arrived| at the door\?| asked for a fix)$/.test(t)) written.push(`${t === " at the door?" ? "Is " : ""}Eli R.${t}`);
      }
    }
    expect(new Set(written).size).toBeGreaterThan(12);
    expect([...new Set(written)].filter((t) => !emailed(t))).toEqual([]);
  });
  it("every party notice the Jobs senders write is on the list", () => {
    const SENDERS = ["request_job_schedule_change", "respond_job_schedule_change", "withdraw_job_schedule_change",
      "notify_schedule_change_expired", "expire_unanswered_schedule_changes", "poster_cancel_job"];
    const titles = new Set<string>();
    for (const s of SENDERS) {
      const b = body(s);
      expect(b, s).not.toBe("");
      for (const m of b.matchAll(/INSERT INTO public\.notifications[\s\S]*?;/g)) {
        for (const t of sqlLits(m[0])) if (/^[A-Z][A-Za-z' :!]{6,60}$/.test(t) && !/^(The |Your job$|A job$|FM)/.test(t)) titles.add(t);
      }
    }
    expect(titles.size).toBeGreaterThan(8);
    expect([...titles].filter((t) => !listed.includes(t))).toEqual([]);
    for (const t of ["You're booked", "Payout released", "A dispute was opened", "Revision deadline passed: dispute opened"]) expect(listed).toContain(t);
  });
  it("JOB-377: the review notices notify_user_on_review writes are emailed under the Reviews switch", () => {
    const review = body("notify_user_on_review");
    expect(review).toContain("'You have a new review'");
    expect(review).toContain("'New review from ' ||");
    expect(listed).toContain("You have a new review");
    expect(matcher).toMatch(/p_type = 'review' AND \(p_title IN \('You have a new review'\) OR p_title LIKE 'New review from %'\) THEN 'review'/);
  });
  it("never the admins' dispute notice", () => {
    expect(listed).not.toContain("Job disputed");
    // The trigger's newest restatement, wherever it sits.
    expect(newestTriggerText("supabase/migrations", "trg_email_jobs_notice")).toMatch(/NOT LIKE '\/admin%'/);
  });
});

describe("a switch never deletes the in-app row (Jobs audit 11-08 #6)", () => {
  for (const fn of ["notify_on_payment_escrowed", "notify_helper_on_tip", "notify_user_on_review"]) {
    it(`${fn} writes the row whatever the switch`, () => {
      const b = body(fn);
      expect(b).toContain("INSERT INTO public.notifications");
      expect(b).not.toMatch(/IF COALESCE\(v_pref, true\) THEN/);
      expect(b).not.toMatch(/INTO v_pref/);
    });
  }
  it("JOB-180: the offer endings and the booking clash are emailed under Job updates", () => {
    // Behaviour: src/test/pglite/job180OfferEndingsEmail.pglite.mjs (ALL PASS; NEW_MIGRATION=skip: 4 FAILED).
    expect(matcher).toContain("WHEN p_type = 'job_updates' AND p_title LIKE '% accepted your offer' THEN 'job_updates'");
    expect(matcher).toContain("WHEN p_type = 'job_updates' AND p_title IN ('Offer withdrawn', 'Two jobs booked at the same time') THEN 'job_updates'");
    expect(matcher).toContain("WHEN p_type = 'expired' AND p_title IN ('You lost a job offer') THEN 'job_updates'");
    // The poster's accept notice is "<name> accepted your offer", written by complete_job_accept as job_updates.
    expect(body("complete_job_accept")).toMatch(/' accepted your offer'/);
  });
});

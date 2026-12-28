/**
 * JWO-02, 03, 05, 07, 22, 25 (audit 2026-12-27, migration 20261228101502): the notices around a job's day follow one rule
 * (docs/JOB-STAGES.md). Behaviour on real Postgres, every migration replayed:
 * src/test/pglite/jobDayNoticesOneRule.pglite.mjs (2026-12-28: 52 pass; 33 of 48 red with OLD=1).
 *
 * This guard holds the CLASS on the definitions the migrations leave live: no member notice works out the confirm
 * deadline for itself, no repost is promised without the shared answer, and nobody is told to head out before they said
 * yes to the job.
 *
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | AND d.is_group_job IS NOT TRUE AND d.parent_job_id IS NULL\n    FROM ( | \n    FROM (
 * @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql |          AND g.helper_confirmed_at IS NOT NULL\n         AND g.helper_completed_at IS NULL |          AND g.helper_completed_at IS NULL
 * @mutate supabase/migrations/20261111214523_crew_no_show_opens_30_minutes_after_start.sql | IF v_slot.helper_arrived_at IS NOT NULL OR v_slot.poster_confirmed_arrival_at IS NOT NULL THEN | IF v_slot.helper_arrival_verified_at IS NOT NULL OR v_slot.poster_confirmed_arrival_at IS NOT NULL THEN
 * @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql |   v_sent := v_sent + public.sweep_come_back_reminders(v_now);\n |
 */
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("the confirm deadline is worked out once", () => {
  /** The one place it is worked out (20261228154117). The repost sweep and every notice ask it. */
  const OWNERS = new Set(["job_confirm_rule_at"]);

  it("every notice that says a job is reposted asks the shared rule", () => {
    const promising = [...defs.keys()].filter((fn) => /the job is reposted to other Helprs|we''ll repost your job/.test(body(fn)));
    expect(promising.length).toBeGreaterThan(3);
    expect(promising.filter((fn) => !OWNERS.has(fn) && !body(fn).includes("public.job_confirm_rule("))).toEqual([]);
  });

  it("no notice prints 'start minus 2 hours' as a clock time of its own", () => {
    const own = [...defs.keys()].filter((fn) => !OWNERS.has(fn)
      && /to_char\([^;]{0,120}start_time[^;]{0,60}- interval '2 hours'/.test(body(fn)) && /[Cc]onfirm/.test(body(fn)));
    expect(own).toEqual([]);
  });

  it("a crew and a visit are never reposted", () => {
    expect(body("job_confirm_rule_at")).toMatch(/AND d\.is_group_job IS NOT TRUE AND d\.parent_job_id IS NULL/);
  });
});

describe("a start reminder goes to someone who said yes", () => {
  it.each(["sweep_helpr_start_reminders", "sweep_job_start_reminders", "sweep_dayof_confirm_reminders"])("%s", (fn) => {
    const b = body(fn);
    expect(b).toMatch(/helper_confirmed_at IS NOT NULL/);
    // The crew half names the member's own yes.
    expect(b).toMatch(/AND g\.helper_confirmed_at IS NOT NULL|AND v_start - g\.helper_confirmed_at >/);
  });
  it("a crew's reminders go on after the first member sets out", () => {
    for (const fn of ["sweep_helpr_start_reminders", "sweep_job_start_reminders"]) {
      expect(body(fn)).toContain("j.status IN ('open', 'accepted', 'in_progress')");
    }
  });
});

describe("a crew member who checked in is never struck as a no-show", () => {
  // The report deletes their row, photos and all, and they have no way to answer it. Until JWO-05's follow-up gives
  // them one, any check-in refuses the report, proved or not (review of 8858d68e05).
  it("any check-in refuses the report", () => {
    expect(body("rpc_poster_report_member_no_show")).toContain("IF v_slot.helper_arrived_at IS NOT NULL OR v_slot.poster_confirmed_arrival_at IS NOT NULL THEN");
  });
});

describe("an agreed come-back is reminded", () => {
  it("on the extra day's own timer", () => {
    expect(body("sweep_job_continue_day_reminders")).toContain("public.sweep_come_back_reminders(v_now)");
  });
});

describe("the new words read in Spanish", () => {
  it.each([
    ['"Mow" starts Fri, Nov 6 at 9:00 AM and Ana hasn\'t confirmed yet. They\'re still booked. Message Ana from the job to make sure they\'re coming.', /^"Mow" empieza el vie 6 nov a las 9:00 AM y Ana todavía no ha confirmado\. Sigue contratado\./],
    ['Ana P. didn\'t show up for Tue Dec 29 on "Mow". That visit closes when the day is over, and you get a full refund for it. Your other visits stay as they are.', /^Ana P\. no se presentó el mar 29 dic para "Mow"\./],
    ['Ana P. checked in for "Mow", 1459 ft from the map pin. If they\'re there, tap Confirm they\'ve arrived so they can start.', /a 1459 pies del punto en el mapa/],
    ["Clean gutters: Is Ana P. at the door?", /^Clean gutters: ¿Está Ana P\. en la puerta\?$/],
    ['"Mow" is now on Thu Dec 31 at 10:00 AM. Next: come back then, finish, and tap Mark it done.', /Siguiente: regrese ese día/],
  ])("%s", (english, spanish) => {
    expect(noticeInSpanish(english)).toMatch(spanish);
  });
});

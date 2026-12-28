/**
 * Jobs deep audit 12-03, lane job-14: the server notice words (migration 20261217110650). Reads the EFFECTIVE
 * definitions (newest CREATE). Behaviour on real Postgres: src/test/pglite/job14NoticeWords.pglite.mjs (ALL PASS;
 * 6 FAIL with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql | Next: accept or decline by %s.%s | %s
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql |                       THEN 'you''re already booked for another job at the new time' |                       THEN 'the Helpr is already booked at the new time'
 * @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql | v_reposts := COALESCE((SELECT r.reposts FROM public.job_confirm_rule(v_job.id) r), false); | v_reposts := true;
 * @mutate supabase/migrations/20261221203040_jobs_deadline_reminders.sql |       THEN 'confirm_day' |       THEN 'job_update'
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql |       v_message := v_who \|\| ' confirmed "' \|\| v_job_title \|\| '". Next: tap Confirm you''ll be there' |       v_message := v_who \|\| ' confirmed "' \|\| v_job_title \|\| '". Next: confirm your side'
 *
 * JOB-628 behaviour: src/test/pglite/job14ConfirmNotice.pglite.mjs (ALL PASS; 6 FAIL with NEW_MIGRATION=skip).
 */
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { SMS_KIND_PHRASES } from "../../supabase/functions/_shared/smsPolicy";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)!.stmt).replace(/\s+/g, " ");

describe("JOB-618: the request notice names the current time and the answer-by time", () => {
  it("from <old> to <new>, then Next: accept or decline by the current start", () => {
    const b = body("request_job_schedule_change");
    expect(b).toContain(`'%s asked to move "%s" from %s%s to %s%s. Nothing changes unless you accept. Next: accept or decline by %s.%s'`);
    expect(b).toContain("to_char(v_starts_at AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM')");
  });
});

describe("JOB-625: the clash notice never calls the Helpr who asked 'the Helpr'", () => {
  it("you for the Helpr, your Helpr for the poster", () => {
    const b = body("respond_job_schedule_change");
    expect(b).not.toContain("the Helpr is already booked at the new time");
    expect(b).toContain("CASE WHEN v_req.requested_by = v_job.helper_id THEN 'you''re already booked for another job at the new time'");
    expect(noticeInSpanish(`"Mow" stays on Thu Dec 17 at 9:00 AM: you're already booked for another job at the new time.`))
      .toMatch(/^"Mow" sigue el .+: usted ya tiene otro trabajo a la nueva hora\.$/);
    expect(noticeInSpanish(`"Mow" stays on Thu Dec 17: your Helpr is already booked at the new time.`))
      .toMatch(/^"Mow" sigue el .+: su Helpr ya tiene otro trabajo a la nueva hora\.$/);
  });
});

describe("JOB-627: the start-time notice in the card's words", () => {
  it("no 'checked in'; the no-show clock time", () => {
    const b = body("notify_poster_on_status_change");
    expect(b).not.toMatch(/hasn''t checked in/);
    expect(b).toContain("to_char(NEW.date_needed + NEW.start_time + interval '30 minutes', 'FMHH12:MI AM')");
  });
  it("reads in Spanish", () => {
    expect(noticeInSpanish(`Ana P. hasn't tapped I'm on my way for "Mow" yet. Message them from the job. If they don't come, you can report a no-show from 9:30 AM.`))
      .toBe(`Ana P. todavía no ha tocado Voy en camino para "Mow". Escríbale desde el trabajo. Si no llega, puede reportar que no llegó a partir de las 9:30 AM.`);
  });
});

describe("JOB-632: confirm asks text their own words", () => {
  // Jobs train: JOB-250's day-of ask ('Still on for today?') texts as confirm_day too.
  it("sms_kind_for maps the confirm asks to confirm_day, ahead of the catch-all", () => {
    const b = body("sms_kind_for").replace(/\s+/g, " ");
    const at = b.indexOf("p_title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm') THEN 'confirm_day'");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(b.indexOf("AND p_job_id IS NOT NULL THEN 'job_update'"));
    expect(SMS_KIND_PHRASES.confirm_day).toBe("Confirm your job is still on.");
  });
});

describe("JOB-633: the nudge promises a repost only where the sweep makes one", () => {
  it("series visits and crew jobs get no repost line", () => {
    const b = body("nudge_confirm");
    // JWO-03 (20261228101502): the shared rule, which also knows a Helpr hired close to the start is never reposted.
    expect(b).toContain("v_reposts := COALESCE((SELECT r.reposts FROM public.job_confirm_rule(v_job.id) r), false);");
    expect(body("job_confirm_rule_at")).toContain("d.is_group_job IS NOT TRUE AND d.parent_job_id IS NULL");
    expect(b).toContain("WHEN v_target = v_job.helper_id AND v_by IS NOT NULL AND v_reposts");
    expect(noticeInSpanish(`Ana asked you to confirm you'll be at "Mow". Confirm by Thu 7:00 AM.`))
      .toBe(`Ana le pidió que confirme que va a ir a "Mow". Confirme antes del jue a las 7:00 AM.`);
  });
});

describe("JOB-628: the day-before confirm notice names the real deadline and the next step", () => {
  it("to the Helpr: the sweep's deadline and the repost only where the sweep makes one; to the poster: before it starts", () => {
    const b = body("confirm_job_still_on");
    expect(b).toContain(`' confirmed "' || v_job_title || '". Next: tap Confirm you''ll be there'`);
    // JWO-03 (20261228154117): the shared rule's time and its repost, and neither once there is no time to name.
    expect(b).toContain("SELECT rule.reposts, CASE WHEN rule.has_due AND rule.due > now() THEN public.job14_notice_when(rule.due) END INTO v_reposts, v_when FROM public.job_confirm_rule(p_job_id) rule;");
    expect(b).toContain("CASE WHEN v_when IS NOT NULL AND v_reposts THEN ', or the job is reposted to other Helprs'");
    expect(b).toContain(`' confirmed they''ll be at "' || v_job_title || '". Next: tap Confirm it''s still on'`);
    expect(b).not.toContain("Next: confirm your side");
    expect(body("confirm_job_still_on")).toContain("' Next: tap I''m on my way when you leave.'");
  });
  it("every new shape reads in Spanish", () => {
    expect(noticeInSpanish(`Ana confirmed "Mow". Next: tap Confirm you'll be there by Thu 7 AM, or the job is reposted to other Helprs.`))
      .toMatch(/^Ana confirmó "Mow"\. Siguiente: toque Confirme que irá antes de .+, o el trabajo se vuelve a publicar para otros Helprs\.$/);
    expect(noticeInSpanish(`Ana confirmed they'll be at "Mow". Next: tap Confirm it's still on before it starts Thu 9 AM.`))
      .toMatch(/^Ana confirmó que irá a "Mow"\. Siguiente: toque Confirmar que sigue en pie antes de que empiece .+\.$/);
    expect(noticeInSpanish(`You're both confirmed for "Mow" on Thu, Dec 17. Next: nothing to do until Ana is on the way.`))
      .toMatch(/^Los dos confirmaron "Mow" para el .+\. Siguiente: nada que hacer hasta que Ana vaya en camino\.$/);
    expect(noticeInSpanish(`You're both confirmed for "Mow" on Thu, Dec 17. Next: tap I'm on my way when you leave.`))
      .toMatch(/^Los dos confirmaron "Mow" para el .+\. Siguiente: toque Voy en camino cuando salga\.$/);
  });
});

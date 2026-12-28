/**
 * OWNER (10-31, job 7b1da54b "Mow and Weed Eat"): the poster confirmed at 10:31 AM; at 7:08 PM the Helpr's day-of
 * confirm sent her "Helpr confirmed the job! ... Tap to confirm your side too." by email and in-app. "I've already
 * done this why am I getting this email." When the OTHER side has already confirmed, job_confirmed says only
 * "You're both confirmed for <job> on <date>." with no ask. Both directions.
 *
 * @mutate supabase/functions/_shared/notification-templates.ts |       if (byPoster ? f.job.helper_dayof_confirmed_at : f.job.poster_confirmed_at) { |       if (false) {
 */
import { describe, it, expect } from "vitest";
import { NOTIFICATION_TEMPLATES, type TemplateFacts } from "../../supabase/functions/_shared/notification-templates";

const job = (o: Partial<TemplateFacts["job"]>): TemplateFacts["job"] => ({
  id: "7b1da54b-0000-4000-8000-000000000000",
  title: "Mow and Weed Eat",
  customer_id: "poster",
  helper_id: "helpr",
  response_deadline: null,
  dispute_status: null,
  // A fixed day: the copy below names it ("Sun, Nov 7"). jobLocalDateISO(1) made this a one-day test (red from 2026-11-01); a literal past five years out never flips.
  date_needed: "2032-11-07",
  ...o,
});
const build = (senderRole: "poster" | "helper", j: Partial<TemplateFacts["job"]>) =>
  NOTIFICATION_TEMPLATES.job_confirmed.build({ job: job(j), senderRole, now: new Date("2032-11-06T17:00:00Z") } as TemplateFacts);

const T1 = "2026-10-31T15:31:00Z";
const T2 = "2026-11-01T00:08:00Z";

describe("job_confirmed never asks a side that already confirmed", () => {
  it("Helpr confirms after the poster: the poster is told they're both confirmed, with no ask", () => {
    const n = build("helper", { poster_confirmed_at: T1, helper_dayof_confirmed_at: T2 })!;
    expect(n.message).toBe('You\'re both confirmed for "Mow and Weed Eat" on Sun, Nov 7. Next: nothing to do until your Helpr is on the way.');
    expect(n.title).toBe("You're both confirmed");
    expect(`${n.title} ${n.message}`).not.toMatch(/confirm your side|tap to confirm/i);
  });

  it("poster confirms after the Helpr: the Helpr is told the same", () => {
    const n = build("poster", { poster_confirmed_at: T2, helper_dayof_confirmed_at: T1 })!;
    expect(n.message).toMatch(/^You're both confirmed for "Mow and Weed Eat" on Sun, Nov 7\. Next: tap I'm on my way when you leave\.$/); // JOB-628
    expect(n.link).toBe("/jobs/7b1da54b-0000-4000-8000-000000000000"); // the job page (audit 11-01 JA-58)
  });

  it("only the sender has confirmed: the other side is still asked", () => {
    // Owner 11-01: the ask is the notice's "Next:" step, with the day it is due by.
    // JOB-628: the real deadline, not "before <the job day>": the Helpr's is 2 hours before the start, with the repost.
    expect(build("helper", { poster_confirmed_at: null, helper_dayof_confirmed_at: T2, start_time: "09:00:00" })!.message).toMatch(/Next: tap Confirm it's still on before it starts Sun 9 AM\.$/);
    expect(build("poster", { poster_confirmed_at: T2, helper_dayof_confirmed_at: null, start_time: "09:00:00" })!.message).toMatch(/Next: tap Confirm you'll be there by Sun 7 AM, or the job is reposted to other Helprs\.$/);
    // A series visit is never reposted, so it is never threatened.
    expect(build("poster", { poster_confirmed_at: T2, helper_dayof_confirmed_at: null, start_time: "09:00:00", parent_job_id: "p" })!.message).toMatch(/Next: tap Confirm you'll be there by Sun 7 AM\.$/);
    // The server's own answer (create-notification reads job_confirm_rule): none, so no time and no repost.
    expect(build("poster", { poster_confirmed_at: T2, helper_dayof_confirmed_at: null, start_time: "09:00:00", confirm_due_at: "9999-12-31T00:00:00Z" })!.message).toMatch(/Next: tap Confirm you'll be there\.$/);
    expect(`${build("helper", { poster_confirmed_at: null, helper_dayof_confirmed_at: T2 })!.message}`).not.toMatch(/before Sun, Nov 7/);
  });

  it("no date: the both-confirmed line leaves the day out", () => {
    expect(build("helper", { poster_confirmed_at: T1, helper_dayof_confirmed_at: T2, date_needed: null })!.message).toBe('You\'re both confirmed for "Mow and Weed Eat". Next: nothing to do until your Helpr is on the way.');
  });

  it("the sender's own stamp missing still sends nothing", () => {
    expect(build("helper", { poster_confirmed_at: T1, helper_dayof_confirmed_at: null })).toBeNull();
  });
});

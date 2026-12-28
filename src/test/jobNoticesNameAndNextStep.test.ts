/**
 * Audit 11-01 JA-57 / JA-58 / JA-60, and the owner's 11-01 rule: "people aren't told what to do next. In every
 * Jobs notice ... end with the next step and its deadline ... and link to the page where that step is done."
 *
 * Every job template create-notification builds (push, email and the in-app bell all carry these words):
 *  - names the sender by first name, the role-neutral phrase only as the blank-name fallback (JA-57);
 *  - says "Next:" (the owner's next-step rule);
 *  - opens the job page /jobs/<id>, not a list (JA-58), except the decline, whose next step is Browse (FTU-0341),
 *    and the no-show warning, whose page is the warnings tab.
 * The offer says WHEN to answer by (a clock time, not "within N hours"), and "Issue resolved" carries no symbol
 * and says whose pay (JA-60).
 *
 * @mutate supabase/functions/_shared/notification-templates.ts |           message: `${who} confirmed "${jobTitle(f)}". Next: tap Confirm | message: `The person who posted this job confirmed "${jobTitle(f)}". Next: tap Confirm
 * @mutate supabase/functions/_shared/notification-templates.ts |         message: `${who} picked you for "${jobTitle(f)}". Next: accept ${by ? `by ${by}` : "soon"}, or the offer expires.`, |         message: `You've been selected for "${jobTitle(f)}". Respond soon or the offer expires.`,
 * @mutate supabase/functions/_shared/notification-templates.ts |   return `/jobs/${f.job.id}`; |   return `/jobs?job=${f.job.id}`;
 * @mutate supabase/functions/_shared/notification-templates.ts | Next: find another job in Browse.`, | Next: find another job in Find work.`,
 * @mutate supabase/migrations/20261221202002_series_offer_candidates.sql | on the job''s card in Working. | from My Jobs.
 * @mutate supabase/migrations/20261228084542_hire_any_day_of_the_window_and_edit_notices.sql |       '/jobs/' \|\| NEW.id::text, |       '/jobs?job=' \|\| NEW.id::text,
 * @mutate supabase/migrations/20261228084542_hire_any_day_of_the_window_and_edit_notices.sql | offered you "' \|\| NEW.title \|\| '". Next: accept' | offered you a job: "' \|\| NEW.title \|\| '" for $' \|\| NEW.budget \|\| '. Next: accept'
 *
 * The direct offer (SQL, notify_helper_on_direct_offer) is proved in
 * src/test/pglite/directOfferNoticeNextStep.pglite.mjs; this reads its NEWEST definition.
 * @mutate supabase/functions/_shared/notification-templates.ts |       title: "Dispute resolved", |       title: "Dispute resolved ✓",
 * @mutate supabase/functions/_shared/notification-templates.ts |  ${f.trackingStatus === "working" \|\| f.trackingStatus === "done" ? "Next: mark it done when you finish." : "Next: start the work, and mark it done when you finish."}` |`
 * FTU-1746 (audit 12-16): "Arrival confirmed" told a Helpr who had already started to "start the work".
 * @mutate supabase/functions/_shared/notification-templates.ts | ? "Next: mark it done when you finish." : "Next: start | ? "Next: start the work, and mark it done when you finish." : "Next: start
 * @mutate supabase/functions/create-notification/index.ts |   const trackedHelperId = senderRole === "helper" ? user.id : job.helper_id; |   const trackedHelperId = user.id;
 */
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { jobLocalDateISO } from "./helpers/jobLocalDate";
import { NOTIFICATION_TEMPLATES, noticeWhen, type TemplateFacts } from "../../supabase/functions/_shared/notification-templates";

const JOB = "11111111-2222-3333-4444-555555555555";
const SENDER = "aaaaaaaa-0000-0000-0000-000000000001";
const NOW = new Date("2026-11-01T15:00:00Z");

/** The newest dispute, withdrawn by the sender (kept out of the job literal below). */
const WITHDRAWN = { status: "withdrawn", opener_id: SENDER };

/** Facts under which every template's own state check passes. */
function facts(name: string): TemplateFacts {
  const poster = ["dispute_resolved", "revision_requested", "arrival_confirmed", "work_confirmed", "job_offer", "application_declined", "no_show_reported"].includes(name);
  return {
    job: {
      id: JOB, status: "in_progress", title: "Move a couch", customer_id: poster ? SENDER : "c", helper_id: poster ? "h" : SENDER,
      response_deadline: "2026-11-07T15:00:00Z", dispute_status: "open",
      dispute_helper_response: "I did it", poster_confirmed_at: poster ? NOW.toISOString() : null,
      helper_dayof_confirmed_at: poster ? null : NOW.toISOString(), date_needed: jobLocalDateISO(6, NOW), // "2026-11-07", from the fixed NOW
      poster_confirmed_arrival_at: NOW.toISOString(), poster_confirmed_working_at: NOW.toISOString(), payment_status: "released",
    },
    senderRole: poster ? "poster" : "helper",
    senderId: SENDER,
    revisionDescription: "Wipe the floor", revisionStatus: "accepted", revisionRequestedBy: "c",
    dispute: WITHDRAWN,
    trackingStatus: "working",
    application: { status: name === "application_declined" ? "rejected" : "accepted", decline_reason: null },
    posterFirstName: "Dana", senderFirstName: "Dana",
    noShowAction: "warning",
    now: NOW,
  };
}

const JOB_NOTICES = Object.keys(NOTIFICATION_TEMPLATES).filter((k) => k !== "no_show_reported");

describe("job notices name people, say what's next, and open the job (JA-57/58/60)", () => {
  it("covers every job template", () => {
    expect(JOB_NOTICES.length).toBeGreaterThan(10);
  });

  for (const name of JOB_NOTICES) {
    it(name, () => {
      const out = NOTIFICATION_TEMPLATES[name].build(facts(name));
      expect(out, `${name} built nothing under its own state`).not.toBeNull();
      const words = `${out!.title} ${out!.message}`;
      expect(words).not.toMatch(/person who posted this job|\bThe Helpr\b/); // a name is known here
      expect(words, name).toContain("Dana");
      expect(out!.message, name).toMatch(/Next: /);
      if (name !== "application_declined") expect(out!.link).toBe(`/jobs/${JOB}`);
      // FTU-0341: the Jobs tabs are Browse | Posted | Working; no notice names "Find work" or "My Jobs".
      expect(out!.message, name).not.toMatch(/\bFind work\b|\bMy Jobs\b/);
      expect(out!.title).not.toMatch(/✓|✔|⛔|⚠|!/u);
    });
  }

  it("the offer says the time to answer by, in Louisiana time", () => {
    const out = NOTIFICATION_TEMPLATES.job_offer.build(facts("job_offer"))!;
    expect(noticeWhen("2026-11-07T15:00:00Z")).toBe("Sat 9 AM");
    expect(out.message).toContain("Next: accept by Sat 9 AM");
  });

  it("issue resolved says whose pay, with no symbol", () => {
    const out = NOTIFICATION_TEMPLATES.dispute_resolved.build(facts("dispute_resolved"))!;
    expect(out.title).toBe("Dispute resolved");
    expect(out.message).toContain("your pay is on its way");
  });

  it("FTU-1746: Arrival confirmed asks only for Mark it done once the Helpr has started", () => {
    const started = { ...facts("arrival_confirmed"), trackingStatus: "working" };
    expect(NOTIFICATION_TEMPLATES.arrival_confirmed.build(started)!.message).toMatch(/Next: mark it done when you finish\.$/);
    expect(NOTIFICATION_TEMPLATES.arrival_confirmed.build(started)!.message).not.toContain("start the work");
    const arrived = { ...facts("arrival_confirmed"), trackingStatus: "arrived" };
    expect(NOTIFICATION_TEMPLATES.arrival_confirmed.build(arrived)!.message).toContain("Next: start the work, and mark it done when you finish.");
    expect(NOTIFICATION_TEMPLATES.arrival_confirmed.needs).toContain("tracking");
  });

  it("the tracking fact is read for the job's Helpr when the poster sends", async () => {
    const { readFileSync } = await import("node:fs");
    const fn = readFileSync(join(process.cwd(), "supabase", "functions", "create-notification", "index.ts"), "utf8");
    expect(fn).toContain('const trackedHelperId = senderRole === "helper" ? user.id : job.helper_id;');
    expect(fn).toContain('.eq("helper_id", trackedHelperId)');
  });

  it("only a blank sender name falls back to the role-neutral phrase (roleNeutralCopy)", () => {
    const f = { ...facts("arrival_confirmed"), senderFirstName: null };
    expect(NOTIFICATION_TEMPLATES.arrival_confirmed.build(f)!.message).toMatch(/^The person who posted this job confirmed/);
  });

  it("FTU-0334/0341: the seen notice and the visit-dates offer (SQL) name the poster and say what's next", () => {
    const defs = effectiveDefs(join(process.cwd(), "supabase", "migrations"));
    const seen = blankSqlComments(defs.get("notify_helper_application_viewed")!.stmt);
    expect(seen).toContain("COALESCE(v_poster_first, 'The person who posted it') || ' viewed your application for \"'");
    expect(seen).toContain("Next: you''ll hear here if they pick you.");
    const dates = blankSqlComments(defs.get("offer_series_dates")!.stmt);
    expect(dates).toContain("Next: pick the ones you want on the job''s card in Working.");
    expect(dates).toContain("COALESCE(v_poster_first, 'The person who posted it')");
    expect(dates).not.toMatch(/My Jobs/);
  });

  it("the direct offer (SQL) shows no budget, says answer-by, and opens the job page (JA-58)", () => {
    const def = effectiveDefs(join(process.cwd(), "supabase", "migrations")).get("notify_helper_on_direct_offer");
    expect(def?.file).toMatch(/\d{14}_/);
    const body = blankSqlComments(def!.stmt);
    expect(body).not.toMatch(/NEW\.budget/);
    expect(body).toMatch(/Next: accept/);
    expect(body).toMatch(/'\/jobs\/' \|\| NEW\.id::text/);
    expect(body).not.toMatch(/'\/jobs\?job='/);
  });
});

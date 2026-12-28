/**
 * Job visits (owner 2026-12-09): the layers stay joined, on the definitions the migrations actually leave live (the
 * NEWEST of each). Behaviour on real Postgres: src/test/jobVisits1209/jobVisits.pglite.mjs (86 checks measured 2026-12-09, red before the
 * migrations, red on 9 planted defects).
 *   - only the poster and that Helpr read a visit (RLS), nobody writes from the client;
 *   - the street address comes back only on an accepted visit of an open job;
 *   - every client RPC refuses anon and PUBLIC; the sweep is service_role only and on the cron;
 *   - both message gates admit an ACCEPTED visit only, on an open job;
 *   - every visit notice is emailed (jobs_notice_email_type) and is a job_updates notice (push category);
 *   - the 2-hour reminder is switchable, ON by default, and the Settings screen can write its column;
 *   - the panel is lazy: JobPage never imports it statically.
 *
 * @mutate supabase/migrations/20261209235000_job_visits.sql |   USING ((SELECT auth.uid()) = helper_id\n         OR EXISTS | USING (true\n         OR EXISTS
 * @mutate supabase/migrations/20261209235000_job_visits.sql | 'address', CASE WHEN v.status = 'accepted' AND v_job.status::text = 'open' | 'address', CASE WHEN v_job.status::text = 'open'
 * @mutate supabase/migrations/20261209235000_job_visits.sql | REVOKE ALL ON FUNCTION public.get_job_visits(uuid) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.get_job_visits(uuid) FROM PUBLIC;
 * @mutate supabase/migrations/20261221212002_ftu0442_review_reminder_titles.sql | 'Visit request declined', 'Visit time declined', 'Visit cancelled', 'Visit called off', 'Visit in 2 hours') THEN 'job_updates' | 'Visit request declined', 'Visit time declined', 'Visit cancelled', 'Visit in 2 hours') THEN 'job_updates'
 * @mutate supabase/migrations/20261209235000_job_visits.sql | false, 'remind_job_visit', 'job_updates', 'Visit in 2 hours', NULL, 145) | true, NULL, 'job_updates', 'Visit in 2 hours', NULL, 145)
 * @mutate supabase/migrations/20261209235001_job_visits_open_messaging.sql |           AND v.helper_id = _sender\n          AND v.status = 'accepted' |           AND v.helper_id = _sender
 * @mutate supabase/migrations/20261217110750_message_rate_per_conversation.sql |                AND v.helper_id = _receiver\n               AND v.status = 'accepted' |                AND v.helper_id = _receiver
 * @mutate src/components/notificationPreferences/JobRemindersGroup.tsx |   "remind_job_visit",\n] as const; | ] as const;
 * @mutate supabase/migrations/20261209235000_job_visits.sql |   AFTER INSERT ON public.user_blocks | AFTER INSERT ON public.user_roles
 * @mutate supabase/migrations/20261209235000_job_visits.sql |                               AND NOT public.job_visit_pair_blocked(v_job.customer_id, v.helper_id)\n |
 * @mutate supabase/migrations/20261228061327_job_visits_before_the_job_and_not_after_a_no.sql |   IF v_job.created_at > public.early_access_cutoff() AND v_job.offered_to_helper_id IS DISTINCT FROM v_uid THEN | IF false THEN
 * @mutate supabase/migrations/20261228061327_job_visits_before_the_job_and_not_after_a_no.sql | WHERE v.job_id = v_job.id AND v.helper_id = v_uid) >= 2 THEN | WHERE v.job_id = v_job.id AND v.helper_id = v_uid) >= 20 THEN
 * @mutate supabase/migrations/20261209235000_job_visits.sql | 'note', CASE WHEN v_poster THEN public.mask_guest_contact(v.note) ELSE v.note END, | 'note', v.note,
 * @mutate src/pages/jobs/jobPage/JobVisitSlot.tsx | const JobVisitPanel = lazy(() => import("@/components/jobs/jobVisits/JobVisitPanel")); | import JobVisitPanel from "@/components/jobs/jobVisits/JobVisitPanel";
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { REMINDER_PREF_KEYS } from "@/components/notificationPreferences/JobRemindersGroup";
import { defaultPrefs } from "@/components/notificationPreferences/constants";
import { ALL_PRESENT } from "@/components/notificationPreferences/deployLagColumns";

const DIR = "supabase/migrations";
const CORE = `${DIR}/20261209235000_job_visits.sql`;
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const core = flat(readFileSync(CORE, "utf8"));
const defs = effectiveDefs(DIR);
const live = (name: string) => {
  const d = defs.get(name);
  expect(d, `${name} is gone`).toBeTruthy();
  return { file: d!.file, body: flat(d!.stmt) };
};

const VISIT_TITLES = ["Visit request", "Visit confirmed", "New visit time suggested", "Visit request declined",
  "Visit time declined", "Visit cancelled", "Visit called off", "Visit in 2 hours"];
const CLIENT_RPCS = ["request_job_visit(uuid, text[], text)", "answer_job_visit(uuid, text, text)", "cancel_job_visit(uuid)", "get_job_visits(uuid)"];

describe("job visits: who reads, who writes", () => {
  it("RLS: the poster (through the job) and that Helpr read a visit; nobody else, and no client writes", () => {
    expect(core).toContain("ALTER TABLE public.job_visits ENABLE ROW LEVEL SECURITY;");
    expect(core).toContain("REVOKE ALL ON TABLE public.job_visits, public.job_visit_reminder_sends FROM PUBLIC, anon, authenticated;");
    expect(core).toContain("GRANT SELECT ON TABLE public.job_visits TO authenticated;");
    expect(core).toMatch(/CREATE POLICY "Poster and Helpr read their visit" ON public\.job_visits FOR SELECT TO authenticated USING \(\(SELECT auth\.uid\(\)\) = helper_id OR EXISTS \(SELECT 1 FROM public\.jobs j WHERE j\.id = job_id AND j\.customer_id = \(SELECT auth\.uid\(\)\)\)\);/);
    expect(core).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*public\.job_visits[^;]*TO authenticated/);
  });

  it("the street address only on an accepted visit of an open job, to the two of them", () => {
    const read = live("get_job_visits").body;
    const addr = read.slice(read.indexOf("'address'"));
    // The block and ban terms that follow are pinned by the authz-review test below.
    expect(addr).toMatch(/^'address', CASE WHEN v\.status = 'accepted' AND v_job\.status::text = 'open' AND \(v_poster OR v\.helper_id = v_uid\) AND [^']*? THEN v_job\.location END/);
    // The list itself: the poster's job, or the caller's own visits; never anyone else's.
    expect(read).toContain("AND (v_poster OR v.helper_id = v_uid)");
  });

  it("every client RPC refuses anon and PUBLIC; the sweep is service_role only and on the cron", () => {
    for (const sig of CLIENT_RPCS) {
      expect(core, sig).toContain(`REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon;`);
      expect(core, sig).toContain(`GRANT EXECUTE ON FUNCTION public.${sig} TO authenticated, service_role;`);
    }
    expect(core).toContain("REVOKE ALL ON FUNCTION public.sweep_job_visit_reminders(timestamptz) FROM PUBLIC, anon, authenticated;");
    expect(core).toContain("PERFORM cron.schedule('sweep-job-visit-reminders'");
    expect(CLIENT_RPCS.length).toBeGreaterThan(3);
  });

  it("every write RPC checks the caller: signed in, not banned (ask/answer), the two parties only, blocks", () => {
    for (const fn of ["request_job_visit", "answer_job_visit"]) {
      const b = live(fn).body;
      expect(b, fn).toContain("IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'");
      expect(b, fn).toContain("IF public.is_caller_banned() THEN RAISE EXCEPTION 'account_restricted'");
      expect(b, fn).toContain("public.are_users_blocked(");
    }
    expect(live("answer_job_visit").body).toContain("IF (v_poster AND v_row.status <> 'requested') OR (NOT v_poster AND v_row.status <> 'suggested') THEN");
    expect(live("cancel_job_visit").body).toContain("IF NOT v_poster AND v_uid IS DISTINCT FROM v_row.helper_id THEN RAISE EXCEPTION 'visit_not_found'");
  });
});

describe("job visits: messaging opens only on an accepted visit", () => {
  for (const [fn, who] of [["can_message_in_job", "_sender"], ["can_send_message_to_in_job", "_receiver"]] as const) {
    it(`${fn}: the live gate admits ${who} with an ACCEPTED visit on an OPEN job, nothing looser`, () => {
      const { file, body } = live(fn);
      // JOB-561 (20261217110750) restated the receiver gate verbatim except its rate clause.
      expect(file).toBe(fn === "can_send_message_to_in_job" ? "20261217110750_message_rate_per_conversation.sql" : "20261209235001_job_visits_open_messaging.sql");
      expect(body).toContain(`FROM public.job_visits v JOIN public.jobs j ON j.id = v.job_id WHERE v.job_id = _job_id AND v.helper_id = ${who} AND v.status = 'accepted' AND j.status = 'open'`);
      expect(body.match(/public\.job_visits/g)?.length).toBe(1);
    });
  }
  it("the client's read answers only for the caller", () => {
    expect(live("job_visit_chat_open").body).toContain("AND v.helper_id = auth.uid() AND v.status = 'accepted' AND j.status = 'open'");
  });
});

describe("job visits: notices, email and the reminder", () => {
  it("every visit notice is emailed under Job updates by the live email map", () => {
    const { file, body } = live("jobs_notice_email_type");
    // 20261217110430 (JOB-377), 20261221202007 (JOB-171) and 20261221212002 (FTU-0442) restate the map with the review titles; the visit line is unchanged.
    expect(file).toBe("20261221212002_ftu0442_review_reminder_titles.sql");
    const line = body.slice(body.indexOf("'Visit request', 'Visit confirmed'"));
    for (const t of VISIT_TITLES) expect(line.slice(0, 260), t).toContain(`'${t}'`);
    expect(VISIT_TITLES.length).toBeGreaterThan(7);
  });

  it("every notice the migration writes uses a visit title and the job_updates type (push category)", () => {
    const titles = [...core.matchAll(/INSERT INTO public\.notifications \(user_id, job_id, title, message, type, link\) VALUES \([^,]+, [^,]+, (?:CASE WHEN [^']+ THEN '([^']+)' ELSE '([^']+)' END|'([^']+)')/g)]
      .flatMap((m) => [m[1], m[2], m[3]].filter(Boolean));
    expect(titles.length).toBeGreaterThan(6);
    for (const t of titles) expect(VISIT_TITLES, t).toContain(t);
    expect([...core.matchAll(/'job_updates', '\/jobs\/' \|\| /g)].length).toBeGreaterThan(6);
  });

  it("the 2-hour reminder is switchable, ON by default, and Settings can write its column", () => {
    expect(core).toContain("ADD COLUMN IF NOT EXISTS remind_job_visit boolean NOT NULL DEFAULT true;");
    expect(core).toContain("('job_visit', 'Job visit', '2 hours before a visit to see a job, for you and the other person.', false, 'remind_job_visit', 'job_updates', 'Visit in 2 hours', NULL, 145)");
    expect(REMINDER_PREF_KEYS).toContain("remind_job_visit");
    expect(defaultPrefs.remind_job_visit).toBe(true);
    expect(ALL_PRESENT.remind_job_visit).toBe(true);
  });
});

describe("job visits: what the authz review (12-09) asked for stays in", () => {
  it("a visit is offered only where an application would be taken (the apply gate's cases)", () => {
    const b = live("request_job_visit").body;
    for (const rule of [
      "IF v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending' AND v_job.offered_to_helper_id IS DISTINCT FROM v_uid THEN",
      "IF v_job.created_at > public.early_access_cutoff() AND v_job.offered_to_helper_id IS DISTINCT FROM v_uid THEN",
      "IF COALESCE(v_job.is_seed, false) AND public.seed_hidden_for(v_uid) THEN",
      "AND COALESCE(public.get_user_credential_tier(v_uid), 0) < v_job.credential_tier THEN",
      "FROM public.ban_settlement_queue q WHERE q.user_id = v_job.customer_id AND q.review_state = 'open'",
      "public.job_offer_cutoff(COALESCE(v_job.date_window_end, v_job.date_needed), v_job.start_time) <= now()",
      "IF v_job.expires_at IS NOT NULL AND v_job.expires_at <= now() THEN",
      "PERFORM pg_advisory_xact_lock(hashtext('job_visits:' || v_uid::text));",
      "WHERE v.job_id = v_job.id AND v.helper_id = v_uid) >= 2 THEN",
    ]) expect(b, rule).toContain(rule);
  });

  it("a block closes the pair's visits; a block or a ban stops the address, the accept and the reminder", () => {
    expect(core).toContain("CREATE TRIGGER trg_close_job_visits_on_block AFTER INSERT ON public.user_blocks FOR EACH ROW EXECUTE FUNCTION public.close_job_visits_on_block();");
    const read = live("get_job_visits").body;
    expect(read).toContain("AND NOT public.job_visit_pair_blocked(v_job.customer_id, v.helper_id) AND NOT public.job_visit_member_banned(v.helper_id) AND NOT public.job_visit_member_banned(v_job.customer_id) THEN v_job.location END");
    expect(read).toContain("'note', CASE WHEN v_poster THEN public.mask_guest_contact(v.note) ELSE v.note END");
    expect(live("answer_job_visit").body).toContain("IF public.job_visit_member_banned(v_row.helper_id) OR public.job_visit_member_banned(v_job.customer_id) THEN RAISE EXCEPTION 'visit_unavailable'");
    const sweep = live("sweep_job_visit_reminders").body;
    expect(sweep).toContain("AND NOT public.job_visit_pair_blocked(j.customer_id, v.helper_id) AND NOT public.job_visit_member_banned(v.helper_id) AND NOT public.job_visit_member_banned(j.customer_id)");
    // At least two cron runs (every 15 minutes) fall inside the send window.
    expect(sweep).toContain("AND v_now >= v.visit_at - interval '2 hours' AND v_now < v.visit_at - interval '85 minutes'");
    expect(core).toContain("cron.schedule('sweep-job-visit-reminders', '12-59/15 * * * *'");
  });
});

describe("job visits: the page stays fast", () => {
  it("JobPage never imports the panel statically; the slot loads it lazily", () => {
    const page = blankComments(readFileSync("src/pages/jobs/jobPage/JobPage.tsx", "utf8"));
    expect(page).not.toMatch(/from "@\/components\/jobs\/jobVisits\//);
    expect(page.match(/<JobVisitSlot /g)?.length).toBe(2);
    const slot = blankComments(readFileSync("src/pages/jobs/jobPage/JobVisitSlot.tsx", "utf8"));
    expect(slot).toContain('const JobVisitPanel = lazy(() => import("@/components/jobs/jobVisits/JobVisitPanel"));');
    expect(slot).not.toMatch(/^import (?!type)[^;]*jobVisits\/JobVisitPanel/m);
  });
});

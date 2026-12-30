/**
 * PGlite proof for 20261221203040_jobs_deadline_reminders.sql (JOB-462, JOB-172, JOB-296): a Jobs step with a clock on
 * it (a hire, direct or crew offer; a refund request; the Helpr Guarantee waits; an asked-for fix) gets one reminder as
 * the deadline nears and one in the last 2 hours, never 8:50 PM-8 AM, never twice, never for a test job.
 *
 *   npx tsx src/test/pglite/jobsDeadlineReminders.pglite.mjs           # GREEN
 *   npx tsx src/test/pglite/jobsDeadlineReminders.pglite.mjs --before  # RED: the cron reaches no Jobs step
 *
 * World: stub tables with the columns the sweep reads; the real needs_you_reminder_quiet, member_display_name,
 * job_payment_is_listed and guarantee_rules from their newest migrations. Every instant is fixed (p_now is passed).
 */
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const THIS = "20261221203040_jobs_deadline_reminders.sql";
const before = process.argv.includes("--before");
const { check, failures } = checker();
const db = new PGlite();
const HELPR = "11111111-1111-1111-1111-111111111111";
const POSTER = "22222222-2222-2222-2222-222222222222";
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.profiles (user_id uuid, full_name text);
INSERT INTO public.profiles VALUES ('${HELPR}', 'Ana Prejean'), ('${POSTER}', 'Pat Boudreaux');
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, status text, payment_status text DEFAULT 'escrow',
  is_group_job boolean DEFAULT false, is_seed boolean DEFAULT false, helper_id uuid, customer_id uuid DEFAULT '${POSTER}',
  helper_confirmed_at timestamptz, response_deadline timestamptz, direct_offer_status text, direct_offer_expires_at timestamptz,
  offered_to_helper_id uuid, revision_deadline timestamptz, revision_completed_at timestamptz, revision_acceptance_deadline timestamptz,
  date_needed date, start_time time, estimated_hours numeric, helper_completed_at timestamptz, poster_completed_at timestamptz,
  helper_arrived_at timestamptz, poster_confirmed_working_at timestamptz, poster_confirmed_arrival_at timestamptz,
  helper_arrival_verified_at timestamptz, proof_after_urls text[]);
CREATE TABLE public.job_continue_days (job_id uuid, status text, new_date date, new_start_time time);
CREATE TABLE public.job_completion_nudges (job_id uuid UNIQUE);
CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text, created_at timestamptz);
CREATE TABLE public.job_accept_pending (job_id uuid, helper_id uuid);
CREATE TABLE public.group_job_helpers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid,
  helper_confirmed_at timestamptz, response_deadline timestamptz);
CREATE TABLE public.refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, status text DEFAULT 'open',
  answer_by timestamptz, responder_id uuid, requester_id uuid);
CREATE TABLE public.job_guarantee_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, status text,
  helpr_answer_by timestamptz, poster_answer_by timestamptz, fix_date date, helper_id uuid, poster_id uuid);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text,
  link text, job_id uuid, created_at timestamptz DEFAULT '2026-01-01');
CREATE TABLE public.needs_you_reminder_sends (user_id uuid, step text CONSTRAINT needs_you_reminder_sends_step_check CHECK (step IN ('offer')),
  ref_id uuid, deadline timestamptz, rung smallint, sent_at timestamptz, UNIQUE (user_id, step, ref_id, deadline, rung));
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(p_fn text, p_ref text, p_msg text, p_ctx jsonb) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.defects VALUES (p_fn, p_ref, p_msg) $$;
CREATE FUNCTION public.declutter_book_by_reminder_sweep(p_now timestamptz) RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.sweep_needs_you_reminders(p_now timestamptz) RETURNS integer LANGUAGE sql AS $$ SELECT 2 $$;
CREATE FUNCTION public.sweep_declutter_free_asks(p_now timestamptz) RETURNS integer LANGUAGE sql AS $$ SELECT 3 $$;
CREATE FUNCTION public.declutter_buy_now_last_call_sweep(p_now timestamptz) RETURNS integer LANGUAGE sql AS $$ SELECT 4 $$;
`);
for (const f of ["needs_you_reminder_quiet", "member_display_name", "job_payment_is_listed", "guarantee_rules",
  "sweep_deadline_reminders", "jobs_notice_email_type", "sms_kind_for"]) await db.exec(newestFunctionSql(f, THIS).sql);
if (!before) for (let i = 0; i < 3; i++) await db.exec(readMigration(THIS));
// MNO-13: the fix reminder names the button on its step. Patched in place over the sweep above, three times.
// OLD_WORDS=1 leaves the patch out: its own check goes red.
if (!before && process.env.OLD_WORDS !== "1") for (let i = 0; i < 3; i++) await db.exec(readMigration("20261230001504_fix_reminder_names_the_button.sql"));

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
/** Louisiana noon on a fixed winter day (CST, UTC-6), plus h hours. */
const at = (h) => new Date(Date.parse("2026-11-10T18:00:00Z") + h * 3600e3).toISOString();
const sweep = async (h) => (await q("SELECT public.sweep_deadline_reminders($1::timestamptz) AS r", [at(h)]))[0].r;
const wipe = () => db.exec("DELETE FROM job_continue_days; DELETE FROM job_completion_nudges; DELETE FROM storage.objects; DELETE FROM jobs; DELETE FROM job_accept_pending; DELETE FROM group_job_helpers; DELETE FROM refund_requests; DELETE FROM job_guarantee_claims; DELETE FROM notifications; DELETE FROM needs_you_reminder_sends;");
const insert = async (table, row) => {
  const k = Object.keys(row);
  return (await q(`INSERT INTO public.${table} (${k}) VALUES (${k.map((_, i) => `$${i + 1}`)}) RETURNING id`, Object.values(row)))[0].id;
};
const job = (row) => insert("jobs", { title: "Fence repair", status: "open", ...row });
const notes = () => q("SELECT user_id, title, message, type, link FROM notifications ORDER BY ctid");
const hire = (h, more = {}) => job({ status: "accepted", helper_id: HELPR, response_deadline: at(h), ...more });

let id = await hire(10);
const wrap = await sweep(0);
let n = await notes();
check("hire, 10 h left: the Helpr gets one reminder naming the poster, the job and the time",
  n.length === 1 && n[0].user_id === HELPR && n[0].title === "Answer your job offer" && n[0].type === "new_offers" && n[0].link === `/jobs?job=${id}`
  && n[0].message === 'Pat B. offered you "Fence repair". Accept or decline by 10:00 PM today, or the offer closes.', JSON.stringify(n));
check("the cron's other halves still run", wrap.book_by === 1 && wrap.needs_you === 2 && wrap.free_asks === 3 && wrap.buy_now_last_call === 4 && wrap.jobs_needs_you === 1, JSON.stringify(wrap));
await sweep(0.2);
check("the next run sends nothing again", (await notes()).length === 1);
await sweep(8.5);
n = await notes();
check("1.5 h left: 'Job offer closes soon', once", n.length === 2 && n[1].title === "Job offer closes soon", JSON.stringify(n));
await sweep(8.6);
check("and never a third", (await notes()).length === 2);

await wipe(); await hire(10);
await sweep(8 + 55 / 60); await sweep(15);
check("8:55 PM and 3 AM are quiet", (await notes()).length === 0);
await wipe(); await hire(19); // 7 AM tomorrow: the 8:30 PM run is the last one that can say so
await sweep(8.5);
n = await notes();
check("a deadline overnight gets its last call before quiet hours", n.length === 1 && n[0].title === "Job offer closes soon" && /7:00 AM tomorrow/.test(n[0].message), JSON.stringify(n));

await wipe(); await hire(13); await hire(-1); await hire(5, { is_seed: true }); await hire(5, { helper_confirmed_at: at(-1) });
await sweep(0);
check("nothing for a far-off, passed, test or answered offer", (await notes()).length === 0);
await wipe(); id = await hire(10);
await insert("notifications", { user_id: HELPR, title: "New job offer", message: "x", type: "new_offers", job_id: id, created_at: at(-1) });
await sweep(0);
check("no reminder within 2 h of the offer itself", (await notes()).length === 1);
await sweep(1.5);
check("then it goes", (await notes()).length === 2);

await wipe();
id = await job({ direct_offer_status: "pending", offered_to_helper_id: HELPR, direct_offer_expires_at: at(1) });
await insert("job_accept_pending", { job_id: id, helper_id: HELPR }).catch(() => q("INSERT INTO job_accept_pending VALUES ($1,$2)", [id, HELPR]));
const crew = await job({ is_group_job: true, title: "Moving crew" });
await insert("group_job_helpers", { job_id: crew, helper_id: HELPR, response_deadline: at(3) });
await job({ direct_offer_status: "pending", offered_to_helper_id: HELPR, direct_offer_expires_at: at(1), payment_status: "unpaid" });
await sweep(0);
n = await notes();
check("a direct offer and a crew spot are reminded; an unpaid one is not; a yes waiting on setup says so", n.length === 2
  && n[0].message === 'You said yes to "Fence repair". Finish your setup by 1:00 PM today, or the offer closes.' && /"Moving crew"/.test(n[1].message), JSON.stringify(n));

await wipe();
id = await job({ status: "in_progress", helper_id: HELPR });
await insert("refund_requests", { job_id: id, answer_by: at(20), responder_id: HELPR, requester_id: POSTER });
await sweep(0); await sweep(1); await sweep(8.5);
n = await notes();
check("refund request: one a day ahead, one last call, both to the Helpr", n.length === 2 && n.every((x) => x.user_id === HELPR && x.type === "job_updates")
  && n[0].title === "Answer the job refund request" && n[0].message === 'Pat B. asked for money back on "Fence repair". Answer by 8:00 AM tomorrow, or our team decides.', JSON.stringify(n));

await wipe();
id = await job({ status: "completed", helper_id: HELPR });
const base = { job_id: id, helper_id: HELPR, poster_id: POSTER };
await insert("job_guarantee_claims", { ...base, status: "awaiting_helpr", helpr_answer_by: at(20) });
await insert("job_guarantee_claims", { ...base, status: "fixed", poster_answer_by: at(20) });
await sweep(0);
n = await notes();
const toPoster = n.find((x) => x.user_id === POSTER); const toHelpr = n.find((x) => x.user_id === HELPR);
check("Guarantee: the Helpr is asked to answer, the poster is asked if it is fixed, each on their own page", n.length === 2
  && toHelpr?.title === "Answer the Helpr Guarantee request" && toHelpr.link.startsWith("/jobs?")
  && toPoster?.title === "Did your Helpr fix it?" && toPoster.link.startsWith("/posts?") && /No answer counts as fixed/.test(toPoster.message), JSON.stringify(n));

await wipe();
id = await job({ status: "completed", helper_id: HELPR });
await insert("job_guarantee_claims", { ...base, job_id: id, status: "fix_scheduled", fix_date: "2026-11-10" });
await sweep(-3); await sweep(4); await sweep(21); await sweep(25);
n = await notes();
check("fix day: once that day, once on the grace day", n.length === 2 && n[0].title === "Today is your fix day" && n[1].title === "Your fix is overdue", JSON.stringify(n));
await wipe();
id = await job({ status: "completed", payment_status: "chargeback", helper_id: HELPR });
await insert("job_guarantee_claims", { ...base, job_id: id, status: "awaiting_helpr", helpr_answer_by: at(20) });
await sweep(0);
check("no Guarantee reminder while the money is with the bank", (await notes()).length === 0);

await wipe();
await job({ status: "revision_requested", helper_id: HELPR, revision_deadline: at(20) });
await job({ status: "revision_requested", helper_id: HELPR, revision_deadline: at(-9), revision_completed_at: at(-10), revision_acceptance_deadline: at(8) });
await sweep(0); await sweep(7);
n = await notes();
check("asked-for fix: the Helpr is told what is owed; the poster is asked once to check it", n.length === 2
  && n.some((x) => x.user_id === HELPR && x.title === "Fix still owed") && n.some((x) => x.user_id === POSTER && x.title === "Check the fix"), JSON.stringify(n));
check("MNO-13: it says Mark fix done, the button on that step", n.some((x) => x.user_id === HELPR && /Tap Mark fix done by /.test(x.message)), JSON.stringify(n));

// JOB-272: a 9 AM, 2-hour job; the Helpr arrived at 9:05 and never marked it done. at(0) is noon.
const working = (over = {}) => job({ status: "in_progress", helper_id: HELPR, date_needed: "2026-11-10", start_time: "09:00", estimated_hours: 2,
  helper_arrived_at: at(-2.92), helper_arrival_verified_at: at(-2.92), ...over });
await wipe(); await working();
await sweep(-0.1);
check("not before an hour past the planned end", (await notes()).length === 0);
await sweep(0); await sweep(1); await sweep(20);
n = await notes();
check("one nudge to the Helpr alone, an hour past the planned end", n.length === 1 && n[0].user_id === HELPR && n[0].title === "Ready to mark it done?"
  && n[0].link.startsWith("/jobs?job=") && n[0].message === 'If you\'re finished with "Fence repair", tap Mark it done so Pat B. can approve and your pay can go out.', JSON.stringify(n));
await wipe(); await working({ proof_after_urls: ["h/after.jpg"] });
await db.exec(`INSERT INTO storage.objects VALUES ('proof-photos', 'h/after.jpg', '${at(1)}')`);
await sweep(1.5);
check("an after photo just added waits an hour", (await notes()).length === 0);
await sweep(2);
check("then it goes", (await notes()).length === 1);
await wipe(); await working({ helper_arrived_at: at(0) });
await sweep(1.4);
check("a late arrival waits for Mark it done to open, plus an hour", (await notes()).length === 0);
await sweep(1.5);
check("then it goes too", (await notes()).length === 1);
await wipe();
await working({ helper_completed_at: at(-1) }); await working({ status: "completed" }); await working({ is_seed: true });
await working({ helper_arrived_at: null, helper_arrival_verified_at: null }); await working({ payment_status: "unpaid" });
await db.query("INSERT INTO job_completion_nudges VALUES ($1)", [await working()]);
await db.query("INSERT INTO job_continue_days VALUES ($1, 'proposed', '2026-11-12', '09:00')", [await working()]);
const later = await working();
await db.query("INSERT INTO job_continue_days VALUES ($1, 'set', '2026-11-11', '09:00')", [later]);
await sweep(3);
check("nothing once it is done, over, a test job, not started, unpaid, already nudged, or held by a continue day", (await notes()).length === 0, JSON.stringify(await notes()));
await sweep(24);
n = await notes();
check("a set continue day is nudged on that day", n.length === 1 && n[0].link.endsWith(later), JSON.stringify(n));

await wipe(); await hire(10);
await db.exec("ALTER TABLE notifications ADD CONSTRAINT broken CHECK (title <> 'Answer your job offer')");
await sweep(0);
check("a failed notice is logged and its claim rolls back", (await q("SELECT 1 FROM defects")).length === 1 && (await q("SELECT 1 FROM needs_you_reminder_sends")).length === 0);
await db.exec("ALTER TABLE notifications DROP CONSTRAINT broken");
await sweep(0.2);
check("so the next run sends it", (await notes()).length === 1);

const kinds = async (type, title) => (await q("SELECT public.jobs_notice_email_type($1,$2) e, public.sms_kind_for($1,$2,gen_random_uuid()) s", [type, title]))[0];
for (const [type, title, e, s] of [
  ["new_offers", "Job offer closes soon", "new_offers", "job_offer"],
  ["job_updates", "Job refund request closes soon", "job_updates", "needs_you"],
  ["job_updates", "Guarantee answer due soon", "job_updates", "needs_you"],
  ["payment", "Refund request", "job_updates", "needs_you"],
  ["payment", "Refund agreed", "job_updates", null],
  ["job_updates", "Running late", "job_updates", "starting_soon"],
]) { const k = await kinds(type, title); check(`${title}: email ${e}, text ${s}`, k.e === e && k.s === s, JSON.stringify(k)); }
if (!before) {
  // The cron passes no argument: the default reads the clock, so run it at a fixed instant.
  await wipe(); await hire(10);
  await installClock(db);
  await db.exec(onFixedClock(newestFunction("sweep_jobs_needs_you_reminders").stmt));
  await setClock(db, at(9));
  await q("SELECT public.sweep_jobs_needs_you_reminders()");
  check("fixed clock, no argument: 9 PM is quiet", (await notes()).length === 0);
  await setClock(db, at(0));
  await q("SELECT public.sweep_jobs_needs_you_reminders()");
  check("fixed clock, no argument: noon sends it", (await notes()).length === 1);
}
console.log(failures() ? `${failures()} FAILED` : "ALL PASS");
process.exit(failures() ? 1 : 0);

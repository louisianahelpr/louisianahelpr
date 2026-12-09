#!/usr/bin/env node
/**
 * PGlite proof for the job visits feature (owner 2026-12-09: a Helpr asks to see a job before quoting or applying):
 *   20261209235000_job_visits.sql               table, RLS, request / answer / cancel / read RPCs, the close
 *                                               trigger, the 2-hour reminder, the email map
 *   20261209235001_job_visits_open_messaging.sql the two message gates and job_visit_chat_open
 *
 *   node src/test/jobVisits1209/jobVisits.pglite.mjs                     # GREEN: both migrations applied 3x
 *   NEW_MIGRATION=skip node src/test/jobVisits1209/jobVisits.pglite.mjs  # RED: the chain before them
 *   PLANT=<name> node src/test/jobVisits1209/jobVisits.pglite.mjs        # a planted defect (each must FAIL)
 *     address_early   the read shows the street before the visit is accepted
 *     rls_open        any member reads every visit
 *     no_turn         the Helpr can accept their own request
 *     msg_any_status  a requested (not accepted) visit opens messaging
 *     reminder_off    the reminder ignores the member's Job visit switch (registry row always on)
 *     no_close        the job leaving 'open' leaves its visits active
 *
 * Real, read from the migrations (never retyped): job_reminder_types + rows (20261030031059), job_reminder_kind,
 * job_reminder_switched_off, notifications_reminder_choice, is_off_job, can_message_in_job, can_send_message_to_in_job
 * and jobs_notice_email_type (each its newest definition before these files). Stubbed, and said so: auth.uid() (the
 * JWT claim), is_caller_banned (profiles.ban_status), are_users_blocked (a table), member_display_name ("First L."),
 * job_messaging_closes_at (NULL: no job here is completed). Tables trimmed to what these read.
 *
 * pglite is not a dependency (CLAUDE.md): PGLITE_DIR (default ~/.lh-pglite).
 */
import { PGlite, readMigration, newestFunctionSql, checker } from "../pglite/seriesWorld.mjs";

const CORE = "20261209235000_job_visits.sql";
const MSG = "20261209235001_job_visits_open_messaging.sql";
const BEFORE = CORE.slice(0, 14);
const MODE = process.env.NEW_MIGRATION ?? "";
const PLANT = process.env.PLANT ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the chain before the fix (expect FAILs)`);
if (PLANT) console.log(`PLANT=${PLANT}: a planted defect (expect FAILs)`);

let core = readMigration(CORE);
let msg = readMigration(MSG);
const plant = (which, from, to) => {
  const src = which === "core" ? core : msg;
  if (!src.includes(from)) throw new Error(`plant ${PLANT}: anchor not found`);
  if (which === "core") core = src.replace(from, to); else msg = src.replaceAll(from, to);
};
if (PLANT === "address_early") plant("core", "'address', CASE WHEN v.status = 'accepted' AND v_job.status::text = 'open'", "'address', CASE WHEN v_job.status::text = 'open'");
if (PLANT === "rls_open") plant("core", "USING ((SELECT auth.uid()) = helper_id\n", "USING (true OR (SELECT auth.uid()) = helper_id\n");
if (PLANT === "no_turn") plant("core", "IF (v_poster AND v_row.status <> 'requested') OR (NOT v_poster AND v_row.status <> 'suggested') THEN", "IF false THEN");
if (PLANT === "msg_any_status") plant("msg", "AND v.status = 'accepted'", "AND v.status IN ('requested', 'accepted')");
if (PLANT === "reminder_off") plant("core", "false, 'remind_job_visit', 'job_updates', 'Visit in 2 hours'", "true, NULL, 'job_updates', 'Visit in 2 hours'");
if (PLANT === "no_block_close") plant("core", "  -- Silent: a block never tells the other person.\n  UPDATE", "  RETURN NULL;\n  UPDATE");
if (PLANT === "early_access_open") plant("core", "IF v_job.created_at > public.early_access_cutoff()", "IF false");
if (PLANT === "banned_address") plant("core", "                              AND NOT public.job_visit_member_banned(v.helper_id)\n", "");
if (PLANT === "no_close") plant("core", "  IF NEW.status::text = 'open' OR NEW.status IS NOT DISTINCT FROM OLD.status THEN", "  IF true THEN");

const { check, failures } = checker();
// RED mode (no tables, no RPCs) can stop mid-run on a plain read: that is a FAIL too, counted, never a pass.
process.on("uncaughtException", (e) => { console.log(`FAIL  crashed: ${String(e.message).split("\n")[0]}`); console.log(`\n${failures() + 1} FAILED`); process.exit(1); });
const P = "a0000000-0000-4000-8000-000000000001"; // posts the jobs
const A = "a0000000-0000-4000-8000-000000000002"; // Helpr who asks to see job 1
const B = "a0000000-0000-4000-8000-000000000003"; // a stranger
const C = "a0000000-0000-4000-8000-000000000004"; // Helpr who gets a suggested time
const D = "a0000000-0000-4000-8000-000000000005"; // Helpr who is declined
const K = "a0000000-0000-4000-8000-000000000006"; // blocked by the poster
const R = "a0000000-0000-4000-8000-000000000007"; // asks many times (the daily cap)
const E = "a0000000-0000-4000-8000-000000000008"; // asks one job three times (the per-job cap)
const G = "a0000000-0000-4000-8000-000000000009"; // the poster blocks them after an accept
const H = "a0000000-0000-4000-8000-00000000000a"; // banned after an accept
const I = "a0000000-0000-4000-8000-00000000000b"; // banned before the accept; a phone number in the note
const J = (n) => `b0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const STREET = "123 Magnolia St, Lafayette, LA 70501";

const rem = readMigration("20261030031059_job_reminder_choices.sql");
const regTable = rem.slice(rem.indexOf("CREATE TABLE IF NOT EXISTS public.job_reminder_types"), rem.indexOf("CREATE UNIQUE INDEX IF NOT EXISTS job_reminder_types_match_key"));
const regSeed = rem.slice(rem.indexOf("INSERT INTO public.job_reminder_types AS t"), rem.indexOf("-- Which reminder a notification is"));
const real = ["job_reminder_kind", "job_reminder_switched_off", "notifications_reminder_choice", "is_off_job",
  "can_message_in_job", "can_send_message_to_in_job", "jobs_notice_email_type", "mask_guest_contact"].map((n) => newestFunctionSql(n, BEFORE));

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
const users = [P, A, B, C, D, K, R, E, G, H, I];
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ${users.map((u) => `('${u}')`).join(",")};
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid, helper_id uuid, status text NOT NULL DEFAULT 'open',
  payment_status text, parent_job_id uuid, location text, offered_to_helper_id uuid, direct_offer_status text,
  created_at timestamptz NOT NULL DEFAULT now() - interval '2 days', is_seed boolean NOT NULL DEFAULT false,
  credential_tier integer NOT NULL DEFAULT 0, date_needed date, date_window_end date, start_time time, expires_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text NOT NULL DEFAULT 'active',
  auto_suspended_until timestamptz, under_13_blocked_at timestamptz, cred_tier integer NOT NULL DEFAULT 0);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, sender_id uuid, receiver_id uuid,
  content text, is_system boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid NOT NULL, job_id uuid, title text NOT NULL,
  message text NOT NULL, type text NOT NULL DEFAULT 'info', link text);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY);
GRANT SELECT ON public.jobs TO authenticated;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = auth.uid() AND ban_status <> 'active') $f$;
CREATE FUNCTION public.are_users_blocked(_user_a uuid, _user_b uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.user_blocks WHERE (blocker_id = _user_a AND blocked_id = _user_b) OR (blocker_id = _user_b AND blocked_id = _user_a)) $f$;
-- Stand-ins for the apply gate's helpers (each the shape of its live one): the Early Access window is the last hour,
-- seed jobs are hidden from real members, the credential tier is a profile number, the cutoff is the start in Louisiana.
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql STABLE AS $f$ SELECT now() - interval '1 hour' $f$;
CREATE FUNCTION public.seed_hidden_for(uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;
CREATE FUNCTION public.get_user_credential_tier(p uuid) RETURNS integer LANGUAGE sql STABLE AS $f$ SELECT cred_tier FROM public.profiles WHERE user_id = p $f$;
CREATE FUNCTION public.job_offer_cutoff(d date, t time) RETURNS timestamptz LANGUAGE sql STABLE AS
  $f$ SELECT (d + COALESCE(t, time '23:59')) AT TIME ZONE 'America/Chicago' $f$;
CREATE FUNCTION public.member_display_name(p_full_name text, p_fallback text) RETURNS text LANGUAGE sql IMMUTABLE AS
  $f$ SELECT coalesce(nullif(split_part(btrim(p_full_name), ' ', 1), '') || coalesce(' ' || left(nullif(split_part(btrim(p_full_name), ' ', 2), ''), 1) || '.', ''), p_fallback) $f$;
CREATE FUNCTION public.job_messaging_closes_at(uuid) RETURNS timestamptz LANGUAGE sql STABLE AS $f$ SELECT NULL::timestamptz $f$;
INSERT INTO public.profiles (user_id, full_name) VALUES ('${P}', 'Dana Poster'), ('${A}', 'Eli Helpr'), ('${B}', 'Sam Stranger'),
  ('${C}', 'Cora Lee'), ('${D}', 'Dee Nope'), ('${K}', 'Kay Blocked'), ('${R}', 'Rae Many'), ('${E}', 'Ed Again'),
  ('${G}', 'Gus Blocked'), ('${H}', 'Hal Banned'), ('${I}', 'Ida Banned');
INSERT INTO public.user_blocks VALUES ('${P}', '${K}');
INSERT INTO public.ban_settlement_queue VALUES ('${B}', 'open');
${regTable}
${regSeed}
${real.map((r) => r.sql).join("\n")}
CREATE TRIGGER trg_notifications_reminder_choice BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notifications_reminder_choice();
`);
console.log(`real chain: ${real.map((r) => `${r.sql.match(/FUNCTION public\.(\w+)/)[1]}@${r.file.slice(0, 14)}`).join(", ")}`);
// 1 open + paid (the visits)   2 accepted (not open)   3 open, unpaid draft   4 open + paid (the daily cap)   5 open + paid (reminders)
await db.exec(`
INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, location) VALUES
  ('${J(1)}', 'Fix the fence', '${P}', NULL, 'open', 'escrow', '${STREET}'),
  ('${J(2)}', 'Hang shelves', '${P}', '${B}', 'accepted', 'escrow', '9 Oak Ave'),
  ('${J(3)}', 'Paint the porch', '${P}', NULL, 'open', 'pending', '9 Oak Ave'),
  ('${J(5)}', 'Clean the gutters', '${P}', NULL, 'open', 'held', '77 Pine Rd'),
  ('${J(13)}', 'Move a couch', '${P}', NULL, 'open', 'escrow', '1 Elm St'),
  ('${J(14)}', 'Trim the hedge', '${P}', NULL, 'open', 'escrow', '2 Elm St'),
  ('${J(15)}', 'Wash windows', '${P}', NULL, 'open', 'escrow', '3 Elm St'),
  ('${J(16)}', 'Patch drywall', '${P}', NULL, 'open', 'escrow', '4 Elm St');
-- The apply gate's cases: a pending direct offer to someone else, Early Access, a credential tier, a seed job, a poster
-- under ban-settlement review, a start already passed, an expired post.
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location, offered_to_helper_id, direct_offer_status) VALUES
  ('${J(6)}', 'Offered job', '${P}', 'open', 'escrow', 'x', '${C}', 'pending');
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location, created_at) VALUES
  ('${J(7)}', 'New job', '${P}', 'open', 'escrow', 'x', now());
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location, credential_tier) VALUES
  ('${J(8)}', 'Licensed job', '${P}', 'open', 'escrow', 'x', 2);
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location, is_seed) VALUES
  ('${J(9)}', 'Seed job', '${P}', 'open', 'escrow', 'x', true);
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location) VALUES
  ('${J(10)}', 'Under review', '${B}', 'open', 'escrow', 'x');
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location, date_needed) VALUES
  ('${J(11)}', 'Started job', '${P}', 'open', 'escrow', 'x', CURRENT_DATE - 2);
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location, expires_at) VALUES
  ('${J(12)}', 'Expired job', '${P}', 'open', 'escrow', 'x', now() - interval '1 hour');
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, location)
  SELECT ('b0000000-0000-4000-8000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'Cap job ' || g, '${P}', 'open', 'escrow', 'x' FROM generate_series(1, 11) g;
`);
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(core); await db.exec(msg); } // replay-safe: applied 3x

const as = async (uid, sql, args, role = "authenticated") => {
  try {
    await db.exec(`SET request.jwt.claim.sub = '${uid ?? ""}'; SET ROLE ${role};`);
    const out = await db.query(sql, args);
    return { ok: true, rows: out.rows };
  } catch (e) {
    return { ok: false, err: String(e.message).split("\n")[0] };
  } finally {
    await db.exec("RESET ROLE; RESET request.jwt.claim.sub;");
  }
};
// Central-time "YYYY-MM-DD HH:MM", n hours from now, rounded to the minute.
const local = async (hours) => (await q(`SELECT to_char((now() + make_interval(mins => $1)) AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD HH24:MI') AS l`, [Math.round(hours * 60)]))[0].l;
const ask = (uid, job, slots, note = null) => as(uid, `SELECT public.request_job_visit($1, $2::text[], $3) AS r`, [job, slots, note]);
const answer = (uid, id, action, time = null) => as(uid, `SELECT public.answer_job_visit($1, $2, $3) AS r`, [id, action, time]);
const visits = async (uid, job) => { const r = await as(uid, `SELECT public.get_job_visits($1) AS v`, [job]); return r.ok ? r.rows[0].v : r; };
const notes = (uid) => q(`SELECT title, message, type, link FROM public.notifications WHERE user_id = $1 ORDER BY id`, [uid]);
const canSend = async (from, job, to) => { const r = await as(from, `SELECT public.can_send_message_to_in_job($1, $2) AS ok`, [job, to]); return r.ok ? r.rows[0].ok : r.err; };
const refused = (r, re) => !r.ok && re.test(r.err);

const s1 = await local(26), s2 = await local(50), s3 = await local(74);

// ── Asking ──
const anon = await as(null, `SELECT public.request_job_visit('${J(1)}', ARRAY['${s1}'], NULL)`, [], "anon");
check("anon cannot ask for a visit at all", refused(anon, /permission denied|not_authenticated/), anon.err ?? "ran");
const own = await ask(P, J(1), [s1]);
check("the poster cannot ask to visit their own job", refused(own, /visit_own_job/), own.err ?? "ran");
check("a job that is not open (booked) is refused", refused(await ask(A, J(2), [s1]), /visit_job_not_open/));
check("an unpaid draft is refused", refused(await ask(A, J(3), [s1]), /visit_job_not_open/));
check("no times is refused", refused(await ask(A, J(1), []), /visit_slots_invalid/));
check("4 times is refused (1 to 3)", refused(await ask(A, J(1), [s1, s2, s3, await local(98)]), /visit_slots_invalid/));
check("the same time twice is refused", refused(await ask(A, J(1), [s1, s1]), /visit_slots_invalid/));
check("a time under an hour away is refused", refused(await ask(A, J(1), [await local(0.5)]), /visit_time_too_soon/));
check("a time over 30 days out is refused", refused(await ask(A, J(1), [await local(24 * 31)]), /visit_time_too_far/));
check("a time that is not a time is refused", refused(await ask(A, J(1), ["next tuesday"]), /visit_time_invalid/));
check("a note over 300 characters is refused", refused(await ask(A, J(1), [s1], "x".repeat(301)), /visit_note_too_long/));
check("a member the poster blocked is refused", refused(await ask(K, J(1), [s1]), /users_blocked/));
await db.exec(`UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${B}'`);
check("a banned member is refused", refused(await ask(B, J(1), [s1]), /account_restricted/));
await db.exec(`UPDATE public.profiles SET ban_status = 'active' WHERE user_id = '${B}'`);
// Only where an application would be taken (the apply gate's own cases).
check("a job offered directly to another Helpr is refused", refused(await ask(A, J(6), [s1]), /visit_job_not_open/));
const offered = await ask(C, J(6), [s1]);
check("...but the Helpr it was offered to may ask", offered.ok, offered.err ?? "");
// Clear that ask (setup, as the superuser) so the counts below are about job 1 alone.
await db.exec(`DELETE FROM public.job_visits WHERE job_id = '${J(6)}'; DELETE FROM public.notifications WHERE job_id = '${J(6)}'`);
check("a job in its Early Access window is refused", refused(await ask(A, J(7), [s1]), /visit_early_access/));
check("a job above the Helpr's credential tier is refused", refused(await ask(A, J(8), [s1]), /visit_job_not_open/));
check("a seed job is refused to a real member", refused(await ask(A, J(9), [s1]), /visit_job_not_open/));
check("a poster under ban-settlement review takes no visits", refused(await ask(A, J(10), [s1]), /visit_job_not_open/));
check("a job whose start has passed is refused", refused(await ask(A, J(11), [s1]), /visit_job_not_open/));
check("an expired post is refused", refused(await ask(A, J(12), [s1]), /visit_job_not_open/));

const a1 = await ask(A, J(1), [s2, s1], "I want to measure the fence first");
check("a Helpr asks to see an open, paid job with 2 times and a note", a1.ok && a1.rows[0].r?.status === "requested", a1.err ?? JSON.stringify(a1.rows?.[0]));
const visitA = a1.ok ? a1.rows[0].r.visit_id : null;
const pNotes = await notes(P);
check("the poster gets a 'Visit request' job notice (push + email category), linked to the job page",
  pNotes.length === 1 && pNotes[0].title === "Visit request" && pNotes[0].type === "job_updates" && pNotes[0].link === `/jobs/${J(1)}`
    && /^Eli wants to see "Fix the fence" before quoting\./.test(pNotes[0].message), JSON.stringify(pNotes));
check("the Helpr's note is never in the notice (Q223)", !pNotes.some((n) => n.message.includes("measure")));
check("asking twice on one job is refused", refused(await ask(A, J(1), [s3]), /visit_already_asked/));

// ── Who can read ──
const rlsA = await as(A, `SELECT count(*)::int n FROM public.job_visits`);
const rlsP = await as(P, `SELECT count(*)::int n FROM public.job_visits`);
const rlsB = await as(B, `SELECT count(*)::int n FROM public.job_visits`);
check("RLS: the Helpr reads their visit", rlsA.ok && rlsA.rows[0].n === 1, JSON.stringify(rlsA));
check("RLS: the poster reads the visit on their job", rlsP.ok && rlsP.rows[0].n === 1, JSON.stringify(rlsP));
check("RLS: a stranger reads nothing", rlsB.ok && rlsB.rows[0].n === 0, JSON.stringify(rlsB));
const rlsAnon = await as(null, `SELECT count(*) FROM public.job_visits`, [], "anon");
check("anon cannot read the table", refused(rlsAnon, /permission denied/), rlsAnon.err ?? "ran");
const write = await as(A, `UPDATE public.job_visits SET status = 'accepted'`);
check("nobody writes from the client (no UPDATE grant)", refused(write, /permission denied/), write.err ?? "ran");
const vA = await visits(A, J(1));
check("the read: the Helpr sees their own request, times sorted, with labels", Array.isArray(vA) && vA.length === 1 && vA[0].status === "requested"
  && vA[0].slots.length === 2 && vA[0].slots[0].local === s1 && / at /.test(vA[0].slots[0].label), JSON.stringify(vA));
check("PRIVACY: no street address before the visit is accepted", Array.isArray(vA) && vA[0]?.address === null, JSON.stringify(vA?.[0]?.address));
const vB = await visits(B, J(1));
check("the read: a stranger sees no visits", Array.isArray(vB) && vB.length === 0, JSON.stringify(vB));

// ── Messaging before an accept ──
check("MESSAGING: before an accept the Helpr cannot message the poster", (await canSend(A, J(1), P)) === false);
check("MESSAGING: before an accept the poster cannot message the Helpr", (await canSend(P, J(1), A)) === false);

// ── Answering ──
check("a stranger cannot answer the visit (and learns nothing)", refused(await answer(B, visitA, "accept", s1), /visit_not_found/));
check("the Helpr cannot accept their own request", refused(await answer(A, visitA, "accept", s1), /visit_not_your_turn/));
check("the poster cannot accept a time the Helpr did not offer", refused(await answer(P, visitA, "accept", s3), /visit_time_not_offered/));
const acc = await answer(P, visitA, "accept", s1);
check("the poster accepts one of the times", acc.ok && acc.rows[0].r?.status === "accepted", acc.err ?? JSON.stringify(acc.rows?.[0]));
const aNotes = await notes(A);
check("the Helpr gets 'Visit confirmed' with the day, linked to the job page",
  aNotes.at(-1)?.title === "Visit confirmed" && aNotes.at(-1)?.type === "job_updates" && /^Dana said yes: see "Fix the fence" on .+ at .+\. The address is on the job page\.$/.test(aNotes.at(-1)?.message ?? ""),
  JSON.stringify(aNotes.at(-1)));
const vA2 = await visits(A, J(1));
check("PRIVACY: once accepted, the Helpr sees the street address", vA2?.[0]?.address === STREET && !!vA2?.[0]?.visit_label, JSON.stringify(vA2?.[0]));
check("the poster sees the accepted visit too", (await visits(P, J(1)))?.[0]?.status === "accepted");
check("answering again is refused (already answered)", refused(await answer(P, visitA, "decline"), /visit_not_your_turn/));

// ── Messaging after the accept ──
check("MESSAGING: the Helpr can message the poster about the job", (await canSend(A, J(1), P)) === true);
check("MESSAGING: the poster can message the Helpr", (await canSend(P, J(1), A)) === true);
check("MESSAGING: a stranger still cannot", (await canSend(B, J(1), P)) === false);
const chatOpen = await as(A, `SELECT public.job_visit_chat_open($1) AS o`, [J(1)]);
check("job_visit_chat_open says yes to the Helpr with the accepted visit", chatOpen.ok && chatOpen.rows[0].o === true, JSON.stringify(chatOpen));
const chatB = await as(B, `SELECT public.job_visit_chat_open($1) AS o`, [J(1)]);
check("job_visit_chat_open says no to anyone else", chatB.ok && chatB.rows[0].o === false, JSON.stringify(chatB));

// ── Suggest another time, accepted by the Helpr ──
const c1 = await ask(C, J(1), [s1]);
const visitC = c1.ok ? c1.rows[0].r.visit_id : null;
const sug = await answer(P, visitC, "suggest", s3);
check("the poster suggests another time", sug.ok && sug.rows[0].r?.status === "suggested", sug.err ?? "");
check("the Helpr is told the suggested time", (await notes(C)).at(-1)?.title === "New visit time suggested");
check("the poster cannot accept their own suggestion", refused(await answer(P, visitC, "accept", s3), /visit_not_your_turn/));
check("MESSAGING: a suggested (not accepted) visit does not open messaging", (await canSend(C, J(1), P)) === false);
const cAcc = await answer(C, visitC, "accept");
check("the Helpr accepts the suggested time", cAcc.ok && cAcc.rows[0].r?.status === "accepted", cAcc.err ?? "");
check("the poster is told 'Visit confirmed'", (await notes(P)).at(-1)?.title === "Visit confirmed" && /^Cora will come see "Fix the fence" on /.test((await notes(P)).at(-1)?.message ?? ""));

// ── Decline ──
const d1 = await ask(D, J(1), [s2]);
const visitD = d1.ok ? d1.rows[0].r.visit_id : null;
const dec = await answer(P, visitD, "decline");
check("the poster declines a request", dec.ok && dec.rows[0].r?.status === "declined", dec.err ?? "");
check("the Helpr is told, and that they can still apply", (await notes(D)).at(-1)?.title === "Visit request declined" && /still apply or quote/.test((await notes(D)).at(-1)?.message ?? ""));
check("PRIVACY: a declined visit never shows the address", (await visits(D, J(1)))?.[0]?.address === null);

// ── Cancel ──
const can = await as(A, `SELECT public.cancel_job_visit($1) AS r`, [visitA]);
check("the Helpr cancels their accepted visit", can.ok && can.rows[0].r?.status === "cancelled", can.err ?? "");
check("the poster is told 'Visit cancelled'", (await notes(P)).at(-1)?.title === "Visit cancelled");
check("MESSAGING: a cancelled visit closes messaging again", (await canSend(A, J(1), P)) === false);
check("PRIVACY: a cancelled visit hides the address again", (await visits(A, J(1)))?.[0]?.address === null);
check("a stranger cannot cancel someone's visit", refused(await as(B, `SELECT public.cancel_job_visit($1)`, [visitC]), /visit_not_found/));

// ── Reminders: 2 hours before, both sides, switchable ──
const e1 = await ask(A, J(5), [await local(3)]);
const visitE = e1.ok ? e1.rows[0].r.visit_id : null;
await answer(P, visitE, "accept", (await visits(A, J(5)))?.[0]?.slots?.[0]?.local ?? null);
const at = (await q(`SELECT visit_at FROM public.job_visits WHERE id = $1`, [visitE]))[0]?.visit_at;
const sweep = async (offsetMin) => (await q(`SELECT public.sweep_job_visit_reminders($1::timestamptz - make_interval(mins => $2)) AS n`, [at, offsetMin]))[0].n;
check("no reminder 3 hours before", (await sweep(180)) === 0);
await db.exec(`INSERT INTO public.notification_preferences (user_id, remind_job_visit) VALUES ('${A}', false) ON CONFLICT (user_id) DO UPDATE SET remind_job_visit = false`);
const sent = await sweep(115);
const remA = (await notes(A)).filter((n) => n.title === "Visit in 2 hours");
const remP = (await notes(P)).filter((n) => n.title === "Visit in 2 hours");
check("2 hours before: the poster is reminded", remP.length === 1 && /^Eli comes to see "Clean the gutters" today at /.test(remP[0].message), JSON.stringify(remP));
check("a member who turned the Job visit reminder off is not (per-type opt-out)", remA.length === 0, JSON.stringify(remA));
check("the sweep claimed both sends", sent === 2, String(sent));
check("never twice: a second sweep sends nothing", (await sweep(110)) === 0);
await db.exec(`UPDATE public.notification_preferences SET remind_job_visit = true WHERE user_id = '${A}'`);
const kind = (await q(`SELECT * FROM public.job_reminder_kind('job_updates', 'Visit in 2 hours', 'x')`))[0];
check("the reminder is a switchable job reminder, ON by default", kind?.kind === "job_visit" && kind?.always_on === false && kind?.pref_column === "remind_job_visit", JSON.stringify(kind));
const prefDefault = (await q(`SELECT column_default FROM information_schema.columns WHERE table_name = 'notification_preferences' AND column_name = 'remind_job_visit'`))[0];
check("the switch defaults to on", prefDefault?.column_default === "true", JSON.stringify(prefDefault));

// ── The job leaves 'open' ──
const f1 = await ask(D, J(1), [s1]);
const visitF = f1.ok ? f1.rows[0].r.visit_id : null;
await answer(P, visitF, "accept", s1);
await db.exec(`UPDATE public.jobs SET status = 'cancelled' WHERE id = '${J(1)}'`);
const left = await q(`SELECT status FROM public.job_visits WHERE job_id = $1 AND status IN ('requested','suggested','accepted')`, [J(1)]);
check("the job cancelled: every active visit is closed", left.length === 0, JSON.stringify(left));
check("the Helpr with a visit still ahead is told 'Visit called off'", (await notes(D)).at(-1)?.title === "Visit called off");
check("MESSAGING: closed with the job", (await canSend(C, J(1), P)) === false);

// ── The daily cap ──
let capErr = "";
for (let g = 1; g <= 11; g++) {
  const r = await ask(R, `b0000000-0000-4000-8000-0000000001${String(g).padStart(2, "0")}`, [s1]);
  if (!r.ok) { capErr = `${g}: ${r.err}`; break; }
}
check("at most 10 asks a day per Helpr (the 11th is refused)", /^11: .*visit_too_many/.test(capErr), capErr);

// ── Two asks per job, ever ──
const e13a = await ask(E, J(13), [s1]);
await answer(P, e13a.ok ? e13a.rows[0].r.visit_id : null, "decline");
const e13b = await ask(E, J(13), [s2]);
check("after a no, the Helpr may ask once more", e13b.ok, e13b.err ?? "");
await as(E, `SELECT public.cancel_job_visit($1)`, [e13b.ok ? e13b.rows[0].r.visit_id : null]);
check("a third ask on the same job is refused", refused(await ask(E, J(13), [s3]), /visit_asked_twice/));

// ── A block ends the visit ──
const g1 = await ask(G, J(14), [s1]);
await answer(P, g1.ok ? g1.rows[0].r.visit_id : null, "accept", s1);
check("before the block the Helpr sees the address", (await visits(G, J(14)))?.[0]?.address === "2 Elm St");
await db.exec(`INSERT INTO public.user_blocks VALUES ('${P}', '${G}')`);
const gAfter = (await q(`SELECT status FROM public.job_visits WHERE helper_id = $1`, [G]))[0]?.status;
check("BLOCK: blocking the Helpr closes the accepted visit", gAfter === "closed", String(gAfter));
check("BLOCK: and the address is gone", (await visits(G, J(14)))?.[0]?.address === null);
check("BLOCK: the blocked Helpr is not told", !(await notes(G)).some((n) => /block/i.test(n.message) || n.title === "Visit called off"));

// ── A ban stops the address and the accept ──
const h1 = await ask(H, J(15), [s1]);
await answer(P, h1.ok ? h1.rows[0].r.visit_id : null, "accept", s1);
await db.exec(`UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${H}'`);
check("BAN: a Helpr banned after the accept no longer gets the address", (await visits(H, J(15)))?.[0]?.address === null, JSON.stringify((await visits(H, J(15)))?.[0]?.address));
const i1 = await ask(I, J(16), [s1], "call me at 337-555-1234 to plan");
check("NOTE: the poster sees the Helpr's phone number masked", /\[phone hidden\]/.test((await visits(P, J(16)))?.[0]?.note ?? "") && !/555-1234/.test((await visits(P, J(16)))?.[0]?.note ?? ""), (await visits(P, J(16)))?.[0]?.note);
check("NOTE: the Helpr sees their own note as written", /337-555-1234/.test((await visits(I, J(16)))?.[0]?.note ?? ""));
await db.exec(`UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${I}'`);
check("BAN: the poster cannot accept a Helpr banned since asking", refused(await answer(P, i1.ok ? i1.rows[0].r.visit_id : null, "accept", s1), /visit_unavailable/));

// ── Email + grants ──
const titles = ["Visit request", "Visit confirmed", "New visit time suggested", "Visit request declined", "Visit time declined", "Visit cancelled", "Visit called off", "Visit in 2 hours"];
const mailed = await q(`SELECT t, public.jobs_notice_email_type('job_updates', t) AS e FROM unnest($1::text[]) t`, [titles]);
check("every visit notice is emailed under Job updates", mailed.every((m) => m.e === "job_updates"), JSON.stringify(mailed.filter((m) => m.e !== "job_updates")));
const acl = await q(`SELECT proname, coalesce(proacl::text, '') a FROM pg_proc WHERE proname IN ('request_job_visit','answer_job_visit','cancel_job_visit','get_job_visits','job_visit_chat_open','sweep_job_visit_reminders')`);
check("the client RPCs: EXECUTE for signed-in members, never anon", acl.filter((r) => r.proname !== "sweep_job_visit_reminders").length === 5
  && acl.filter((r) => r.proname !== "sweep_job_visit_reminders").every((r) => /authenticated=X/.test(r.a) && !/anon=X|(^|[{,])=X/.test(r.a)), JSON.stringify(acl));
check("the reminder sweep: service_role only", acl.some((r) => r.proname === "sweep_job_visit_reminders" && /service_role=X/.test(r.a) && !/authenticated=X|anon=X/.test(r.a)));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);

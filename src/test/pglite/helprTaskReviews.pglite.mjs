#!/usr/bin/env node
/**
 * PGlite proof for *_helpr_task_reviews.sql (DEC-207, small call S9's second half: "Delivery Helprs can be reviewed
 * after 'I got it'").
 *
 *   node src/test/pglite/helprTaskReviews.pglite.mjs                         # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/helprTaskReviews.pglite.mjs      # RED: before it (no review at all)
 *   MUTANT=customer|window|blind|blocked node src/test/pglite/helprTaskReviews.pglite.mjs   # each must FAIL
 *
 * Checks: only the task's customer (the buyer) may review its Helpr, only once the task is confirmed, only within 14
 * days, never across a block, once; stars, comment length and contact details are refused as declutter_leave_review
 * refuses them; the table has no client privilege; the review counts in get_public_profile_stats only once it is public
 * (14 days after "I got it", the Declutter review's blind rule) and never when removed, seed or from a test member.
 *
 * Real: the migration's three functions and table, are_users_blocked (newest definition). Stubbed (said in the SQL
 * below): is_server_context, is_caller_banned (a table of banned uids), contact_leak_reason (any digit run of 7+),
 * require_feature, helpr_task_source_require_feature, is_test_member, profile_review_same_person,
 * seed_hidden_from_caller, declutter_full_refund_cents. get_public_profile_stats's job and Declutter-sale arms read
 * empty tables here (their rules have their own proofs).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, as, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_helpr_task_reviews.sql"));
if (!FILE) throw new Error("migration *_helpr_task_reviews.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANTS = {
  // The seller (pickup contact) may review the Helpr too.
  customer: ["       AND t.customer_id = v_uid\n", "       AND v_uid IN (t.customer_id, t.pickup_contact_id)\n"],
  // The review window never closes.
  window: ["  IF t.confirmed_at <= now() - interval '14 days' THEN\n    RAISE EXCEPTION 'review_window_closed'", "  IF false THEN\n    RAISE EXCEPTION 'review_window_closed'"],
  // A fresh review counts in the public rating at once (no blind period).
  blind: ["      AND ht.confirmed_at <= now() - interval '14 days'\n", "\n"],
  // A blocked pair can still review.
  blocked: ["     OR COALESCE(public.are_users_blocked(v_uid, t.helpr_id), true) THEN", "     OR false THEN"],
};
const MUTANT = process.env.MUTANT;
if (MUTANT) {
  const [find, repl] = MUTANTS[MUTANT] ?? [];
  if (!find || !FIX.includes(find)) throw new Error(`mutant ${MUTANT}: text not found in the migration`);
  FIX = FIX.replace(find, repl);
  console.log(`MUTANT=${MUTANT}: expect FAILs`);
}
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { check, failures } = checker();

const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "b0000000-0000-4000-8000-000000000002";
const HELPR = "b0000000-0000-4000-8000-000000000003";
const STRANGER = "b0000000-0000-4000-8000-000000000004";
const BUYER2 = "b0000000-0000-4000-8000-000000000005";
const TESTER = "b0000000-0000-4000-8000-000000000006";
const HELPR2 = "b0000000-0000-4000-8000-000000000007";
const T = (n) => `c0000000-0000-4000-8000-00000000000${n}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
INSERT INTO auth.users VALUES ('${BUYER}'), ('${SELLER}'), ('${HELPR}'), ('${STRANGER}'), ('${BUYER2}'), ('${TESTER}'), ('${HELPR2}');

CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text NOT NULL DEFAULT 'declutter_delivery', status text NOT NULL,
  customer_id uuid, pickup_contact_id uuid, helpr_id uuid, confirmed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.banned (user_id uuid);
-- Stubs, said so.
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_user NOT IN ('authenticated', 'anon') AND auth.uid() IS NULL $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.banned WHERE user_id = auth.uid()) $$;
CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN t ~ '[0-9]{7,}' THEN 'phone' END $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_source_require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_from_caller() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_full_refund_cents(o uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
GRANT ALL ON TABLE public.helpr_tasks, public.user_blocks, public.banned TO service_role;

-- What get_public_profile_stats reads (empty except profiles; the other arms have their own proofs).
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, status public.job_status, customer_id uuid, helper_id uuid, is_seed boolean DEFAULT false,
  is_group_job boolean DEFAULT false, date_needed date, start_time time, helper_arrived_at timestamptz, revision_count int,
  cancelled_by uuid, cancellation_reason text, payment_status text, updated_at timestamptz, created_at timestamptz);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_arrived_at timestamptz, status text);
CREATE TABLE public.helper_credentials (user_id uuid, status text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, id uuid DEFAULT gen_random_uuid(), email_verified boolean DEFAULT true,
  ban_status text, is_seed boolean DEFAULT false, idv_status text, stripe_account_id text, background_check_status text);
CREATE TABLE public.reviews (rating int, reviewer_id uuid, reviewee_id uuid, job_id uuid, status text, feedback_visible_at timestamptz);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, handed_over_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_id uuid, reviewee_id uuid,
  stars smallint, removed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, refund_cents int);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, refund_id uuid);
INSERT INTO public.profiles (user_id) VALUES ('${HELPR}'), ('${HELPR2}');
`);
await db.exec(newestFunctionSql("are_users_blocked", VERSION).sql);
if (skip) {
  await db.exec(newestFunctionSql("get_public_profile_stats", VERSION).sql);
} else {
  for (let i = 0; i < (MUTANT ? 1 : 3); i++) await db.exec(FIX);
  check(MUTANT ? "applies (mutant)" : "applies 3x (replay-safe)", true);
}

await db.exec(`
  INSERT INTO public.helpr_tasks (id, status, customer_id, pickup_contact_id, helpr_id, confirmed_at, is_seed) VALUES
    ('${T(1)}', 'confirmed', '${BUYER}', '${SELLER}', '${HELPR}', now() - interval '1 hour', false),
    ('${T(2)}', 'delivered', '${BUYER}', '${SELLER}', '${HELPR}', NULL, false),
    ('${T(3)}', 'confirmed', '${BUYER}', '${SELLER}', '${HELPR}', now() - interval '15 days', false),
    ('${T(4)}', 'confirmed', '${BUYER2}', '${SELLER}', '${HELPR}', now() - interval '2 hours', false),
    ('${T(5)}', 'confirmed', '${BUYER}', '${SELLER}', '${HELPR2}', now() - interval '20 days', false),
    ('${T(6)}', 'confirmed', '${BUYER}', '${SELLER}', '${HELPR2}', now() - interval '20 days', true),
    ('${T(7)}', 'confirmed', '${TESTER}', '${SELLER}', '${HELPR2}', now() - interval '20 days', false),
    ('${T(8)}', 'confirmed', '${BUYER2}', '${SELLER}', '${HELPR2}', now() - interval '20 days', false),
    ('${T(9)}', 'confirmed', '${BUYER2}', '${SELLER}', '${HELPR2}', now() - interval '3 days', false);
  INSERT INTO public.user_blocks VALUES ('${HELPR}', '${BUYER2}');`);

const one = async (uid, sql) => {
  const r = await as(db, uid ? "authenticated" : "anon", uid, sql);
  return r.ok ? { ok: true, v: Object.values(r.rows[0] ?? {})[0] } : r;
};
const open = (uid, task) => one(uid, `SELECT public.helpr_task_review_open(${task === null ? "NULL" : `'${task}'`}) v`);
const leave = (uid, task, stars, comment = null) =>
  one(uid, `SELECT public.helpr_task_leave_review('${task}', ${stars}, ${comment === null ? "NULL" : `'${comment.replace(/'/g, "''")}'`}) v`);
const err = (r, code) => !r.ok && new RegExp(`\\b${code}\\b`).test(r.err);

check("DEC-207: the buyer may review the delivery Helpr after \"I got it\"", (await open(BUYER, T(1))).v === true, JSON.stringify(await open(BUYER, T(1))));
check("the seller (pickup contact) may not", (await open(SELLER, T(1))).v === false);
check("the Helpr may not review themself", (await open(HELPR, T(1))).v === false);
check("a stranger may not", (await open(STRANGER, T(1))).v === false);
check("a NULL task is exactly false", (await open(BUYER, null)).v === false);
check("not before the task is confirmed", (await open(BUYER, T(2))).v === false);
check("not 14 days after \"I got it\"", (await open(BUYER, T(3))).v === false);
check("not across a block", (await open(BUYER2, T(4))).v === false);

check("the seller's write is refused as not found", err(await leave(SELLER, T(1), 5), "task_not_found"));
check("a stranger's write is refused as not found", err(await leave(STRANGER, T(1), 5), "task_not_found"));
check("a write before the task is confirmed is refused", err(await leave(BUYER, T(2), 5), "not_handed_over"));
check("a write 14 days after \"I got it\" is refused", err(await leave(BUYER, T(3), 5), "review_window_closed"));
check("a blocked pair's write is refused as not found", err(await leave(BUYER2, T(4), 5), "task_not_found"));
check("0 stars is refused", err(await leave(BUYER, T(1), 0), "invalid_stars"));
check("6 stars is refused", err(await leave(BUYER, T(1), 6), "invalid_stars"));
check("a 1,001-character comment is refused", err(await leave(BUYER, T(1), 4, "x".repeat(1001)), "comment_too_long"));
check("a phone number in the comment is refused", err(await leave(BUYER, T(1), 4, "call me 3375551234"), "review_contact_info"));
await db.exec(`INSERT INTO public.banned VALUES ('${BUYER}')`);
check("a restricted account's write is refused", err(await leave(BUYER, T(1), 4), "account_restricted"));
await db.exec(`DELETE FROM public.banned`);
const anon = await as(db, "anon", null, `SELECT public.helpr_task_leave_review('${T(1)}', 5, NULL)`);
check("anon cannot call the write", !anon.ok && /permission denied/.test(anon.err), anon.err);

const sent = await leave(BUYER, T(1), 4, "  On time and careful with the dresser.  ");
check("the buyer's 4-star review is saved", sent.ok && typeof sent.v === "string", JSON.stringify(sent));
check("then the review is no longer open", (await open(BUYER, T(1))).v === false);
check("a second review on the same delivery is refused", err(await leave(BUYER, T(1), 5), "already_reviewed"));
const row = await as(db, "postgres", null, `SELECT reviewer_id, reviewee_id, stars, comment, is_seed FROM public.helpr_task_reviews WHERE task_id = '${T(1)}'`);
const r0 = row.ok ? row.rows[0] : null;
check("the row names the buyer, the Helpr, the stars and the trimmed comment", r0 && r0.reviewer_id === BUYER && r0.reviewee_id === HELPR
  && r0.stars === 4 && r0.comment === "On time and careful with the dresser." && r0.is_seed === false, JSON.stringify(row));
const sel = await as(db, "authenticated", BUYER, `SELECT * FROM public.helpr_task_reviews`);
check("members cannot read the table directly (no client privilege)", !sel.ok && /permission denied/.test(sel.err), sel.err);

const stats = async (who) => {
  const r = await as(db, "authenticated", STRANGER, `SELECT review_count, avg_rating FROM public.get_public_profile_stats(ARRAY['${who}']::uuid[])`);
  return r.ok ? r.rows[0] : { err: r.err };
};
const h1 = await stats(HELPR);
check("a fresh review stays out of the public rating (blind for 14 days)", h1 && h1.review_count === 0, JSON.stringify(h1));
// Reviews written inside their window on deliveries now 20 days old (service role: the window has since closed).
await as(db, "postgres", null, `INSERT INTO public.helpr_task_reviews (task_id, reviewer_id, reviewee_id, stars) VALUES
  ('${T(5)}', '${BUYER}', '${HELPR2}', 5), ('${T(6)}', '${BUYER}', '${HELPR2}', 1), ('${T(7)}', '${TESTER}', '${HELPR2}', 1),
  ('${T(8)}', '${BUYER2}', '${HELPR2}', 3), ('${T(9)}', '${BUYER2}', '${HELPR2}', 1)`);
await as(db, "postgres", null, `UPDATE public.helpr_task_reviews SET removed_at = now() WHERE task_id = '${T(8)}'`);
const seedRow = await as(db, "postgres", null, `SELECT is_seed FROM public.helpr_task_reviews WHERE task_id = '${T(6)}'`);
check("a review on a seed task is seed at birth", seedRow.ok && seedRow.rows[0]?.is_seed === true, JSON.stringify(seedRow));
const h2 = await stats(HELPR2);
check("DEC-207: a public review counts in the Helpr's star rating; seed, test, removed and still-blind ones do not",
  h2 && h2.review_count === 1 && Number(h2.avg_rating) === 5, JSON.stringify(h2));

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");

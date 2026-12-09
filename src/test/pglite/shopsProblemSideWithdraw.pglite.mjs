#!/usr/bin/env node
/**
 * PGlite proof for 20261209061500_shops_problem_side_and_withdraw.sql and 20261209091011_shops_no_report_after_withdraw.sql
 * (fix queue 1203, Q1-25: SHO-255 and its review: a report taken back is not sent again, on either report call; a
 * side photo no row holds may be removed by its uploader).
 *
 *   shops_add_problem_side: only the shop of the order, only while a problem is open; a note (1 to 1,000 characters,
 *     no contact details) and an optional photo from the shop's own 'side' folder for THIS order; sent again, it
 *     replaces the earlier side. Admins see it in shops_admin_queue.
 *   shops_withdraw_problem: only the buyer, only their own open report (not the 60-day hold, not a Helpr's answer,
 *     not a Helpr's "can't finish" and not a Helpr's "the shop wasn't there": review, a picked-up task's confirm would
 *     pay the Helpr and finish the order with the admin's problem gone).
 *     It clears the problem and runs the buyer's "I got it" (shops_confirm_pickup, real); a refusal there rolls the
 *     whole withdraw back. A download is cleared and left for its 72-hour sweep. A second tap answers 'already'.
 *   shop_handover_photo_access: the 'side' folder is written by the shop (open problem, own order) and read by the
 *     uploader and admins, never the buyer. The handover and problem folders are unchanged.
 *
 *   node src/test/pglite/shopsProblemSideWithdraw.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsProblemSideWithdraw.pglite.mjs  # RED: the newest CREATEs before it
 *   NEXT_MIGRATION=skip node src/test/pglite/shopsProblemSideWithdraw.pglite.mjs # RED: report, take back, report again
 *
 * Real: every function of both migrations, verbatim, and shops_confirm_pickup (newest CREATE, 20261203155644).
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; is_caller_banned false;
 * has_role reads user_roles; contact_leak_reason flags any 7 digits in a row; shop_local_today is current_date;
 * shop_complete_handover refuses an open problem (problem_open, as the real one does for 'buyer') and otherwise marks
 * the order handed over and records how; helpr_task_customer_confirm records its call; declutter_notify records a
 * notice; feature_enabled_for true; is_test_subject and shop_order_is_service false.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261209061500_shops_problem_side_and_withdraw.sql";
// SHO-255 review: a report taken back is not sent again, and a side photo nobody holds may be removed by its uploader.
const NEXT = process.env.NEXT_MIGRATION_PATH ?? MIG_DIR + "20261209091011_shops_no_report_after_withdraw.sql";
const skip = process.env.NEW_MIGRATION === "skip";
// NEXT_MIGRATION=skip keeps 20261209061500 and loads the report calls as they were before 20261209091011 (red below).
const skipNext = skip || process.env.NEXT_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0e-0255-4000-8000-${String(n).padStart(12, "0")}`;
const [SELLER, BUYER, STRANGER, ADMIN] = [1, 2, 3, 4].map(U);
const [O_OPEN, O_NONE, O_HELD, O_HELPR_ANSWER, O_DIGITAL, O_HELPR_DELIVERY, O_TASK_DELIVERY, O_CANT_FINISH, O_PICKUP_NO_SHOW] =
  [11, 12, 13, 14, 15, 16, 17, 18, 19].map(U);
const O_DL_FRESH = U(20);
// The notes the server writes (helpr_task_cant_finish 20261207114242; shop_delivery_on_task_event 20261106194913).
const CANT_FINISH_NOTE = "The Helpr can''t finish the delivery: it got damaged. The box got crushed.";
const PICKUP_NO_SHOW_NOTE = "The Helpr says the shop wasn''t there for the pickup at 12 Oak St (40 m from the pickup address).";
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE storage.objects (bucket_id text, name text);
CREATE TABLE public.shops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, name text);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.calls (fn text, order_id uuid, how text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text DEFAULT 'accepted',
  ready_date date DEFAULT current_date - 1, items_cents integer DEFAULT 2000, total_cents integer DEFAULT 2000, card_fee_cents integer DEFAULT 90,
  tax_cents integer DEFAULT 0, handover_mode text DEFAULT 'in_person', fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz,
  is_digital boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false, captured_at timestamptz DEFAULT now() - interval '3 days');
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text, problem_photo_path text,
  ready_photo_path text, ready_at timestamptz, shop_confirmed_at timestamptz, held_admin_at timestamptz, confirmed_at timestamptz, confirmed_how text);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text, source_id uuid, pickup_photo_path text, dropoff_photo_path text);
CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, title text, quantity integer DEFAULT 1,
  kind text, at_buyer boolean DEFAULT false);
CREATE TABLE public.shop_item_files (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, file_name text, position integer DEFAULT 0, checked_at timestamptz);
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text, refund_cents integer,
  status text, attempts integer DEFAULT 0, last_error text, created_at timestamptz DEFAULT now(), next_attempt_at timestamptz);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, amount_cents integer, status text, attempts integer DEFAULT 0,
  last_error text, review_reason text, created_at timestamptz DEFAULT now());
CREATE TABLE public.payout_holds (helper_id uuid, reason text);
CREATE TABLE public.payout_payee_waits (payout_kind text, payout_id uuid, category text, first_waiting_at timestamptz);
CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text, order_id uuid,
  given_at timestamptz DEFAULT now(), expires_at timestamptz, removed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = u AND x.role = r::text) $f$;
CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS $f$ SELECT CASE WHEN t ~ '[0-9]{7}' THEN 'A phone number' END $f$;
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql AS 'SELECT current_date';
CREATE FUNCTION public.facilitated_la_sales_cents(y integer) RETURNS bigint LANGUAGE sql AS 'SELECT 0::bigint';
CREATE FUNCTION public.shop_active_strike_count(u uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE TABLE public.notices (user_id uuid, title text);
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, actor uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, title) $f$;
CREATE FUNCTION public.feature_enabled_for(k text) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_order_is_service(o uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.helpr_task_customer_confirm(t uuid) RETURNS jsonb LANGUAGE plpgsql AS $f$
BEGIN
  INSERT INTO public.calls SELECT 'helpr_task_customer_confirm', x.source_id, NULL FROM public.helpr_tasks x WHERE x.id = t;
  RETURN jsonb_build_object('result', 'confirmed');
END $f$;
CREATE FUNCTION public.shop_complete_handover(p_order_id uuid, p_how text) RETURNS jsonb LANGUAGE plpgsql AS $f$
BEGIN
  IF p_how <> 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = p_order_id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  UPDATE public.shop_orders SET status = 'handed_over' WHERE id = p_order_id AND status = 'accepted';
  UPDATE public.shop_handovers SET confirmed_at = now(), confirmed_how = p_how WHERE order_id = p_order_id;
  INSERT INTO public.calls VALUES ('shop_complete_handover', p_order_id, p_how);
  RETURN jsonb_build_object('result', 'handed_over');
END $f$;
${fnFrom("20261203155644_shops_helpr_delivery_pays_the_helpr.sql", "shops_confirm_pickup")}
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.shops (owner_id, name) VALUES ('${SELLER}', 'Bayou Candles');
INSERT INTO public.shop_orders (id, buyer_id, seller_id) VALUES
  ('${O_OPEN}', '${BUYER}', '${SELLER}'), ('${O_NONE}', '${BUYER}', '${SELLER}'), ('${O_HELD}', '${BUYER}', '${SELLER}'),
  ('${O_HELPR_ANSWER}', '${BUYER}', '${SELLER}');
INSERT INTO public.shop_orders (id, buyer_id, seller_id, is_digital) VALUES ('${O_DIGITAL}', '${BUYER}', '${SELLER}', true);
INSERT INTO public.shop_orders (id, buyer_id, seller_id, is_digital, ready_date, captured_at) VALUES
  ('${O_DL_FRESH}', '${BUYER}', '${SELLER}', true, current_date, now() - interval '1 hour');
INSERT INTO public.shop_orders (id, buyer_id, seller_id, fulfillment) VALUES
  ('${O_HELPR_DELIVERY}', '${BUYER}', '${SELLER}', 'helpr_delivers'), ('${O_TASK_DELIVERY}', '${BUYER}', '${SELLER}', 'helpr_delivers'),
  ('${O_CANT_FINISH}', '${BUYER}', '${SELLER}', 'helpr_delivers'), ('${O_PICKUP_NO_SHOW}', '${BUYER}', '${SELLER}', 'helpr_delivers');
INSERT INTO public.helpr_tasks (source_kind, source_id) VALUES ('shop_delivery', '${O_TASK_DELIVERY}'),
  ('shop_delivery', '${O_CANT_FINISH}'), ('shop_delivery', '${O_PICKUP_NO_SHOW}');
INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path, held_admin_at) VALUES
  ('${O_OPEN}', now(), 'Never got it', '${BUYER}/shops/problem/${O_OPEN}/a.jpg', NULL),
  ('${O_NONE}', NULL, NULL, NULL, NULL),
  ('${O_HELD}', now(), 'Nobody has said anything about this handover for 60 days, so the money is still held.', NULL, now()),
  ('${O_HELPR_ANSWER}', now(), 'The Helpr answers the shop''s "didn''t come" report: I was there', NULL, NULL),
  ('${O_DIGITAL}', now(), 'The file will not open', NULL, NULL),
  ('${O_HELPR_DELIVERY}', now(), 'Never came', NULL, NULL),
  ('${O_TASK_DELIVERY}', now(), 'Never came', NULL, NULL),
  ('${O_CANT_FINISH}', now(), '${CANT_FINISH_NOTE}', NULL, NULL),
  ('${O_PICKUP_NO_SHOW}', now(), '${PICKUP_NO_SHOW_NOTE}', NULL, NULL);
INSERT INTO storage.objects VALUES
  ('shop-handover', '${SELLER}/shops/side/${O_OPEN}/s.jpg'),
  ('shop-handover', '${SELLER}/shops/handover/${O_OPEN}/h.jpg'),
  ('shop-handover', '${BUYER}/shops/side/${O_OPEN}/b.jpg');
GRANT USAGE ON SCHEMA public TO authenticated;
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(THIS, "utf8"));
// The report calls and the photo-removal helper: the new migration 3x, or (skip) the newest CREATEs before it, so the
// loop below is shown open without it.
if (!skipNext) for (let i = 0; i < 3; i++) await db.exec(readFileSync(NEXT, "utf8"));
else await db.exec([fnFrom("20261209040121_shops_paused_digital_report_reconcile.sql", "shops_report_digital_problem"),
  fnFrom("20261208005306_shops_admin_queue_links_refunds_files.sql", "shops_report_not_received"),
  fnFrom("20261112090512_shops_problem_photo.sql", "shop_problem_photo_unattached")].join("\n"));

const q = async (sql) => (await db.query(sql)).rows;
async function as(uid, sql) {
  try {
    await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false);`);
    return { rows: await q(sql) };
  } catch (e) { return { err: e.message }; }
}
const row = async (o) => (await q(`SELECT * FROM public.shop_handovers WHERE order_id = '${o}'`))[0];
const status = async (o) => (await q(`SELECT status FROM public.shop_orders WHERE id = '${o}'`))[0]?.status;
const side = (o, note, photo = "NULL") => `SELECT public.shops_add_problem_side('${o}', ${note === null ? "NULL" : `'${note}'`}, ${photo}) AS v`;

// shops_add_problem_side
let r = await as(STRANGER, side(O_OPEN, "Mine"));
check(/order_not_found/.test(r.err ?? ""), "a stranger gets order_not_found", r.err);
r = await as(BUYER, side(O_OPEN, "Mine"));
check(/order_not_found/.test(r.err ?? ""), "the buyer cannot give the shop's side (order_not_found)", r.err);
r = await as(null, side(O_OPEN, "Mine"));
check(/not_authenticated/.test(r.err ?? ""), "signed out is refused", r.err);
r = await as(SELLER, side(O_NONE, "Mine"));
check(/problem_not_open/.test(r.err ?? ""), "no open problem: problem_not_open", r.err);
r = await as(SELLER, side(O_OPEN, "   "));
check(/note_required/.test(r.err ?? ""), "an empty note: note_required", r.err);
r = await as(SELLER, side(O_OPEN, "x".repeat(1001)));
check(/note_required/.test(r.err ?? ""), "a note over 1,000 characters: note_required", r.err);
r = await as(SELLER, side(O_OPEN, "Call me at 2255551234"));
check(/A phone number in the note/.test(r.err ?? ""), "contact details in the note are refused", r.err);
r = await as(SELLER, side(O_OPEN, "Left it on the porch", `'${SELLER}/shops/handover/${O_OPEN}/h.jpg'`));
check(/photo_not_uploaded/.test(r.err ?? ""), "a photo from the handover folder is refused (side folder only)", r.err);
r = await as(SELLER, side(O_OPEN, "Left it on the porch", `'${SELLER}/shops/side/${O_OPEN}/missing.jpg'`));
check(/photo_not_uploaded/.test(r.err ?? ""), "a photo that was never uploaded is refused", r.err);
r = await as(SELLER, side(O_OPEN, "Left it on the porch", `'${BUYER}/shops/side/${O_OPEN}/b.jpg'`));
check(/photo_not_uploaded/.test(r.err ?? ""), "someone else's photo is refused", r.err);
check((await row(O_OPEN)).shop_side_at === null, "no refusal wrote a side");
r = await as(SELLER, side(O_OPEN, "  Left it on the porch at 3  ", `'${SELLER}/shops/side/${O_OPEN}/s.jpg'`));
let h = await row(O_OPEN);
check(r.rows?.[0]?.v?.result === "added" && h.shop_side_note === "Left it on the porch at 3"
  && h.shop_side_photo_path === `${SELLER}/shops/side/${O_OPEN}/s.jpg` && h.shop_side_at !== null,
  "the shop's side is saved (trimmed note, photo, time)", JSON.stringify(r));
check(h.problem_note === "Never got it" && h.problem_at !== null, "the buyer's report is untouched");
r = await as(SELLER, side(O_OPEN, "Here is more"));
h = await row(O_OPEN);
check(r.rows?.[0]?.v?.result === "added" && h.shop_side_note === "Here is more" && h.shop_side_photo_path === null,
  "sent again before the decision, it replaces the earlier words and photo");
r = await as(SELLER, side(O_HELD, "We waited for them"));
check(r.rows?.[0]?.v?.result === "added", "the shop can give its side of a 60-day hold too", r.err);

// shops_admin_queue carries the shop's side
r = await as(ADMIN, `SELECT public.shops_admin_queue() AS j`);
const p = (r.rows?.[0]?.j?.problems ?? []).find((x) => x.order_id === O_OPEN);
check(p?.shop_side_note === "Here is more" && "shop_side_photo_path" in (p ?? {}) && !!p?.shop_side_at,
  "the admin queue shows the shop's side beside the buyer's report", r.err ?? JSON.stringify(p));
const src = (o) => (r.rows?.[0]?.j?.problems ?? []).find((x) => x.order_id === o)?.problem_source;
check(src(O_CANT_FINISH) === "helpr_cant_finish", "the queue names a Helpr's \"can't finish\" as the Helpr's, not the buyer's", src(O_CANT_FINISH));
check(src(O_PICKUP_NO_SHOW) === "helpr_pickup_no_show", "the queue names a Helpr's \"the shop wasn't there\" as the Helpr's", src(O_PICKUP_NO_SHOW));
check(src(O_OPEN) === "buyer", "the buyer's own report stays 'buyer'", src(O_OPEN));
r = await as(SELLER, `SELECT public.shops_admin_queue() AS j`);
check(/admin_only/.test(r.err ?? ""), "the queue is still admins only", r.err);

// shop_handover_photo_access: the side folder
const acc = async (uid, path, write) => (await as(uid, `SELECT public.shop_handover_photo_access('${path}', ${write}) AS v`)).rows?.[0]?.v;
check(await acc(SELLER, `${SELLER}/shops/side/${O_OPEN}/n.jpg`, true) === true, "the shop may upload a side photo while the problem is open");
check(await acc(SELLER, `${SELLER}/shops/side/${O_NONE}/n.jpg`, true) === false, "no open problem: no side upload");
check(await acc(BUYER, `${BUYER}/shops/side/${O_OPEN}/n.jpg`, true) === false, "the buyer cannot upload into a side folder");
check(await acc(SELLER, `${BUYER}/shops/side/${O_OPEN}/n.jpg`, true) === false, "nobody uploads into another member's folder");
check(await acc(BUYER, `${SELLER}/shops/side/${O_OPEN}/s.jpg`, false) === false, "the buyer cannot read the shop's side photo");
check(await acc(SELLER, `${SELLER}/shops/side/${O_OPEN}/s.jpg`, false) === true, "the shop reads its own side photo");
check(await acc(ADMIN, `${SELLER}/shops/side/${O_OPEN}/s.jpg`, false) === true, "an admin reads the side photo");
check(await acc(BUYER, `${SELLER}/shops/handover/${O_OPEN}/h.jpg`, false) === true, "the handover folder is unchanged (the buyer reads the ready photo)");
check(await acc(SELLER, `${BUYER}/shops/problem/${O_OPEN}/a.jpg`, false) === false, "the problem folder is unchanged (the shop never reads it)");
check(await acc(STRANGER, `${SELLER}/shops/side/${O_OPEN}/s.jpg`, false) === false, "a stranger reads nothing");

// shops_withdraw_problem
const wd = (o) => `SELECT public.shops_withdraw_problem('${o}') AS v`;
r = await as(SELLER, wd(O_OPEN));
check(/order_not_found/.test(r.err ?? ""), "the shop cannot take the buyer's report back (order_not_found)", r.err);
r = await as(STRANGER, wd(O_OPEN));
check(/order_not_found/.test(r.err ?? ""), "a stranger gets order_not_found", r.err);
r = await as(BUYER, wd(O_NONE));
check(/problem_not_open/.test(r.err ?? ""), "no open problem: problem_not_open", r.err);
r = await as(BUYER, wd(O_HELD));
check(/problem_not_yours/.test(r.err ?? "") && (await row(O_HELD)).problem_at !== null, "the 60-day hold is not the buyer's to take back", r.err);
r = await as(BUYER, wd(O_HELPR_ANSWER));
check(/problem_not_yours/.test(r.err ?? "") && (await row(O_HELPR_ANSWER)).problem_at !== null, "a Helpr's answer is not the buyer's to take back", r.err);
for (const [o, note, what] of [[O_CANT_FINISH, CANT_FINISH_NOTE, "can't finish"], [O_PICKUP_NO_SHOW, PICKUP_NO_SHOW_NOTE, "the shop wasn't there"]]) {
  r = await as(BUYER, wd(o));
  h = await row(o);
  const confirmed = await q(`SELECT 1 FROM public.calls WHERE order_id = '${o}'`);
  check(/problem_not_yours/.test(r.err ?? "") && h.problem_at !== null && h.problem_note === note.replaceAll("''", "'")
    && h.problem_withdrawn_at === null && confirmed.length === 0 && (await status(o)) === "accepted",
    `a Helpr's "${what}" is not the buyer's to take back: the problem and its note stay, nothing confirms`, r.err ?? JSON.stringify(h));
}
r = await as(BUYER, wd(O_HELPR_DELIVERY));
h = await row(O_HELPR_DELIVERY);
check(/delivery_not_done/.test(r.err ?? "") && h.problem_at !== null && h.problem_withdrawn_at === null && (await status(O_HELPR_DELIVERY)) === "accepted",
  "a Helpr delivery nobody picked up: \"I got it\" refuses and the whole withdraw rolls back", r.err);
r = await as(BUYER, wd(O_TASK_DELIVERY));
const taskCall = await q(`SELECT 1 FROM public.calls WHERE fn = 'helpr_task_customer_confirm' AND order_id = '${O_TASK_DELIVERY}'`);
check(r.rows?.[0]?.v?.result === "withdrawn" && taskCall.length === 1 && (await row(O_TASK_DELIVERY)).problem_at === null,
  "a Helpr delivery confirms through its task, as the buyer's \"I got it\" does", r.err);
r = await as(BUYER, wd(O_OPEN));
h = await row(O_OPEN);
check(r.rows?.[0]?.v?.result === "withdrawn" && h.problem_at === null && h.problem_withdrawn_at !== null
  && h.problem_note === null && h.shop_side_note === null && h.shop_side_at === null,
  "the buyer takes the report back: the problem and the shop's side are cleared", r.err);
check((await status(O_OPEN)) === "handed_over" && h.confirmed_how === "buyer", "and the order is final as the buyer's own \"I got it\" (shop paid)");
r = await as(BUYER, wd(O_OPEN));
check(r.rows?.[0]?.v?.result === "already", "a second tap answers 'already'", r.err);
r = await as(BUYER, wd(O_DIGITAL));
h = await row(O_DIGITAL);
check(r.rows?.[0]?.v?.result === "withdrawn" && h.problem_at === null && (await status(O_DIGITAL)) === "accepted",
  "a download's report is cleared and left for its 72-hour sweep (no \"I got it\" for a file)", r.err);
r = await as(SELLER, side(O_OPEN, "Too late"));
check(/problem_not_open/.test(r.err ?? ""), "once taken back, the shop has no open problem to answer", r.err);

// SHO-255 review: report, take it back, report again. The second report is refused and tells nobody (SHO-354's rule).
const notices = async () => Number((await q(`SELECT count(*)::int AS n FROM public.notices`))[0].n);
const rep = (o) => `SELECT public.shops_report_digital_problem('${o}', 'broken', 'It will not open') AS v`;
r = await as(BUYER, rep(O_DL_FRESH));
const afterFirst = await notices();
check(r.rows?.[0]?.v?.result === "reported" && afterFirst === 2, "a fresh download report tells the shop and the admin once", r.err ?? String(afterFirst));
r = await as(BUYER, wd(O_DL_FRESH));
check(r.rows?.[0]?.v?.result === "withdrawn" && (await row(O_DL_FRESH)).problem_at === null, "the buyer takes it back", r.err);
r = await as(BUYER, rep(O_DL_FRESH));
check(/withdrawn_report/.test(r.err ?? "") && (await row(O_DL_FRESH)).problem_at === null && (await notices()) === afterFirst,
  "reported again after taking it back: refused (withdrawn_report), no new notice", r.err ?? `notices ${await notices()}`);
r = await as(BUYER, `SELECT public.shops_report_not_received('${O_DL_FRESH}', 'Still broken') AS v`);
check(/withdrawn_report/.test(r.err ?? "") && (await row(O_DL_FRESH)).problem_at === null && (await notices()) === afterFirst,
  "nor through the pickup report: refused (withdrawn_report), no new notice", r.err ?? `notices ${await notices()}`);

// SHO-255 review: a side photo no handover row holds may be removed by the member who uploaded it, never another's.
const gone = async (uid, path) => (await as(uid, `SELECT public.shop_problem_photo_unattached('${path}') AS v`)).rows?.[0]?.v;
await q(`INSERT INTO storage.objects VALUES ('shop-handover', '${SELLER}/shops/side/${O_HELD}/k.jpg')`);
r = await as(SELLER, side(O_HELD, "Here it is", `'${SELLER}/shops/side/${O_HELD}/k.jpg'`));
check(r.rows?.[0]?.v?.result === "added", "the shop sends a side with a photo", r.err);
check(await gone(SELLER, `${SELLER}/shops/side/${O_OPEN}/s.jpg`) === true, "the shop may remove its replaced side photo (no row holds it)");
check(await gone(SELLER, `${SELLER}/shops/side/${O_HELD}/k.jpg`) === false, "the side photo on the row may not be removed");
check(await gone(BUYER, `${SELLER}/shops/side/${O_OPEN}/s.jpg`) === false, "nobody removes another member's side photo");
check(await gone(SELLER, `${SELLER}/shops/handover/${O_OPEN}/h.jpg`) === false, "the handover folder is still not removable");
check(await gone(BUYER, `${BUYER}/shops/problem/${O_OPEN}/z.jpg`) === true, "the buyer's own unsent problem photo is still removable");

// Grants
if (!skip) {
  for (const sig of ["shops_report_digital_problem(uuid,text,text)", "shops_report_not_received(uuid,text,text)", "shop_problem_photo_unattached(text)"]) {
    const name = sig.slice(0, sig.indexOf("("));
    const acl = (await q(`SELECT proacl::text AS a FROM pg_proc WHERE proname = '${name}'`))[0]?.a ?? "";
    check(acl.includes("authenticated=X") && !/(^|[{,])anon=/.test(acl) && !/(^|[{,])=X/.test(acl), `${sig}: EXECUTE for authenticated, not anon or PUBLIC`, acl);
  }
  for (const fn of ["shops_add_problem_side", "shops_withdraw_problem"]) {
    const acl = (await q(`SELECT proacl::text AS a FROM pg_proc WHERE proname = '${fn}'`))[0]?.a ?? "";
    check(acl.includes("authenticated=X") && !/(^|[{,])anon=/.test(acl) && !/(^|[{,])=X/.test(acl), `${fn}: EXECUTE for authenticated, not anon or PUBLIC`, acl);
  }
  const cols = (await q(`SELECT column_name FROM information_schema.column_privileges WHERE table_name = 'shop_handovers' AND grantee = 'authenticated' AND privilege_type = 'SELECT'`)).map((x) => x.column_name);
  check(cols.includes("shop_side_at") && !cols.includes("shop_side_note") && !cols.includes("shop_side_photo_path"),
    "members read when the shop answered, never its note or photo path", cols.join(","));
} else {
  check(false, "grants (no functions without the migration)");
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

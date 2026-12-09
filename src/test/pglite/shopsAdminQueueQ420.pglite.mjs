#!/usr/bin/env node
/**
 * PGlite proof for 20261208005306_shops_admin_queue_links_refunds_files.sql (fix queue Q4-20).
 *   SHO-449 the four Shops admin notices link to /admin?view=shops; a permit or a number sent tells admins once.
 *   SHO-372 an admin can open a download's file (logged); a stranger still cannot.
 *   SHO-448 a $22 hand refund on a $20 + $2 setup fee order records as closed_refunded.
 *   SHO-447 Refunds not finished lists only open refunds, with names.
 *   SHO-453 each problem says who opened it.
 *   SHO-117 the review list carries options and prices; an option change on a waiting item moves submitted_at.
 *   SHO-457 the member hears back; an approved suggestion can be marked added and leaves the approved list.
 *
 *   node src/test/pglite/shopsAdminQueueQ420.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAdminQueueQ420.pglite.mjs # RED: the newest CREATEs before it
 *   MIGRATION_PATH=<planted copy> node ...                                 # RED on a planted defect
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature no-op;
 * is_caller_banned false; is_test_subject / is_test_member read a test_people table; declutter_notify records;
 * the item-edit helpers (owner check, lock, word check, contact check) are the simplest versions that pass.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261208005306_shops_admin_queue_links_refunds_files.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0e-0420-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), ADMIN = U(2), TESTER = U(3), BUYER = U(4), STRANGER = U(5);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, name text, sos_number text, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_permits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, owner_id uuid, kind text, document_path text,
  status text NOT NULL DEFAULT 'pending', is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.category_suggestions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, suggested_in text, suggestion text,
  normalized text, status text DEFAULT 'pending', created_at timestamptz DEFAULT now(), reviewed_by uuid, reviewed_at timestamptz, admin_note text);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.test_people (id uuid);
CREATE TABLE public.notices (user_id uuid, ty text, title text, message text, link text);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid, status text DEFAULT 'accepted',
  ready_date date DEFAULT current_date, items_cents integer DEFAULT 2000, total_cents integer DEFAULT 2000, card_fee_cents integer DEFAULT 90, tax_cents integer DEFAULT 0,
  handover_mode text DEFAULT 'in_person', fulfillment text, is_digital boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false,
  stripe_payment_intent_id text, balance_payment_intent_id text, payment_plan text, payment_livemode boolean DEFAULT false, captured_at timestamptz,
  setup_fee_cents integer, setup_fee_state text, close_reason text, closed_at timestamptz);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text, problem_photo_path text, ready_photo_path text,
  ready_at timestamptz, held_admin_at timestamptz);
CREATE TABLE public.helpr_tasks (source_kind text, source_id uuid, pickup_photo_path text, dropoff_photo_path text);
CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, title text, quantity integer DEFAULT 1,
  kind text, at_buyer boolean DEFAULT false, variant_id uuid);
CREATE TABLE public.shop_item_files (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, owner_id uuid, storage_path text, file_name text,
  position integer DEFAULT 0, checked_at timestamptz);
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text, refund_cents integer,
  status text, attempts integer DEFAULT 0, last_error text, created_at timestamptz DEFAULT now(), next_attempt_at timestamptz, stripe_refund_id text);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, amount_cents integer, status text, attempts integer DEFAULT 0,
  last_error text, review_reason text, created_at timestamptz DEFAULT now());
CREATE TABLE public.payout_holds (helper_id uuid, reason text);
CREATE TABLE public.payout_payee_waits (payout_kind text, payout_id uuid, category text, first_waiting_at timestamptz);
CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text, order_id uuid,
  given_at timestamptz DEFAULT now(), expires_at timestamptz, removed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_hand_refunds (stripe_refund_id text, stripe_payment_intent_id text, order_id uuid, shop_refund_id uuid, amount_cents integer,
  livemode boolean, recorded_how text, recorded_by uuid, outcome text, note text, failed_at timestamptz);
CREATE TABLE public.shop_cottage_sales (source_ref uuid);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, owner_id uuid, kind text DEFAULT 'craft', subtype text DEFAULT 'x',
  title text, description text DEFAULT 'd', price_cents integer DEFAULT 1000, status text, submitted_at timestamptz DEFAULT now() - interval '1 hour',
  admin_approved_at timestamptz, live_at timestamptz, updated_at timestamptz, option_names text[] DEFAULT '{}', preorder_ready_by date, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_item_private (item_id uuid, ai_checked_at timestamptz, ai_flag_reason text, text_flag_reason text, admin_rejected_at timestamptz, updated_at timestamptz);
CREATE TABLE public.shop_item_photos (item_id uuid, storage_path text, position integer);
CREATE TABLE public.shop_item_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, option_values text[], price_cents integer, stock_count integer,
  active boolean DEFAULT true, position integer, updated_at timestamptz, UNIQUE (item_id, option_values));
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.test_people t WHERE t.id = u) $f$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.test_people t WHERE t.id = u) $f$;
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = u AND x.role = r::text) $f$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, ty, ti, m, l) $f$;
CREATE FUNCTION public.shop_digital_access_ok(o uuid, u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = o AND x.buyer_id = u) $f$;
CREATE FUNCTION public.money_ref_in_use(t text) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_hold_order_for_hand_refund(o uuid, r text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.shop_return_stock(o uuid) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.facilitated_la_sales_cents(y integer) RETURNS bigint LANGUAGE sql AS 'SELECT 0::bigint';
CREATE FUNCTION public.shop_active_strike_count(u uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
CREATE FUNCTION public.shops_lock_own_item(i uuid, u uuid) RETURNS public.shop_items LANGUAGE sql AS $f$ SELECT * FROM public.shop_items WHERE id = i AND owner_id = u FOR UPDATE $f$;
CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_item_option_words(i uuid) RETURNS text LANGUAGE sql AS
  $f$ SELECT COALESCE(array_to_string((SELECT option_names FROM public.shop_items WHERE id = i), ' '), '') || ' ' ||
             COALESCE((SELECT string_agg(array_to_string(v.option_values, ' '), ' ' ORDER BY v.option_values) FROM public.shop_item_variants v WHERE v.item_id = i AND v.active), '') $f$;
CREATE FUNCTION public.shop_item_text_flag(k text, t text, d text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shops_stock_after_edit(a integer, b integer, c integer) RETURNS integer LANGUAGE sql AS 'SELECT b';
INSERT INTO auth.users VALUES ('${ADMIN}');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.test_people VALUES ('${TESTER}');
INSERT INTO public.profiles VALUES ('${SELLER}', 'Real Seller'), ('${BUYER}', 'Tom Buyer');
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
`);
if (skip) {
  for (const [file, fn] of [
    ["20261112194629_shops_owner_review_notices.sql", "shops_report_not_received"],
    ["20261107035259_shops_admin_answer_photo.sql", "shop_helpr_answer_no_show"],
    ["20261206165330_shops_digital_report_once.sql", "shops_report_digital_problem"],
    ["20261203155644_shops_helpr_delivery_pays_the_helpr.sql", "shop_handover_sweep"],
    ["20261108182917_shops_digital_downloads.sql", "shop_digital_download_path"],
    ["20261103142625_q2390_deposit_wanted_dispute_sold_elsewhere_hand_refund_fault_fee_not_found_is_404.sql", "shops_admin_record_hand_refund"],
    ["20261107162454_shops_custom_two_charge_payout.sql", "shop_record_hand_refund"],
    ["20261206203140_shops_admin_queue_problem_context.sql", "shops_admin_queue"],
    ["20261206212945_shops_preorder_options_and_ended_preorders.sql", "shops_set_item_variants"],
    ["20261103055505_declutter_shops_homes_messages_not_found_is_404.sql", "admin_review_category_suggestion"],
    ["20261203210504_shops_admin_review_words.sql", "admin_list_category_suggestions"],
  ]) await db.exec(fnFrom(file, fn));
  // The newest CREATE of shops_admin_pending_items opens with a different header form.
  const t = readFileSync(MIG_DIR + "20261203210504_shops_admin_review_words.sql", "utf8");
  const s = t.lastIndexOf("CREATE OR REPLACE FUNCTION public.shops_admin_pending_items(");
  await db.exec(t.slice(s, t.indexOf("$function$;", s) + 11));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
const tryQ = async (s, p = []) => { try { return { rows: await q(s, p) }; } catch (e) { return { err: e.message }; } };
const as = async (uid, sql) => {
  await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE; SET test.uid = '';`); }
};

// SHO-449: the four notices link to the Shops queue (the live definitions).
for (const fn of ["shops_report_not_received", "shop_helpr_answer_no_show", "shops_report_digital_problem", "shop_handover_sweep"]) {
  const def = (await q(`SELECT string_agg(pg_get_functiondef(p.oid), '') AS d FROM pg_proc p WHERE p.proname = $1`, [fn]))[0].d ?? "";
  check(def.includes("'/admin?view=shops')") && !def.includes("'/admin')"), `SHO-449: ${fn}'s admin notice opens /admin?view=shops`);
}
// SHO-449: a permit or number sent tells the admin once; test shops never.
const SHOP = (await q(`INSERT INTO public.shops (owner_id, name) VALUES ($1, 'Fig shop') RETURNING id`, [SELLER]))[0].id;
const TSHOP = (await q(`INSERT INTO public.shops (owner_id, name) VALUES ($1, 'Test shop') RETURNING id`, [TESTER]))[0].id;
const adminNotes = async (title) => Number((await q(`SELECT count(*) AS n FROM public.notices WHERE user_id = $1 AND title = $2 AND link = '/admin?view=shops'`, [ADMIN, title]))[0].n);
await q(`INSERT INTO public.shop_permits (shop_id, owner_id, kind, document_path) VALUES ($1, $2, 'food_permit', 'a.pdf')`, [SHOP, SELLER]);
check(await adminNotes("Shops permit to check") === 1, "SHO-449: a permit sent tells the admin");
await q(`UPDATE public.shop_permits SET status = 'pending' WHERE shop_id = $1`, [SHOP]);
check(await adminNotes("Shops permit to check") === 1, "SHO-449: touching the same pending permit does not tell them again");
await q(`UPDATE public.shop_permits SET document_path = 'b.pdf' WHERE shop_id = $1`, [SHOP]);
check(await adminNotes("Shops permit to check") === 2, "SHO-449: a new copy is a new thing to check");
await q(`INSERT INTO public.shop_permits (shop_id, owner_id, kind, document_path) VALUES ($1, $2, 'food_permit', 't.pdf')`, [TSHOP, TESTER]);
check(await adminNotes("Shops permit to check") === 2, "SHO-449: a test shop's permit tells nobody");
await q(`UPDATE public.shops SET sos_number = '123' WHERE id = $1`, [SHOP]);
await q(`UPDATE public.shops SET name = 'Fig shop 2', sos_number = '123' WHERE id = $1`, [SHOP]);
check(await adminNotes("Shops business number to check") === 1, "SHO-449: a number sent tells the admin once");
await q(`UPDATE public.shops SET sos_number = '999' WHERE id = $1`, [TSHOP]);
check(await adminNotes("Shops business number to check") === 1, "SHO-449: a test shop's number tells nobody");

// SHO-372: an admin opens the file (logged); a stranger cannot.
const ITEM_D = U(50), FILE = U(51);
await q(`INSERT INTO public.shop_item_files (id, item_id, owner_id, storage_path, file_name, checked_at) VALUES ($1, $2, $3, 'p/f.pdf', 'pattern.pdf', now())`, [FILE, ITEM_D, SELLER]);
const dl = async (u) => (await tryQ(`SELECT public.shop_digital_download_path($1, $2) AS j`, [FILE, u]));
const adm = await dl(ADMIN);
check(adm.rows?.[0]?.j?.storage_path === "p/f.pdf", "SHO-372: an admin gets the file's path", adm.err ?? JSON.stringify(adm.rows));
check(Number((await q(`SELECT count(*) AS n FROM public.admin_audit_log WHERE action = 'shop_digital_file_opened' AND admin_id = $1`, [ADMIN]))[0].n) === 1, "SHO-372: the admin's open is logged");
check((await dl(STRANGER)).rows?.[0]?.j == null, "SHO-372: a stranger still gets nothing");
check((await dl(SELLER)).rows?.[0]?.j?.storage_path === "p/f.pdf", "SHO-372: the seller still gets their file");

// SHO-448: a $22 refund on a $20 order whose charge carried the $2 setup fee.
const OF = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, total_cents, stripe_payment_intent_id, captured_at, setup_fee_cents, setup_fee_state)
  VALUES ($1, $2, $3, 2000, 'pi_fee', now(), 200, 'claimed') RETURNING id`, [BUYER, SELLER, SHOP]))[0].id;
const hr = await tryQ(`SELECT public.shops_admin_record_hand_refund($1, $2, 're_full22', 2200, 'whole charge') AS j`, [ADMIN, OF]);
check(hr.rows?.[0]?.j?.result === "closed_refunded", "SHO-448: a $22 refund of a $20 + $2 order records as closed_refunded", hr.err ?? JSON.stringify(hr.rows));
check((await q(`SELECT status FROM public.shop_orders WHERE id = $1`, [OF]))[0].status === "refunded", "SHO-448: the order closes as refunded, not partly");
const ON = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, total_cents, stripe_payment_intent_id, captured_at)
  VALUES ($1, $2, $3, 2000, 'pi_nofee', now()) RETURNING id`, [BUYER, SELLER, SHOP]))[0].id;
check(!!(await tryQ(`SELECT public.shops_admin_record_hand_refund($1, $2, 're_over', 2200, 'too much')`, [ADMIN, ON])).err, "SHO-448: more than the charge is still refused");

// SHO-447 / SHO-453: the queue.
const OP = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id) VALUES ($1, $2, $3) RETURNING id`, [BUYER, SELLER, SHOP]))[0].id;
const OH = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id) VALUES ($1, $2, $3) RETURNING id`, [BUYER, SELLER, SHOP]))[0].id;
const OS = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id) VALUES ($1, $2, $3) RETURNING id`, [BUYER, SELLER, SHOP]))[0].id;
const OD = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, is_digital) VALUES ($1, $2, $3, true) RETURNING id`, [BUYER, SELLER, SHOP]))[0].id;
await q(`INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES ($1, now(), 'Nobody was there')`, [OP]);
await q(`INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES ($1, now(), 'The Helpr answers the shop''s "didn''t come" report: I was there')`, [OH]);
await q(`INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, held_admin_at) VALUES ($1, now(), 'Nobody has said anything about this handover for 60 days, so the money is still held.', now())`, [OS]);
await q(`INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES ($1, now(), 'The file is broken or will not open: blank')`, [OD]);
await q(`INSERT INTO public.shop_order_lines (order_id, item_id, title, kind) VALUES ($1, $2, 'Pattern', 'digital')`, [OD, ITEM_D]);
for (const [st, n] of [["pending", 1], ["failed", 12], ["held_for_review", 0], ["settled_by_hand", 0], ["succeeded", 1]]) {
  await q(`INSERT INTO public.shop_refunds (order_id, reason, refund_cents, status, attempts) VALUES ($1, 'problem_no_fault', 1000, $2, $3)`, [OP, st, n]);
}
const qq = await as(ADMIN, `SELECT public.shops_admin_queue() AS j`);
const Q = qq.rows?.[0]?.j ?? { problems: [], refunds: [] };
check(!qq.err, "the queue reads", qq.err ?? "");
const statuses = Q.refunds.map((r) => r.status).sort().join(",");
check(statuses === "failed,held_for_review,pending", "SHO-447: only open refunds are listed (settled by hand and succeeded leave)", statuses);
check(Q.refunds.every((r) => r.shop_name === "Fig shop 2" && r.buyer_name === "Tom Buyer"), "SHO-447: each refund names the shop and the buyer", JSON.stringify(Q.refunds[0] ?? {}));
const src = (id) => Q.problems.find((p) => p.order_id === id)?.problem_source;
check(src(OP) === "buyer", "SHO-453: a buyer's report says buyer", String(src(OP)));
check(src(OH) === "helpr_answer", "SHO-453: a Helpr's answer says helpr_answer", String(src(OH)));
check(src(OS) === "no_confirm_60d", "SHO-453: the 60-day sweep says no_confirm_60d", String(src(OS)));
check(src(OD) === "download", "SHO-453: a download report says download", String(src(OD)));
const files = Q.problems.find((p) => p.order_id === OD)?.files ?? [];
check(files.length === 1 && files[0].file_id === FILE && files[0].file_name === "pattern.pdf", "SHO-372: a download problem lists its file", JSON.stringify(files));

// SHO-117: options on the review list; a change on a waiting item moves submitted_at.
const ITEM = (await q(`INSERT INTO public.shop_items (shop_id, owner_id, title, status, option_names) VALUES ($1, $2, 'Shirt', 'pending_review', '{Size}') RETURNING id`, [SHOP, SELLER]))[0].id;
await q(`INSERT INTO public.shop_item_private (item_id, ai_checked_at, text_flag_reason) VALUES ($1, now(), 'flag')`, [ITEM]);
await q(`INSERT INTO public.shop_item_variants (item_id, option_values, price_cents, position) VALUES ($1, '{Small}', 1500, 0), ($1, '{Large}', 1800, 1)`, [ITEM]);
const pend = await as(ADMIN, `SELECT item_id, option_names, variants FROM public.shops_admin_pending_items()`);
const row = pend.rows?.find((r) => r.item_id === ITEM);
check(JSON.stringify(row?.option_names) === '["Size"]', "SHO-117: the review list carries the option lists", pend.err ?? JSON.stringify(row));
check(JSON.stringify(row?.variants) === '[{"values":["Small"],"price_cents":1500},{"values":["Large"],"price_cents":1800}]', "SHO-117: and each combination with its price", JSON.stringify(row?.variants));
const before = (await q(`SELECT submitted_at FROM public.shop_items WHERE id = $1`, [ITEM]))[0].submitted_at;
const save = async (large) => as(SELLER, `SELECT public.shops_set_item_variants('${ITEM}', '{Size}', '[{"values":["Small"],"price_cents":1500},{"values":["Large"],"price_cents":${large}}]'::jsonb)`);
const same = await save(1800);
const afterSame = (await q(`SELECT submitted_at FROM public.shop_items WHERE id = $1`, [ITEM]))[0].submitted_at;
check(!same.err && +afterSame === +before, "SHO-117: saving the same options keeps submitted_at", same.err ?? "");
const priced = await save(9900);
const afterPrice = (await q(`SELECT submitted_at FROM public.shop_items WHERE id = $1`, [ITEM]))[0].submitted_at;
check(!priced.err && +afterPrice > +before, "SHO-117: a price change on a waiting item moves submitted_at", priced.err ?? "");

// SHO-457: the member hears back; approved can be marked added.
await q(`INSERT INTO public.category_suggestions (user_id, suggested_in, suggestion, normalized) VALUES ($1, 'shops', 'Candles', 'candles'), ($2, 'shops', 'candles', 'candles'), ($1, 'jobs', 'Kites', 'kites')`, [SELLER, TESTER]);
const cid = (await q(`SELECT id FROM public.category_suggestions WHERE user_id = $1 AND suggestion = 'Candles'`, [SELLER]))[0].id;
const kid = (await q(`SELECT id FROM public.category_suggestions WHERE suggestion = 'Kites'`))[0].id;
const ap = await as(ADMIN, `SELECT public.admin_review_category_suggestion('${cid}', true) AS n`);
check(!ap.err && ap.rows[0].n === 2, "SHO-457: approve still resolves every match", ap.err ?? "");
const told = await q(`SELECT user_id, message, link FROM public.notices WHERE title = 'About your category idea'`);
check(told.length === 1 && told[0].user_id === SELLER && told[0].message === `Thanks for your idea. We're adding "Candles" to Shops categories in an upcoming update.` && told[0].link === "/shops",
  "SHO-457: the member is told it was approved; the test account is not", JSON.stringify(told));
await as(ADMIN, `SELECT public.admin_review_category_suggestion('${kid}', false)`);
const told2 = await q(`SELECT message FROM public.notices WHERE title = 'About your category idea' AND link = '/jobs'`);
check(told2.length === 1 && told2[0].message === `Thanks for suggesting "Kites". We're not adding it right now.`, "SHO-457: the member is told it was declined", JSON.stringify(told2));
const appr = await as(ADMIN, `SELECT suggestion FROM public.admin_list_category_suggestions('approved')`);
check(appr.rows?.length === 2, "SHO-457: approved ones are listed until added", appr.err ?? String(appr.rows?.length));
const mk = await as(ADMIN, `SELECT public.admin_mark_category_suggestion_added('${cid}') AS n`);
check(!mk.err && mk.rows[0].n === 2, "SHO-457: Added marks every approved match", mk.err ?? "");
const appr2 = await as(ADMIN, `SELECT suggestion FROM public.admin_list_category_suggestions('approved')`);
check(appr2.rows?.length === 0, "SHO-457: an added suggestion leaves the approved list", appr2.err ?? String(appr2.rows?.length));
check(!!(await as(SELLER, `SELECT public.admin_mark_category_suggestion_added('${cid}')`)).err, "SHO-457: a member cannot mark one added");

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);

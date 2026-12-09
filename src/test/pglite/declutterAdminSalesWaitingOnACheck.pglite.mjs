#!/usr/bin/env node
/**
 * PGlite proof for 20261207102543_declutter_admin_sales_waiting_on_a_check.sql (fix queue 12-03 Q1-05, DEC-569):
 * Admin > Declutter "Sales waiting on a check".
 *
 *   node src/test/pglite/declutterAdminSalesWaitingOnACheck.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAdminSalesWaitingOnACheck.pglite.mjs  # RED: no such functions
 *
 * declutter_admin_flagged_sales lists a flagged (or never-checked) reserved/sold listing on a paid or handed-over
 * order with no admin approval since its check; never an approved, unflagged, live or refunded one, nor test data
 * unless asked; admins only.
 * declutter_admin_flagged_sale_looks_fine approves the listing, lifts the seller's check hold only when no other
 * flagged sale of theirs waits and the hold is the check's (an admin's own hold stays), audits, refuses a non-admin,
 * the admin's own sale and an order with an open problem; a second tap is a no-op.
 * declutter_admin_flagged_sale_to_problem opens ONE system problem (reason 'other', a note with no flag), tells
 * both sides, audits, returns the same problem on a second tap, refuses a non-admin and the admin's own sale.
 * admin_release_payout_hold is its newest body (20261013000532) without the ban-review table (absent here).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261207102543_declutter_admin_sales_waiting_on_a_check.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the functions do not exist (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ADMIN1, ADMIN2, TESTER, SELLER2, SELLER3, SELLER4] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean NOT NULL DEFAULT false, full_name text);
CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid NOT NULL, type text, title text, message text, link text);
CREATE TABLE public.admin_audit_log (id serial PRIMARY KEY, admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.payout_holds (helper_id uuid PRIMARY KEY, reason text NOT NULL, held_by uuid, held_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL, is_seed boolean NOT NULL DEFAULT false,
  paid_at timestamptz DEFAULT now(), total_cents integer NOT NULL DEFAULT 2695);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text NOT NULL, title text, live_at timestamptz DEFAULT now() - interval '2 days',
  admin_approved_at timestamptz, updated_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_flag_reason text, ai_checked_at timestamptz);
CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, reporter_id uuid,
  reporter_side text NOT NULL CHECK (reporter_side IN ('buyer', 'seller', 'helpr', 'system')),
  reason text NOT NULL CHECK (reason IN ('not_as_described', 'damaged', 'not_received', 'no_show', 'safety', 'other')),
  note text NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 1000), photo_paths text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open', is_seed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX declutter_problems_one_open ON public.declutter_problems (order_id) WHERE status = 'open';
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(p_user uuid, p_role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user AND r.role = p_role::text) $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(split_part(btrim(p_full), ' ', 1), ''), p_fallback) $$;
CREATE TABLE public.test_list (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_list t WHERE t.user_id = p) $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_lock_order(p_order_id uuid) RETURNS public.declutter_orders LANGUAGE plpgsql AS $fn$
DECLARE o public.declutter_orders;
BEGIN
  PERFORM 1 FROM public.declutter_items i WHERE i.id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = p_order_id) FOR UPDATE;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id FOR UPDATE;
  RETURN o;
END; $fn$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $fn$
  INSERT INTO public.notifications (user_id, type, title, message, link) SELECT p_user, p_type, p_title, p_message, p_link WHERE p_user IS NOT NULL;
$fn$;
CREATE FUNCTION public.admin_release_payout_hold(p_helper_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_reason text; v_found boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.payout_holds h WHERE h.helper_id = p_helper_id RETURNING h.reason INTO v_reason;
  v_found := FOUND;
  IF v_found THEN
    INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
    VALUES (v_uid, 'payout_hold_released', p_helper_id::text, 'user', jsonb_build_object('reason', v_reason));
  END IF;
  RETURN v_found;
END; $fn$;
INSERT INTO public.profiles (user_id, full_name) VALUES ('${BUYER}', 'Annie Buyer'), ('${SELLER}', 'Sam Seller'), ('${TESTER}', 'Test Person'), ('${SELLER2}', 'Rita Other'), ('${SELLER3}', 'Lou Lamp'), ('${SELLER4}', 'Dot Done');
INSERT INTO public.user_roles VALUES ('${ADMIN1}', 'admin'), ('${ADMIN2}', 'admin'), ('${BUYER}', 'user');
INSERT INTO public.test_list VALUES ('${TESTER}');
`);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}

const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
const as = async (uid, sql, params) => {
  await db.query(`SELECT set_config('test.uid', $1, false)`, [uid ?? ""]);
  return q(sql, params);
};
let n = 100;
async function sale({ title = "Oak dresser", seller = SELLER, buyer = BUYER, itemStatus = "sold", orderStatus = "paid", flag = "A weapon in the photo",
  approvedAfter = false, seed = false, line = "paid" } = {}) {
  const oid = id(++n);
  const iid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, is_seed) VALUES ($1, $2, $3, $4, $5)`, [oid, buyer, seller, orderStatus, seed]);
  await q(`INSERT INTO public.declutter_items (id, seller_id, status, title, admin_approved_at) VALUES ($1, $2, $3, $4, $5)`,
    [iid, seller, itemStatus, title, approvedAfter ? new Date(Date.now() + 1000).toISOString() : null]);
  await q(`INSERT INTO public.declutter_item_private VALUES ($1, $2, now())`, [iid, flag]);
  await q(`INSERT INTO public.declutter_item_photos VALUES ($1, $2, 0)`, [iid, `${iid}/a.jpg`]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id, status) VALUES ($1, $2, $3)`, [iid, oid, line]);
  return { oid, iid };
}
const hold = (who, reason) => q(`INSERT INTO public.payout_holds (helper_id, reason) VALUES ($1, $2) ON CONFLICT (helper_id) DO UPDATE SET reason = EXCLUDED.reason`, [who, reason]);
const CHECK_HOLD = 'Declutter: the automatic check flagged "Oak dresser" (A weapon in the photo) after it sold (order x). Lift this hold to pay the seller, or refund the buyer.';
const list = async (uid = ADMIN1, test = false) => as(uid, `SELECT * FROM public.declutter_admin_flagged_sales($1)`, [test]);
const ids = (rows) => (Array.isArray(rows) ? rows.map((r) => r.item_id) : []);

// The list.
const a = await sale();
await hold(SELLER, CHECK_HOLD);
// DEC-569 review: declutter_complete_handover (20261120184430) moves the order to 'handed_over' AND the item from 'sold'
// to 'completed'. That is the only handed-over state prod has, so the proof seeds exactly that.
const handed = await sale({ title: "Lamp", seller: SELLER3, itemStatus: "completed", orderStatus: "handed_over", flag: "The automatic check didn't finish." });
const approved = await sale({ title: "Rug", approvedAfter: true });
const clean = await sale({ title: "Mirror", flag: null });
const live = await sale({ title: "Chair", itemStatus: "live" });
const refunded = await sale({ title: "Desk", orderStatus: "refunded" });
const tester = await sale({ title: "Test sofa", seller: TESTER });
const seeded = await sale({ title: "Seed bench", seller: SELLER3, seed: true });
let rows = await list();
ok(Array.isArray(rows) && ids(rows).includes(a.iid) && ids(rows).includes(handed.iid), `DEC-569 the flagged paid and handed-over sales are listed (${JSON.stringify(rows?.error ?? ids(rows).length)})`);
const ra = Array.isArray(rows) ? rows.find((r) => r.item_id === a.iid) : null;
ok(ra && ra.order_id === a.oid && ra.flag === "A weapon in the photo" && ra.buyer_name === "Annie" && ra.seller_name === "Sam"
   && ra.seller_on_hold === true && ra.problem_open === false && ra.photo_path === `${a.iid}/a.jpg` && ra.total_cents === 2695,
   `DEC-569 a row carries the order, the flag, both names, the photo, the paid total and the hold (${JSON.stringify(ra)})`);
ok(![approved, clean, live, refunded, tester, seeded].some((s) => ids(rows).includes(s.iid)),
   "DEC-569 never an approved, unflagged, live, refunded, test-account or seed sale");
const withTest = await list(ADMIN1, true);
ok(ids(withTest).includes(tester.iid) && ids(withTest).includes(seeded.iid), "DEC-569 test data shows when the admin asks for it");
const notAdmin = await list(BUYER);
ok(/not_admin/.test(notAdmin?.error ?? ""), `DEC-569 a member cannot read the list (${notAdmin?.error})`);

// Looks fine.
const other = await sale({ title: "Second flagged", seller: SELLER });
let r = await as(BUYER, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [a.iid]);
ok(/not_admin/.test(r?.error ?? ""), "DEC-569 Looks fine: a member is refused");
await q(`INSERT INTO public.user_roles VALUES ($1, 'admin')`, [SELLER]);
r = await as(SELLER, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [a.iid]);
ok(/not_authorized/.test(r?.error ?? ""), "DEC-569 Looks fine: an admin cannot clear their own sale");
await q(`DELETE FROM public.user_roles WHERE user_id = $1`, [SELLER]);
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [a.iid]);
const j1 = Array.isArray(r) ? r[0].j : r;
ok(j1?.result === "cleared" && j1.released === false && j1.still_on_hold === true,
   `DEC-569 Looks fine with another flagged sale of the seller waiting keeps the hold (${JSON.stringify(j1)})`);
rows = await list();
ok(!ids(rows).includes(a.iid) && ids(rows).includes(other.iid), "DEC-569 the cleared sale leaves the list; the other stays");
const audit1 = await q(`SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'declutter_flagged_sale_cleared' AND target_id = $1`, [a.iid]);
ok(audit1[0]?.n === 1, "DEC-569 Looks fine is in the audit log");
r = await as(ADMIN2, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [a.iid]);
ok((Array.isArray(r) ? r[0].j : r)?.result === "not_waiting", "DEC-569 a second Looks fine is a no-op");
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [other.iid]);
const j2 = Array.isArray(r) ? r[0].j : r;
const heldAfter = await q(`SELECT count(*)::int AS n FROM public.payout_holds WHERE helper_id = $1`, [SELLER]);
ok(j2?.released === true && j2.still_on_hold === false && heldAfter[0].n === 0,
   `DEC-569 Looks fine on the seller's last flagged sale lifts the check's hold (${JSON.stringify(j2)})`);
const rel = await q(`SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'payout_hold_released' AND target_id = $1`, [SELLER]);
ok(rel[0].n === 1, "DEC-569 the lifted hold is audited by admin_release_payout_hold");

const s2 = await sale({ title: "Bike", seller: SELLER2 });
await hold(SELLER2, "Admin hold: chargeback on a job");
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [s2.iid]);
const j3 = Array.isArray(r) ? r[0].j : r;
const s2held = await q(`SELECT count(*)::int AS n FROM public.payout_holds WHERE helper_id = $1`, [SELLER2]);
ok(j3?.result === "cleared" && j3.released === false && j3.still_on_hold === true && s2held[0].n === 1,
   "DEC-569 Looks fine never lifts an admin's own hold");

// DEC-569 review: Looks fine on a handed-over sale (item 'completed'). Its waiting sale keeps the hold on while
// another sale is cleared, and clearing it last lifts the check's hold.
const done4 = await sale({ title: "Crib", seller: SELLER4, itemStatus: "completed", orderStatus: "handed_over" });
const paid4 = await sale({ title: "Stroller", seller: SELLER4 });
await hold(SELLER4, CHECK_HOLD);
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [paid4.iid]);
const j4 = Array.isArray(r) ? r[0].j : r;
ok(j4?.result === "cleared" && j4.released === false && j4.still_on_hold === true,
   `DEC-569 review: a handed-over (completed) flagged sale of the seller still waiting keeps the hold (${JSON.stringify(j4)})`);
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [done4.iid]);
const j5 = Array.isArray(r) ? r[0].j : r;
const s4held = await q(`SELECT count(*)::int AS n FROM public.payout_holds WHERE helper_id = $1`, [SELLER4]);
const s4ok = await q(`SELECT admin_approved_at IS NOT NULL AS ok FROM public.declutter_items WHERE id = $1`, [done4.iid]);
ok(j5?.result === "cleared" && j5.released === true && s4held[0].n === 0 && s4ok[0]?.ok === true,
   `DEC-569 review: Looks fine approves a handed-over (completed) sale and lifts the hold (${JSON.stringify(j5)})`);
rows = await list();
ok(Array.isArray(rows) && !ids(rows).includes(done4.iid) && !ids(rows).includes(paid4.iid), "DEC-569 review: both cleared sales leave the list");

// Refund the buyer -> a problem (on the handed-over sale, item 'completed').
r = await as(BUYER, `SELECT public.declutter_admin_flagged_sale_to_problem($1) AS p`, [handed.iid]);
ok(/not_admin/.test(r?.error ?? ""), "DEC-569 Refund the buyer: a member is refused");
await q(`INSERT INTO public.user_roles VALUES ($1, 'admin')`, [BUYER]);
r = await as(BUYER, `SELECT public.declutter_admin_flagged_sale_to_problem($1) AS p`, [handed.iid]);
ok(/not_authorized/.test(r?.error ?? ""), "DEC-569 Refund the buyer: an admin who bought it is refused");
await q(`DELETE FROM public.user_roles WHERE user_id = $1 AND role = 'admin'`, [BUYER]);
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_to_problem($1) AS p`, [handed.iid]);
const pid = Array.isArray(r) ? r[0].p : null;
const prob = await q(`SELECT * FROM public.declutter_problems WHERE id = $1`, [pid]);
ok(prob[0]?.order_id === handed.oid && prob[0].reporter_side === "system" && prob[0].reason === "other" && prob[0].reporter_id === null
   && prob[0].note === "Louisiana Helpr is taking a second look at this item before the sale goes ahead. The money stays held until we decide.",
   `DEC-569 Refund the buyer opens a system problem with a note both sides can read (${JSON.stringify(prob[0] ?? r)})`);
// DEC-569 review: both sides of the order read this note, so it never carries the private check reason or an admin's
// choice; the flag goes in admin_audit_log only.
ok(prob[0] && !prob[0].note.includes("The automatic check didn't finish") && !/admin|refund|whose fault/i.test(prob[0].note),
   `DEC-569 the problem's note has no ai_flag_reason and no admin wording (${JSON.stringify(prob[0]?.note)})`);
const flagLog = await q(`SELECT details->>'flag' AS flag FROM public.admin_audit_log WHERE action = 'declutter_flagged_sale_to_problem'`);
ok(flagLog[0]?.flag === "The automatic check didn't finish.", "DEC-569 the flag still goes in admin_audit_log");
const told = await q(`SELECT user_id FROM public.notifications WHERE title = 'Louisiana Helpr is looking at this order' ORDER BY user_id`);
ok(told.length === 2 && told.some((t) => t.user_id === BUYER) && told.some((t) => t.user_id === SELLER3), "DEC-569 both sides are told");
r = await as(ADMIN2, `SELECT public.declutter_admin_flagged_sale_to_problem($1) AS p`, [handed.iid]);
const count = await q(`SELECT count(*)::int AS n FROM public.declutter_problems WHERE order_id = $1`, [handed.oid]);
ok(Array.isArray(r) && r[0].p === pid && count[0].n === 1, "DEC-569 a second tap returns the same problem, never a second one");
const audit2 = await q(`SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'declutter_flagged_sale_to_problem'`);
ok(audit2[0].n === 1, "DEC-569 Refund the buyer is audited once");
rows = await list();
ok(Array.isArray(rows) && rows.find((x) => x.item_id === handed.iid)?.problem_open === true, "DEC-569 the row says a problem is open");
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_looks_fine($1) AS j`, [handed.iid]);
ok(/problem_open/.test(r?.error ?? ""), "DEC-569 Looks fine waits for the open problem to be decided");
r = await as(ADMIN1, `SELECT public.declutter_admin_flagged_sale_to_problem($1) AS p`, [clean.iid]);
ok(/not_waiting/.test(r?.error ?? ""), "DEC-569 Refund the buyer refuses a sale that is not waiting on a check");

// Grants.
const acl = await q(`SELECT proname, proacl::text AS acl FROM pg_proc WHERE proname LIKE 'declutter_admin_flagged_sale%'`);
ok(acl.length === 3 && acl.every((x) => !/(^|[{,])anon=/.test(x.acl) && !/(^|[{,])=X/.test(x.acl)), `DEC-569 none is callable by anon or PUBLIC (${JSON.stringify(acl)})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

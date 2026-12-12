#!/usr/bin/env node
/**
 * PGlite proof for 20261212024256_ftud_h8_admin_shipping_and_managers.sql (FTUD-61, FTUD-62, FTUD-63).
 *
 *   node src/test/pglite/declutterAdminShippingAndManagersFtudH8.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAdminShippingAndManagersFtudH8.pglite.mjs  # RED: no such functions
 *
 * declutter_admin_order_extras: the shipment, ship-by and manager share of the orders asked for; admins only.
 * declutter_admin_shipping_trouble: a failed label, a missed ship-by and a stale in-transit parcel; never a fine one,
 *   a delivered one or test data unless asked.
 * declutter_admin_claimable_orders: a refunded shipped order with no claim; never one with a claim, a pickup order, an
 *   unrefunded one or test data.
 * declutter_admin_member_managers: both sides of a member's grants. declutter_admin_end_manager_grant: ends an active
 *   grant, audits, tells both; a second tap is a no-op; refuses a non-admin, an admin who is part of it, an empty note.
 * Stubbed, and said so: declutter_order_items_named, declutter_manager_share_cents (500), declutter_manager_first_name,
 * declutter_notify (a row insert), has_role, member_display_name, is_test_subject. declutter_ship_by is its real body.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261212024256_ftud_h8_admin_shipping_and_managers.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the functions do not exist (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ADMIN1, ADMIN2, TESTER, MANAGER] = [1, 2, 3, 4, 5, 6].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid NOT NULL, type text, title text, message text, link text);
CREATE TABLE public.admin_audit_log (id serial PRIMARY KEY, admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL, handover text NOT NULL DEFAULT 'ship',
  is_seed boolean NOT NULL DEFAULT false, paid_at timestamptz DEFAULT now(), total_cents integer NOT NULL DEFAULT 2695);
CREATE TABLE public.shipments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), declutter_order_id uuid, service text NOT NULL DEFAULT 'usps_ground_advantage',
  label_state text NOT NULL DEFAULT 'bought', tracking_code text, tracking_status text, accepted_at timestamptz, delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), executed_at timestamptz);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.shipping_claim_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid);
CREATE TABLE public.declutter_order_manager_shares (order_id uuid PRIMARY KEY, manager_id uuid);
CREATE TABLE public.declutter_manager_grants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, manager_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'offered', share_type text NOT NULL DEFAULT 'percent', share_pct integer DEFAULT 20, share_cents integer,
  created_at timestamptz NOT NULL DEFAULT now(), responded_at timestamptz, ended_at timestamptz, ended_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(p_user uuid, p_role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user AND r.role = p_role::text) $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(split_part(btrim(p_full), ' ', 1), ''), p_fallback) $$;
CREATE TABLE public.test_list (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_list t WHERE t.user_id = p) $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_order_items_named(p_order_id uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'Lamp' $$;
CREATE FUNCTION public.declutter_manager_share_cents(p_order_id uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 500 $$;
CREATE FUNCTION public.declutter_manager_first_name(p uuid) RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT COALESCE(split_part((SELECT full_name FROM public.profiles WHERE user_id = p), ' ', 1), 'Someone') $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $fn$
  INSERT INTO public.notifications (user_id, type, title, message, link) SELECT p_user, p_type, p_title, p_message, p_link WHERE p_user IS NOT NULL;
$fn$;
CREATE FUNCTION public.declutter_ship_by(p_paid timestamptz) RETURNS timestamptz LANGUAGE plpgsql STABLE AS $fn$
DECLARE d date; n integer := 0;
BEGIN
  IF p_paid IS NULL THEN RETURN NULL; END IF;
  d := (p_paid AT TIME ZONE 'America/Chicago')::date;
  WHILE n < 3 LOOP d := d + 1; IF extract(isodow FROM d) < 6 THEN n := n + 1; END IF; END LOOP;
  RETURN ((d + 1)::timestamp AT TIME ZONE 'America/Chicago') - interval '1 second';
END; $fn$;
INSERT INTO public.profiles VALUES ('${BUYER}', 'Annie Buyer'), ('${SELLER}', 'Sam Seller'), ('${TESTER}', 'Test Person'), ('${MANAGER}', 'Mona Manager');
INSERT INTO public.user_roles VALUES ('${ADMIN1}', 'admin'), ('${ADMIN2}', 'admin'), ('${SELLER}', 'admin');
INSERT INTO public.test_list VALUES ('${TESTER}');
`);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
const as = async (uid, sql, params) => { await db.query(`SELECT set_config('test.uid', $1, false)`, [uid ?? ""]); return q(sql, params); };
let n = 100;
async function order({ status = "paid", handover = "ship", seller = SELLER, paidDaysAgo = 0, seed = false, ship = {} } = {}) {
  const oid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, is_seed, paid_at) VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(days => $7))`,
    [oid, BUYER, seller, status, handover, seed, paidDaysAgo]);
  if (ship !== null) {
    await q(`INSERT INTO public.shipments (declutter_order_id, label_state, tracking_code, tracking_status, accepted_at, delivered_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(days => $7))`,
      [oid, ship.label ?? "bought", ship.code ?? "9400TEST", ship.status ?? null, ship.accepted ? new Date(Date.now() - 86400000 * 6).toISOString() : null,
       ship.delivered ? new Date().toISOString() : null, ship.staleDays ?? 0]);
  }
  return oid;
}

// declutter_admin_order_extras
const shipped = await order({ ship: { status: "in_transit", accepted: true } });
await q(`INSERT INTO public.declutter_order_manager_shares VALUES ($1, $2)`, [shipped, MANAGER]);
const extras = await as(ADMIN1, `SELECT * FROM public.declutter_admin_order_extras(ARRAY[$1]::uuid[])`, [shipped]);
ok(Array.isArray(extras) && extras.length === 1 && extras[0].tracking_code === "9400TEST" && extras[0].tracking_status === "in_transit"
  && extras[0].ship_by !== null && extras[0].manager_name === "Mona" && extras[0].manager_share_cents === 500,
  `order extras: tracking, ship-by, manager and share  (${JSON.stringify(extras).slice(0, 200)})`);
const extrasBuyer = await as(BUYER, `SELECT * FROM public.declutter_admin_order_extras(ARRAY[$1]::uuid[])`, [shipped]);
ok(extrasBuyer?.error?.includes("not_admin"), "order extras refuses a non-admin");

// declutter_admin_shipping_trouble
const labelFailed = await order({ ship: { label: "failed", code: null } });
const missed = await order({ paidDaysAgo: 10, ship: { label: "bought" } });
const stale = await order({ paidDaysAgo: 12, ship: { status: "in_transit", accepted: true, staleDays: 6 } });
const fine = await order({ ship: { status: "in_transit", accepted: true } });
const delivered = await order({ paidDaysAgo: 12, ship: { status: "delivered", accepted: true, delivered: true, staleDays: 6 } });
const testMissed = await order({ paidDaysAgo: 10, seller: TESTER, ship: {} });
const trouble = await as(ADMIN1, `SELECT order_id, trouble FROM public.declutter_admin_shipping_trouble(false)`);
const t = Object.fromEntries((Array.isArray(trouble) ? trouble : []).map((r) => [r.order_id, r.trouble]));
ok(t[labelFailed] === "label_failed", "trouble: a failed label");
ok(t[missed] === "ship_by_missed", "trouble: the ship-by passed with no carrier scan");
ok(t[stale] === "no_scan", "trouble: in the mail with no update for 5 days");
ok(!(fine in t) && !(delivered in t) && !(shipped in t), "trouble: a fine or delivered parcel is not listed");
ok(!(testMissed in t), "trouble: test data left out");
const troubleTest = await as(ADMIN1, `SELECT order_id FROM public.declutter_admin_shipping_trouble(true)`);
ok(Array.isArray(troubleTest) && troubleTest.some((r) => r.order_id === testMissed), "trouble: test data shows when asked");
ok((await as(BUYER, `SELECT * FROM public.declutter_admin_shipping_trouble(false)`))?.error?.includes("not_admin"), "trouble refuses a non-admin");

// declutter_admin_claimable_orders
const lost = await order({ status: "refunded", ship: { status: "in_transit", accepted: true } });
await q(`INSERT INTO public.declutter_refunds (order_id, reason) VALUES ($1, 'admin_no_fault')`, [lost]);
await q(`INSERT INTO public.declutter_problems (order_id, reason) VALUES ($1, 'not_received')`, [lost]);
const damaged = await order({ status: "handed_over", ship: { status: "delivered", accepted: true, delivered: true } });
await q(`INSERT INTO public.declutter_refunds (order_id, reason) VALUES ($1, 'not_as_described')`, [damaged]);
const claimed = await order({ status: "refunded", ship: {} });
await q(`INSERT INTO public.shipping_claim_payouts (order_id) VALUES ($1)`, [claimed]);
const pickup = await order({ status: "refunded", handover: "pickup", ship: null });
const handedNoRefund = await order({ status: "handed_over", ship: { delivered: true, accepted: true, status: "delivered" } });
const testLost = await order({ status: "refunded", seller: TESTER, ship: {} });
const claimable = await as(ADMIN1, `SELECT order_id, problem_reason, seller_name FROM public.declutter_admin_claimable_orders(false)`);
const c = Object.fromEntries((Array.isArray(claimable) ? claimable : []).map((r) => [r.order_id, r]));
ok(c[lost]?.problem_reason === "not_received" && c[lost]?.seller_name === "Sam", "claimable: a refunded lost parcel, with its problem and seller");
ok(!!c[damaged], "claimable: handed over with a not-as-described refund");
ok(!c[claimed] && !c[pickup] && !c[handedNoRefund] && !c[testLost], "claimable: never one with a claim, a pickup, an unrefunded one or test data");
ok((await as(BUYER, `SELECT * FROM public.declutter_admin_claimable_orders(false)`))?.error?.includes("not_admin"), "claimable refuses a non-admin");

// declutter_admin_member_managers + declutter_admin_end_manager_grant
const [g] = await q(`INSERT INTO public.declutter_manager_grants (seller_id, manager_id, status, responded_at) VALUES ($1, $2, 'active', now()) RETURNING id`, [BUYER, MANAGER]);
const forSeller = await as(ADMIN1, `SELECT * FROM public.declutter_admin_member_managers($1)`, [BUYER]);
ok(Array.isArray(forSeller) && forSeller[0]?.role === "managed_by" && forSeller[0]?.other_name === "Mona" && forSeller[0]?.status === "active", "managers: the seller sees who manages them");
const forManager = await as(ADMIN1, `SELECT * FROM public.declutter_admin_member_managers($1)`, [MANAGER]);
ok(Array.isArray(forManager) && forManager[0]?.role === "manages" && forManager[0]?.other_name === "Annie", "managers: the manager's page shows whose items");
ok((await as(BUYER, `SELECT * FROM public.declutter_admin_member_managers($1)`, [BUYER]))?.error?.includes("not_admin"), "managers refuses a non-admin");
ok((await as(MANAGER, `SELECT public.declutter_admin_end_manager_grant($1, 'x')`, [g.id]))?.error?.includes("not_admin"), "end refuses a non-admin");
ok((await as(ADMIN1, `SELECT public.declutter_admin_end_manager_grant($1, '  ')`, [g.id]))?.error?.includes("invalid_note"), "end refuses an empty note");
const [g2] = await q(`INSERT INTO public.declutter_manager_grants (seller_id, manager_id, status) VALUES ($1, $2, 'active') RETURNING id`, [SELLER, MANAGER]);
ok((await as(SELLER, `SELECT public.declutter_admin_end_manager_grant($1, 'mine')`, [g2.id]))?.error?.includes("not_authorized"), "end refuses an admin who is part of the grant");
const ended = await as(ADMIN1, `SELECT public.declutter_admin_end_manager_grant($1, 'Seller says the manager kept the money') AS r`, [g.id]);
ok(ended?.[0]?.r === "ended", "end: an active grant ends");
const row = (await q(`SELECT status, ended_by FROM public.declutter_manager_grants WHERE id = $1`, [g.id]))[0];
ok(row?.status === "ended" && row?.ended_by === ADMIN1, "end: status ended, ended_by the admin");
const audit = await q(`SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'declutter_manager_grant_ended' AND target_id = $1`, [g.id]);
ok(audit[0]?.n === 1, "end: audited once");
const told = await q(`SELECT user_id FROM public.notifications WHERE title LIKE 'Louisiana Helpr ended%'`);
ok(told.length === 2 && told.some((r) => r.user_id === BUYER) && told.some((r) => r.user_id === MANAGER), "end: both people told");
const again = await as(ADMIN2, `SELECT public.declutter_admin_end_manager_grant($1, 'again') AS r`, [g.id]);
ok(again?.[0]?.r === "ended" && (await q(`SELECT count(*)::int AS n FROM public.admin_audit_log`))[0].n === 1, "end: a second tap changes nothing");

console.log(`\n${pass} passed, ${fail} failed`);
console.log(fail === 0 ? "ALL PASS" : "FAILURES");
process.exit(fail === 0 ? 0 : 1);

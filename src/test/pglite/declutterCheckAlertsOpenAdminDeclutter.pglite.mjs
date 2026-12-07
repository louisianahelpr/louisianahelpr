#!/usr/bin/env node
/**
 * PGlite proof for 20261207110215_declutter_check_alerts_open_admin_declutter.sql (fix queue 12-03 Q1-05, DEC-569
 * review): the admin alerts "A sold Declutter listing failed its check" (declutter_record_ai_check) and "A sold
 * Declutter listing was never checked" (declutter_hold_unchecked_listings) open Admin > Declutter, where "Sales waiting
 * on a check" can refund the buyer or lift the hold, not Payouts (which can only lift the hold).
 *
 *   node src/test/pglite/declutterCheckAlertsOpenAdminDeclutter.pglite.mjs                                  # ALL PASS
 *   DECLUTTER_ALERT_MIGRATION=skip node src/test/pglite/declutterCheckAlertsOpenAdminDeclutter.pglite.mjs   # RED: old bodies, old link
 *
 * 1. Each restated body equals its previous definition (20261109224952) except the link: the diff is the one string.
 * 2. Each function runs (the new migration applied 3x, replay-safe) and every admin's alert row carries
 *    /admin?view=declutter; the seller's hold still goes on. A test account's sale still alerts no admin.
 * declutter_notify and is_test_subject (their own proofs) are stubbed. pglite is loaded from ~/.lh-pglite (CLAUDE.md).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const OLD = readFileSync(url("20261109224952_notices_card_fee_and_our_team.sql"), "utf8");
const NEW = readFileSync(url("20261207110215_declutter_check_alerts_open_admin_declutter.sql"), "utf8");
const skip = process.env.DECLUTTER_ALERT_MIGRATION === "skip";
if (skip) console.log("DECLUTTER_ALERT_MIGRATION=skip: the previous bodies run (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

/** The CREATE ... FUNCTION public.<name>( statement plus its REVOKE/GRANT lines, from one migration's text. */
function fnBlock(sql, name) {
  const at = sql.search(new RegExp(String.raw`CREATE OR REPLACE FUNCTION public\.${name}\(`));
  if (at < 0) throw new Error(`no ${name}`);
  const grant = sql.indexOf(`GRANT EXECUTE ON FUNCTION public.${name}(`, at);
  return sql.slice(at, sql.indexOf("\n", grant) + 1);
}
const FNS = ["declutter_record_ai_check", "declutter_hold_unchecked_listings"];
for (const name of FNS) {
  const before = fnBlock(OLD, name);
  const after = fnBlock(NEW, name);
  ok(after.replace("'/admin?view=declutter'", "'/admin?view=payouts'") === before && after !== before,
     `${name}: the restated body is the previous one word for word except the link`);
  ok(!after.includes("/admin?view=payouts"), `${name}: no link to Payouts is left`);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [SELLER, ADMIN1, ADMIN2, BUYER, TESTER, SELLER2] = [1, 2, 3, 4, 5, 6].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text NOT NULL, title text, description text,
  category text, live_at timestamptz, admin_approved_at timestamptz, updated_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_check_attempts int DEFAULT 0,
  ai_flag_reason text, updated_at timestamptz);
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, close_reason text, closed_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, buyer_id uuid,
  status text, closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.payout_holds (helper_id uuid PRIMARY KEY, reason text, held_by uuid, held_at timestamptz);
CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.sent (user_id uuid, title text);
CREATE TABLE public.test_list (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.test_list t WHERE t.user_id = u) $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.sent VALUES (p_user, p_title) $$;
INSERT INTO public.user_roles VALUES ('${ADMIN1}', 'admin'), ('${ADMIN2}', 'admin'), ('${BUYER}', 'user');
INSERT INTO public.test_list VALUES ('${TESTER}');
`);
if (skip) {
  for (const name of FNS) await db.exec(fnBlock(OLD, name));
} else {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}

const q = async (sql, params) => (await db.query(sql, params)).rows;
let n = 100;
async function soldItem({ seller = SELLER, attempts = 0, title = "Oak dresser" } = {}) {
  const iid = id(++n);
  const oid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, status) VALUES ($1, 'paid')`, [oid]);
  await q(`INSERT INTO public.declutter_items (id, seller_id, status, title, description, category, live_at)
           VALUES ($1, $2, 'sold', $3, 'Solid wood', 'furniture', now() - interval '1 hour')`, [iid, seller, title]);
  await q(`INSERT INTO public.declutter_item_private (item_id, ai_check_attempts) VALUES ($1, $2)`, [iid, attempts]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id, buyer_id, status) VALUES ($1, $2, $3, 'paid')`, [iid, oid, BUYER]);
  return iid;
}
const alerts = (title) => q(`SELECT user_id, link FROM public.notifications WHERE title = $1 ORDER BY user_id`, [title]);
const held = async (who) => (await q(`SELECT count(*)::int AS n FROM public.payout_holds WHERE helper_id = $1`, [who]))[0].n;

// declutter_record_ai_check: a flag after a buyer paid.
{
  const iid = await soldItem();
  await q(`SELECT public.declutter_record_ai_check($1, $2, '{}'::uuid[], 'Oak dresser', 'Solid wood', 'furniture', 'A weapon in the photo')`, [iid, SELLER]);
  const rows = await alerts("A sold Declutter listing failed its check");
  ok(rows.length === 2 && rows.every((r) => r.link === "/admin?view=declutter") && rows.some((r) => r.user_id === ADMIN1) && rows.some((r) => r.user_id === ADMIN2),
     `DEC-569 review: "failed its check" reaches every admin with /admin?view=declutter (${JSON.stringify(rows)})`);
  ok(await held(SELLER) === 1, "DEC-569 review: the seller's payouts are still held after a late flag");
}
// declutter_hold_unchecked_listings: a sold listing whose check failed 3 times.
{
  await soldItem({ seller: SELLER2, attempts: 3, title: "Lamp" });
  const ran = (await q(`SELECT public.declutter_hold_unchecked_listings() AS n`))[0].n;
  const rows = await alerts("A sold Declutter listing was never checked");
  ok(ran === 1 && rows.length === 2 && rows.every((r) => r.link === "/admin?view=declutter"),
     `DEC-569 review: "was never checked" reaches every admin with /admin?view=declutter (${JSON.stringify({ ran, rows })})`);
  ok(await held(SELLER2) === 1, "DEC-569 review: the seller's payouts are still held when the check never finished");
}
// A test account's sale still alerts no admin (owner 2026-10-30); the link change touched nothing else.
{
  const before = (await q(`SELECT count(*)::int AS n FROM public.notifications`))[0].n;
  const iid = await soldItem({ seller: TESTER, title: "Test sofa" });
  await q(`SELECT public.declutter_record_ai_check($1, $2, '{}'::uuid[], 'Test sofa', 'Solid wood', 'furniture', 'Flagged')`, [iid, TESTER]);
  const after = (await q(`SELECT count(*)::int AS n FROM public.notifications`))[0].n;
  ok(after === before && await held(TESTER) === 1, "a test account's flagged sale is held but alerts no admin");
}
const acl = await q(`SELECT proname, proacl::text AS acl FROM pg_proc WHERE proname = ANY($1)`, [FNS]);
ok(acl.length === 2 && acl.every((x) => /service_role=X/.test(x.acl) && !/(^|[{,])(anon|authenticated)=/.test(x.acl) && !/(^|[{,])=X/.test(x.acl)),
   `grants restated: service_role only (${JSON.stringify(acl)})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

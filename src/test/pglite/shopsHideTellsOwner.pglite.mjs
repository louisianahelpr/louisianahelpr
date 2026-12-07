#!/usr/bin/env node
/**
 * PGlite proof for 20261206204013_shops_hide_always_tells_owner.sql (fix queue 12-03 Q2-06, SHO-041 part 3): hiding a
 * shop always tells its owner why, with or without open orders, and showing it again says so. A repeat hide sends
 * nothing new. The order step (refunds, declines, the "Open orders closed" notice) is unchanged.
 *
 *   node src/test/pglite/shopsHideTellsOwner.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHideTellsOwner.pglite.mjs # RED: the old shops_admin_set_hidden
 *   MUTANT=<name> node ...                                                  # each must FAIL
 *
 * Harness copied from shopsHideRefunds.pglite.mjs (same stubs, said there): shop_lock_open_charged_order and
 * shop_refund_fee_policy verbatim; shop_write_refund, has_role, auth.uid() and declutter_notify stubbed.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261206204013_shops_hide_always_tells_owner.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const MUTANTS = {
  onlyWithOrders: ["  IF p_hidden AND NOT v_was_hidden THEN", "  IF p_hidden AND NOT v_was_hidden AND v_refunded + v_closed > 0 THEN"],
  noReason: ["             rtrim(left(btrim(p_reason), 500), '.')),", "             'a rule'),"],
  noUnhide: ["  ELSIF NOT p_hidden AND v_was_hidden THEN", "  ELSIF false THEN"],
  everyHide: ["  IF p_hidden AND NOT v_was_hidden THEN", "  IF p_hidden THEN"],
};

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `6e0b6e0c-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), OWNER = U(2), BUYER = U(3), SHOP = U(4), SHOP2 = U(5);

function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  const end = t.indexOf(`\n${tag}`, open) + 1 + tag.length;
  return t.slice(s, end) + ";";
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(p uuid, r text) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p AND role = r) $f$;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, hidden_at timestamptz, hidden_by uuid, hidden_reason text,
  updated_at timestamptz);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text NOT NULL, captured_at timestamptz, close_reason text, closed_at timestamptz, ready_date date DEFAULT current_date,
  is_digital boolean NOT NULL DEFAULT false, stripe_payment_intent_id text, total_cents integer NOT NULL DEFAULT 2000);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz);
CREATE FUNCTION public.shop_order_unaccounted_hand_refund(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text,
  card_fee_cents integer, kept_cents integer, tax_kept_cents integer, refund_cents integer, note text);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE TABLE public.stock_back (order_id uuid);
CREATE FUNCTION public.shop_return_stock(p uuid) RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.stock_back VALUES (p) $f$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, ti, m) $f$;
${fnFrom("20261108184654_shops_preorders.sql", "shop_refund_fee_policy")}
CREATE FUNCTION public.shop_write_refund(p uuid, reason text, note text) RETURNS public.shop_refunds LANGUAGE plpgsql AS $f$
DECLARE r public.shop_refunds; v_pol text := public.shop_refund_fee_policy(reason); v_total integer;
BEGIN
  SELECT total_cents INTO v_total FROM public.shop_orders WHERE id = p;
  INSERT INTO public.shop_refunds (order_id, reason, fee_policy, card_fee_cents, kept_cents, tax_kept_cents, refund_cents, note)
  VALUES (p, reason, v_pol, 30, CASE WHEN v_pol = 'keep_card_fee' THEN 30 ELSE 0 END, 0,
          v_total - CASE WHEN v_pol = 'keep_card_fee' THEN 30 ELSE 0 END, note) RETURNING * INTO r;
  RETURN r;
END $f$;
${fnFrom("20261109224952_notices_card_fee_and_our_team.sql", "shop_lock_open_charged_order")}
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${OWNER}', 'Mimi''s Kitchen'), ('${SHOP2}', '${OWNER}', 'Second');
`);
if (skip) {
  await db.exec(fnFrom("20261112074135_shops_hide_refunds_open_orders.sql", "shops_admin_set_hidden"));
} else {
  let mig = readFileSync(MIG_DIR + THIS, "utf8");
  const M = process.env.MUTANT ?? "";
  if (M) {
    const m = MUTANTS[M];
    if (!m || mig.split(m[0]).length !== 2) throw new Error(`mutant ${M} did not apply`);
    mig = mig.replace(m[0], m[1]);
  }
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}

const q = async (s) => (await db.query(s)).rows;
const order = async (shop, status, captured) =>
  (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, captured_at, stripe_payment_intent_id)
    VALUES ('${shop}', '${BUYER}', '${OWNER}', '${status}', ${captured ? "now()" : "NULL"}, 'pi_x') RETURNING id`))[0].id;
const hide = async (shop, hidden = true, reason = "Selling alcohol.") => {
  await db.exec(`SELECT set_config('test.uid', '${ADMIN}', false)`);
  try { await q(`SELECT public.shops_admin_set_hidden('${shop}', ${hidden}, ${hidden ? `'${reason}'` : "NULL"})`); return null; } catch (e) { return e.message; }
};
const ownerNotices = async () => q(`SELECT title, message FROM public.notices WHERE user_id = '${OWNER}'`);

try {
  // A shop with NO open orders.
  check(await hide(SHOP) === null, "the hide goes through");
  let n = await ownerNotices();
  check(n.length === 1 && n[0].title === "Your shop is hidden", "SHO-041: hiding a shop with no open orders tells its owner", JSON.stringify(n));
  check(n[0]?.message === "Louisiana Helpr hid your shop. Why: Selling alcohol. You can still fix its details on My shop. Contact support if you think this is a mistake.",
    "SHO-041: the notice says why (the admin's reason, one period)", n[0]?.message ?? "");
  await hide(SHOP);
  check((await ownerNotices()).length === 1, "SHO-041: a repeat hide sends nothing new");
  await hide(SHOP, false);
  n = await ownerNotices();
  check(n.length === 2 && n[1].title === "Your shop is showing again" && /shows your shop again/.test(n[1].message),
    "SHO-041: Show again tells the owner", JSON.stringify(n));
  await hide(SHOP, false);
  check((await ownerNotices()).length === 2, "SHO-041: Show again of a showing shop sends nothing");

  // A shop WITH open orders: the order step and its notice are unchanged, and the reason notice comes too.
  await db.exec(`DELETE FROM public.notices`);
  const charged = await order(SHOP2, "accepted", true);
  const held = await order(SHOP2, "held", false);
  check(await hide(SHOP2) === null, "the hide with open orders goes through");
  const st = async (id) => (await q(`SELECT status FROM public.shop_orders WHERE id = '${id}'`))[0].status;
  check(await st(charged) === "refunded" && await st(held) === "declined", "the order step is unchanged (refunded, declined)");
  n = await ownerNotices();
  check(n.some((x) => x.title === "Open orders closed" && /1 refunded to the buyers in full and 1 not charged/.test(x.message))
    && n.some((x) => x.title === "Your shop is hidden"), "SHO-041: the owner gets the orders notice AND the reason", JSON.stringify(n));
  const audit = await q(`SELECT action FROM public.admin_audit_log ORDER BY action`);
  check(audit.filter((a) => a.action === "shop_hidden").length === 3 && audit.filter((a) => a.action === "shop_unhidden").length === 2,
    "every hide and unhide is still in the audit log", JSON.stringify(audit));
} catch (e) {
  check(false, `threw: ${e.message}`);
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

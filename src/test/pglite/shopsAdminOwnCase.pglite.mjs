#!/usr/bin/env node
/**
 * PGlite proof for 20261216121600_shops_admin_own_case.sql (deep audit Shops 12-03, SHO-421).
 *
 * An admin who is the order's buyer or seller is refused 'own_case' by shops_admin_give_strike, shops_admin_pay_shop
 * and shops_admin_refund_order, and an admin removing their own strike by shops_admin_remove_strike. Another admin
 * gets past the new check (the stubs below record that the old body ran on).
 *
 *   node src/test/pglite/shopsAdminOwnCase.pglite.mjs                    # ALL OK (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAdminOwnCase.pglite.mjs # RED (the old bodies, cut verbatim)
 *
 * Stubs: has_role (public.admins), shop_give_strike (inserts a strike), shop_lock_open_charged_order (returns the
 * row), shop_complete_handover, shop_write_refund (a zero refund row), declutter_notify, shop_active_strike_count.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261216121600_shops_admin_own_case.sql`, "utf8");

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN_BUYER = U(1), ADMIN_OTHER = U(2), SELLER = U(3), SHOP = U(10), ORDER = U(20), STRIKE = U(30), OTHER_STRIKE = U(31);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE public.admins (id uuid PRIMARY KEY);
  CREATE FUNCTION public.has_role(p uuid, r text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.admins WHERE id = p) $$;
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text, close_reason text,
    closed_at timestamptz, ready_date date DEFAULT '2026-12-20');
  CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text,
    order_id uuid, removed_at timestamptz, removed_by uuid, removed_note text, member_note text);
  CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_cents int DEFAULT 0, kept_cents int DEFAULT 0,
    tax_kept_cents int DEFAULT 0, fee_policy text DEFAULT 'x', card_fee_cents int DEFAULT 0);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE FUNCTION public.shop_give_strike(p_user uuid, p_side text, p_reason text, p_order uuid) RETURNS uuid LANGUAGE sql AS
    $$ INSERT INTO public.shop_strikes (user_id, offender_side, reason, order_id) VALUES (p_user, p_side, p_reason, p_order) RETURNING id $$;
  CREATE FUNCTION public.shop_active_strike_count(p uuid) RETURNS int LANGUAGE sql AS $$ SELECT count(*)::int FROM public.shop_strikes WHERE user_id = p AND removed_at IS NULL $$;
  CREATE FUNCTION public.shop_lock_open_charged_order(p uuid, b boolean) RETURNS public.shop_orders LANGUAGE sql AS $$ SELECT * FROM public.shop_orders WHERE id = p $$;
  CREATE FUNCTION public.shop_complete_handover(p uuid, how text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('paid', true) $$;
  CREATE FUNCTION public.shop_write_refund(p uuid, r text, n text) RETURNS public.shop_refunds LANGUAGE sql AS $$ INSERT INTO public.shop_refunds DEFAULT VALUES RETURNING * $$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ SELECT $$;
  INSERT INTO public.admins VALUES ('${ADMIN_BUYER}'), ('${ADMIN_OTHER}');
  INSERT INTO public.shop_orders (id, shop_id, buyer_id, seller_id, status) VALUES ('${ORDER}', '${SHOP}', '${ADMIN_BUYER}', '${SELLER}', 'accepted');
  INSERT INTO public.shop_strikes (id, user_id, offender_side, reason) VALUES ('${STRIKE}', '${ADMIN_BUYER}', 'buyer', 'x'), ('${OTHER_STRIKE}', '${SELLER}', 'shop', 'x');
`);
await db.exec([
  cutFn("20261206202741_shops_my_strikes_notes_and_strike_links.sql", "shops_admin_give_strike"),
  cutFn("20261206202741_shops_my_strikes_notes_and_strike_links.sql", "shops_admin_remove_strike"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shops_admin_pay_shop"),
  cutFn("20261109224952_notices_card_fee_and_our_team.sql", "shops_admin_refund_order"),
].join("\n"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const as = async (uid, sql, params = []) => {
  await db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
  try { return { rows: (await db.query(sql, params)).rows, err: null }; } catch (e) { return { rows: [], err: e.message }; }
  finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
};
const own = (r) => /own_case/.test(r.err ?? "");

let r = await as(ADMIN_BUYER, `SELECT public.shops_admin_give_strike($1, 'shop', 'their fault')`, [ORDER]);
ok("SHO-421 an admin cannot strike the other side of their own order", own(r), r.err ?? "given");
r = await as(ADMIN_BUYER, `SELECT public.shops_admin_remove_strike($1, 'mine')`, [STRIKE]);
ok("SHO-421 an admin cannot remove their own strike", own(r), r.err ?? "removed");
r = await as(ADMIN_BUYER, `SELECT public.shops_admin_pay_shop($1, 'paid')`, [ORDER]);
ok("SHO-421 an admin cannot pay the shop on their own order", own(r), r.err ?? "paid");
r = await as(ADMIN_BUYER, `SELECT public.shops_admin_refund_order($1, 'problem_no_fault', 'refund me')`, [ORDER]);
ok("SHO-421 an admin cannot refund their own order", own(r), r.err ?? "refunded");

r = await as(ADMIN_OTHER, `SELECT public.shops_admin_give_strike($1, 'shop', 'their fault')`, [ORDER]);
ok("SHO-421 another admin can still give the strike", !r.err, r.err ?? "");
r = await as(ADMIN_OTHER, `SELECT public.shops_admin_remove_strike($1, 'wrong')`, [STRIKE]);
ok("SHO-421 another admin can still remove that strike", !r.err, r.err ?? "");
r = await as(ADMIN_BUYER, `SELECT public.shops_admin_remove_strike($1, 'not mine')`, [OTHER_STRIKE]);
ok("SHO-421 an admin can still remove someone else's strike", !r.err, r.err ?? "");
r = await as(ADMIN_OTHER, `SELECT public.shops_admin_pay_shop($1, 'paid')`, [ORDER]);
ok("SHO-421 another admin can still pay the shop", !r.err, r.err ?? "");
r = await as(ADMIN_OTHER, `SELECT public.shops_admin_refund_order($1, 'problem_no_fault', 'refund')`, [ORDER]);
ok("SHO-421 another admin can still refund", !r.err, r.err ?? "");

console.log(failed ? `\n${failed} FAILED` : "\nALL OK");
process.exit(failed ? 1 : 0);

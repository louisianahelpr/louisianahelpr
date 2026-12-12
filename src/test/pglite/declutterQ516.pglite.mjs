#!/usr/bin/env node
/**
 * PGlite proof for 20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice (fix queue Q5-16).
 *   DEC-398  trades ($0 lines with swap_id) do not count toward "up to 3 free items" (2026-12-11): declutter_request_free and the
 *            reopen trigger's count.
 *   DEC-587  a Declutter problem alert opens '/admin?view=declutter' (declutter_withdraw_problem, run for real).
 *
 *   node src/test/pglite/declutterQ516.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterQ516.pglite.mjs  # RED: the bodies from before this migration
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/declutterQ516.pglite.mjs
 *
 * The "before" bodies are the newest earlier definitions, read verbatim. Leaf helpers are stubs shaped as the bodies
 * call them. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql";
const mig = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}${NEW_FILE}`, "utf8");
const fnFrom = (file, name) => {
  const src = readFileSync(`${MIG_DIR}${file}`, "utf8");
  const m = src.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?AS (\\$[a-z_]*\\$)\\n[\\s\\S]*?\\1\\s*;`));
  if (!m) throw new Error(`no ${name} in ${file}`);
  return m[0];
};
const before = {
  request: fnFrom("20261103220428_q2390_publish_manager_takedown_return_problem_free_request_not_found_is_404.sql", "declutter_request_free"),
  reopen: fnFrom("20261031211922_free_claim_fee_then_id_restated.sql", "declutter_free_asks_reopen_on_back_up"),
  withdraw: fnFrom("20261109224952_notices_card_fee_and_our_team.sql", "declutter_withdraw_problem"),
};

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };

const db = new PGlite();
const SELLER = "11111111-1111-4111-8111-111111111111", ME = "22222222-2222-4222-8222-222222222222";
const ADMIN = "55555555-5555-4555-8555-555555555555";
const ITEM = "c0000000-0000-4000-8000-000000000001";
const ORDER = "a0000000-0000-4000-8000-000000000001", PROBLEM = "b0000000-0000-4000-8000-000000000001";
await db.exec(`
set timezone = 'UTC';
set check_function_bodies = off;
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table public.profiles(user_id uuid, full_name text);
create table public.declutter_items(id uuid primary key, seller_id uuid, current_price_cents int, status text, sale_mode text, is_seed boolean, title text);
create table public.declutter_free_pauses(user_id uuid, free_blocked_until timestamptz);
create table public.declutter_free_requests(id uuid primary key default gen_random_uuid(), item_id uuid, requester_id uuid, seller_id uuid,
  status text not null default 'open', created_at timestamptz default now(), closed_at timestamptz);
create table public.declutter_orders(id uuid primary key, buyer_id uuid, seller_id uuid, status text, paid_with text);
create table public.declutter_cart_items(id uuid primary key default gen_random_uuid(), buyer_id uuid, price_cents int, status text,
  checkout_by timestamptz, order_id uuid, swap_id uuid);
create table public.declutter_problems(id uuid primary key, order_id uuid, reporter_id uuid, reporter_side text, status text, withdrawn_at timestamptz);
create table public.declutter_refund_requests(id bigserial, problem_id uuid, status text, return_agreed_at timestamptz);
create table public.declutter_handovers(order_id uuid, no_show_reported_at timestamptz, no_show_answer_by timestamptz);
create table public.user_roles(user_id uuid, role text);
create table public.notices(user_id uuid, kind text, title text, message text, link text);
create function public.require_feature(text) returns void language sql as $$ select $$;
create function public.is_caller_banned() returns boolean language sql stable as $$ select false $$;
create function public.declutter_assert_member(boolean) returns uuid language sql stable as $$ select auth.uid() $$;
create function public.are_users_blocked(uuid, uuid) returns boolean language sql stable as $$ select false $$;
create function public.declutter_seller_out(uuid) returns boolean language sql stable as $$ select false $$;
create function public.seed_hidden_for(uuid) returns boolean language sql stable as $$ select false $$;
create function public.declutter_free_rules() returns jsonb language sql stable as $$ select '{"max_open_claims":3}'::jsonb $$;
create function public.member_display_name(text, text) returns text language sql stable as $$ select coalesce(\$1, \$2) $$;
create function public.declutter_lock_order(p uuid) returns public.declutter_orders language sql as $$ select * from public.declutter_orders where id = p $$;
create function public.declutter_order_side(p_buyer uuid, p_seller uuid, p_uid uuid) returns text language sql stable as $$
  select case when p_uid = p_buyer then 'buyer' when p_uid = p_seller then 'seller' end $$;
create function public.declutter_order_items_named(uuid) returns text language sql stable as $$ select '"Oak chair"' $$;
create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language sql as $$ insert into public.notices values (p_user, p_type, p_title, p_message, p_link) $$;
insert into profiles values ('${ME}', 'Pat Guidry');
insert into declutter_items values ('${ITEM}', '${SELLER}', 0, 'live', 'offers', false, 'Free lamp');
insert into user_roles values ('${ADMIN}', 'admin');
insert into declutter_orders values ('${ORDER}', '${ME}', '${SELLER}', 'paid', 'card');
insert into declutter_problems values ('${PROBLEM}', '${ORDER}', '${ME}', 'buyer', 'open', null);
insert into declutter_handovers values ('${ORDER}', now(), now() + interval '1 day');
`);
await db.exec(before.request); await db.exec(before.reopen); await db.exec(before.withdraw);
let failedApply = "";
if (process.env.NEW_MIGRATION !== "skip") {
  try { for (let i = 0; i < 3; i++) await db.exec(mig); } catch (e) { failedApply = e.message; }
}
ok(failedApply === "", `migration applies 3x ${failedApply}`);

const as = async (uid, sql) => { await db.exec(`select set_config('t.uid', '${uid ?? ""}', false)`); return db.query(sql); };
const err = async (uid, sql) => { try { await as(uid, sql); return ""; } catch (e) { return e.message; } };
const ask = `select public.declutter_request_free('${ITEM}') r`;
const lines = (n, swap) => db.exec(Array.from({ length: n }, () =>
  `insert into declutter_cart_items(buyer_id, price_cents, status, checkout_by, swap_id) values ('${ME}', 0, 'in_cart', now() + interval '1 day', ${swap ? "gen_random_uuid()" : "null"});`).join("\n"));

// DEC-398: three pending trades are not three free items.
await lines(3, true);
ok((await err(ME, ask)) === "", "DEC-398: three trade lines in the cart do not stop a free ask");
await db.exec(`delete from declutter_free_requests; delete from declutter_cart_items;`);
// ... and the count still holds for real free lines.
await lines(3, false);
ok((await err(ME, ask)).includes("free_claim_limit"), "DEC-398: three plain free lines still stop a fourth ask");
await db.exec(`delete from declutter_cart_items; delete from declutter_free_requests;`);
// Paid trades (paid_with = 'free', still 'paid') are not free pickups either.
await db.exec(`update declutter_orders set paid_with = 'free' where id = '${ORDER}';
  insert into declutter_cart_items(buyer_id, price_cents, status, order_id, swap_id) select '${ME}', 0, 'paid', '${ORDER}', gen_random_uuid() from generate_series(1, 3);`);
ok((await err(ME, ask)) === "", "DEC-398: three paid trade lines do not stop a free ask");
await db.exec(`delete from declutter_cart_items; delete from declutter_free_requests;
  insert into declutter_cart_items(buyer_id, price_cents, status, order_id) select '${ME}', 0, 'paid', '${ORDER}' from generate_series(1, 3);`);
ok((await err(ME, ask)).includes("free_claim_limit"), "DEC-398: three paid free pickups still stop a fourth ask");

// DEC-587: the admin alert opens the Declutter queue.
await as(ME, `select public.declutter_withdraw_problem('${PROBLEM}')`);
const links = (await db.query(`select link from notices where user_id = '${ADMIN}'`)).rows.map((r) => r.link);
ok(links.length === 1 && links[0] === "/admin?view=declutter", `DEC-587: the problem-taken-back alert opens the Declutter queue (${links})`);

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for 20261212050000_ftud_h7_free_pick_lead_listing_lifecycle.sql (Declutter FTU findings 12-11, lane H7).
 *
 *   node src/test/pglite/ftudH7ListingLifecycle.pglite.mjs                  # after (each function replayed 3x)
 *   MUTANT=<name> node src/test/pglite/ftudH7ListingLifecycle.pglite.mjs    # a planted defect: must FAIL
 *
 * FTUD-48: a pick less than 2 hours before the asked pickup is refused (request_time_too_soon); 3 hours out passes that
 * check (the world then refuses with item_not_available, a later check, which proves the new one let it through).
 * FTUD-49: a four-round-ended listing reopens to a draft with its rounds reset; a haul-held or not-four-round ended one
 * does not; "Take down" on an ended listing no haul-away holds makes it 'withdrawn', a haul-held one stays 'ended'.
 * FTUD-50: a rejected listing reopens to a draft (photos kept); a removed one never does; the rejection notice is titled
 * "Your listing wasn't approved" and says the next step.
 * Real bodies from the new migration; everything they call is stubbed (require_feature, is_caller_banned,
 * declutter_assert_member, are_users_blocked, declutter_member_out, has_role, declutter_active_strike_count,
 * member_under_18, declutter_notify records the call). pglite is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(new URL("../../../supabase/migrations/20261212050000_ftud_h7_free_pick_lead_listing_lifecycle.sql", import.meta.url));
const MUTANT = process.env.MUTANT ?? "";
let src = readFileSync(MIG, "utf8");
const MUTANTS = {
  noLead: ["IF v_req.pickup_at IS NOT NULL AND v_req.pickup_at < now() + interval '2 hours' THEN", "IF false THEN"],
  noRejected: ["IF v_item.status NOT IN ('withdrawn', 'rejected') THEN", "IF v_item.status NOT IN ('withdrawn') THEN"],
  noEnded: ["  IF v_item.status = 'ended' THEN\n    IF EXISTS", "  IF false THEN\n    IF EXISTS"],
  noRoundReset: ["SET status = 'draft', relist_count = 0, listed_until = NULL", "SET status = 'draft', listed_until = NULL"],
  endedStays: ["                         WHEN v_item.status = 'ended' AND NOT EXISTS", "                         WHEN false AND NOT EXISTS"],
  oldTitle: ["'info', 'Your listing wasn''t approved',", "'info', 'Your listing needs a change',"],
};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !src.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  src = src.replace(m[0], m[1]);
}
const fnOf = (name) => {
  const i = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const j = src.indexOf("\n$function$;", i);
  if (i < 0 || j < 0) throw new Error(`no ${name} in the migration`);
  return src.slice(i, j + 12);
};
let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const I = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), ASKER = U(2), ADMIN = U(3);
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create type public.app_role as enum ('admin', 'user');
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, title text, status text not null,
    current_price_cents integer default 0, relist_count integer default 0, listed_until timestamptz, round_nudged integer,
    admin_approved_at timestamptz, live_at timestamptz, updated_at timestamptz);
  create table public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  create table public.declutter_watchlist (item_id uuid, user_id uuid);
  create table public.declutter_haul_aways (item_id uuid);
  create table public.declutter_offers (id uuid, item_id uuid, buyer_id uuid, status text, close_reason text, closed_at timestamptz, updated_at timestamptz);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create table public.declutter_item_private (item_id uuid primary key, review_note text, updated_at timestamptz);
  create table public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  create table public.profiles (user_id uuid primary key, ban_status text, auto_suspended_until timestamptz);
  create table public.declutter_free_requests (id uuid primary key, item_id uuid, requester_id uuid, seller_id uuid, status text, pickup_at timestamptz);
  create table public.declutter_porch_places (id uuid);
  create table public.notes (to_user uuid, kind text, title text, message text, link text);
  create function public.require_feature(f text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.declutter_assert_member(b boolean) returns uuid language sql as $f$ select auth.uid() $f$;
  create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_member_out(a uuid) returns boolean language sql as $f$ select false $f$;
  create function public.has_role(u uuid, r public.app_role) returns boolean language sql as $f$ select u = '${ADMIN}'::uuid $f$;
  create function public.declutter_active_strike_count(u uuid) returns integer language sql as $f$ select 0 $f$;
  create function public.member_under_18(u uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_notify(u uuid, k text, t text, m text, l text, a uuid default null) returns void language sql as $f$
    insert into public.notes values (u, k, t, m, l) $f$;
`);
for (const name of ["declutter_pick_free_request", "declutter_reopen_listing", "declutter_withdraw_item", "declutter_admin_review_item"]) {
  for (let k = 0; k < 3; k++) await db.exec(fnOf(name));
}
const as = (u) => db.exec(`select set_config('request.jwt.claim.sub', '${u}', false)`);
const err = async (q) => { try { const r = await db.query(q); return { ok: r.rows[0] }; } catch (e) { return { err: String(e.message) }; } };
const status = async (id) => (await db.query(`select status, relist_count, listed_until from public.declutter_items where id = '${id}'`)).rows[0];

// FTUD-48
await db.exec(`insert into public.declutter_items (id, seller_id, title, status) values ('${I(1)}', '${SELLER}', 'Lamp', 'reserved');
  insert into public.declutter_free_requests values ('${U(11)}', '${I(1)}', '${ASKER}', '${SELLER}', 'open', now() + interval '1 hour'),
                                                    ('${U(12)}', '${I(1)}', '${ASKER}', '${SELLER}', 'open', now() + interval '3 hours');`);
await as(SELLER);
const soon = await err(`select public.declutter_pick_free_request('${U(11)}')`);
check(/request_time_too_soon/.test(soon.err ?? ""), "FTUD-48 a pick 1 hour before the asked pickup is refused", soon);
const later = await err(`select public.declutter_pick_free_request('${U(12)}')`);
check(/item_not_available/.test(later.err ?? ""), "FTUD-48 control: 3 hours out passes the new check (reaches the item check)", later);

// FTUD-49 / FTUD-50 reopen
await db.exec(`insert into public.declutter_items (id, seller_id, title, status, relist_count, listed_until) values
  ('${I(2)}', '${SELLER}', 'Chair', 'rejected', 0, null),
  ('${I(3)}', '${SELLER}', 'Rug', 'removed', 0, null),
  ('${I(4)}', '${SELLER}', 'Desk', 'ended', 3, now() - interval '1 day'),
  ('${I(5)}', '${SELLER}', 'Bed', 'ended', 3, now() - interval '1 day'),
  ('${I(6)}', '${SELLER}', 'Sofa', 'ended', 1, now() - interval '1 day'),
  ('${I(7)}', '${SELLER}', 'Shelf', 'ended', 3, now() - interval '1 day'),
  ('${I(8)}', '${SELLER}', 'Crib', 'ended', 3, now() - interval '1 day');
  insert into public.declutter_item_photos values ('${I(2)}', 'p/2.jpg', 0), ('${I(7)}', 'p/7.jpg', 0);
  insert into public.declutter_haul_aways values ('${I(5)}'), ('${I(8)}');`);
const rej = await err(`select public.declutter_reopen_listing('${I(2)}') as r`);
check(rej.ok?.r === "draft" && (await status(I(2))).status === "draft", "FTUD-50 a rejected listing goes back to her draft", rej);
check((await db.query(`select count(*)::int c from public.declutter_item_photos where item_id = '${I(2)}'`)).rows[0].c === 1, "FTUD-50 its photos are kept", null);
const rem = await err(`select public.declutter_reopen_listing('${I(3)}')`);
check(/item_not_editable/.test(rem.err ?? "") && (await status(I(3))).status === "removed", "FTUD-50 a removed listing never comes back", rem);
const end4 = await err(`select public.declutter_reopen_listing('${I(4)}') as r`);
const s4 = await status(I(4));
check(end4.ok?.r === "draft" && s4.status === "draft", "FTUD-49 a four-round-ended listing goes back to her draft", { end4, s4 });
check(s4.relist_count === 0 && s4.listed_until === null, "FTUD-49 its rounds start over", s4);
const hauled = await err(`select public.declutter_reopen_listing('${I(5)}')`);
check(/item_not_editable/.test(hauled.err ?? "") && (await status(I(5))).status === "ended", "FTUD-49 a haul-held ended listing is not reopened here", hauled);
const notFour = await err(`select public.declutter_reopen_listing('${I(6)}')`);
check(/item_not_editable/.test(notFour.err ?? ""), "FTUD-49 an ended listing still in its rounds uses Put back on sale, not this", notFour);

// FTUD-49 take down
const down = await err(`select public.declutter_withdraw_item('${I(7)}') as r`);
check((await status(I(7))).status === "withdrawn", "FTUD-49 Take down on an ended listing makes it taken down", down);
check(JSON.stringify(down.ok?.r) === JSON.stringify(["p/7.jpg"]), "FTUD-49 its photo paths come back for removal", down);
await err(`select public.declutter_withdraw_item('${I(8)}')`);
check((await status(I(8))).status === "ended", "FTUD-49 control: a haul-held ended listing stays ended", await status(I(8)));

// FTUD-50 notice
await db.exec(`insert into public.declutter_items (id, seller_id, title, status) values ('${I(9)}', '${SELLER}', 'Mirror', 'pending_review');
  insert into public.declutter_item_private (item_id) values ('${I(9)}');`);
await as(ADMIN);
const rv = await err(`select public.declutter_admin_review_item('${I(9)}', false, 'Show the whole item.')`);
check(rv.ok !== undefined, "FTUD-50 the rejection goes through", rv);
const n = (await db.query(`select * from public.notes where to_user = '${SELLER}'`)).rows.at(-1);
check(n?.title === "Your listing wasn't approved", "FTUD-50 the notice says it wasn't approved", n);
check(/Fix and send again\.$/.test(n?.message ?? ""), "FTUD-50 the notice says the next step", n?.message);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

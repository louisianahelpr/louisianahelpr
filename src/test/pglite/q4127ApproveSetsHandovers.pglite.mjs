#!/usr/bin/env node
/**
 * PGlite proof for 20261211200000_q4_127_helpr_listings_get_handovers_on_approval.sql (DEC-525): a listing a Helpr
 * wrote never goes live with NULL handovers (checkout reads NULL as every way).
 *
 *   node src/test/pglite/q4127ApproveSetsHandovers.pglite.mjs                       # applied 3x: ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q4127ApproveSetsHandovers.pglite.mjs    # RED: the old approve goes live with NULL
 *
 * Real: the newest declutter_approve_listed_for_me before the migration (skip run) and declutter_set_handovers.
 * Stubbed, said so: require_feature, is_caller_banned, declutter_assert_member, declutter_attest_item (no-ops) and
 * declutter_publish_item, which goes live like the real one and records what handovers the listing had at that moment.
 */
import { PGlite, readMigration, newestFunctionSql, as, checker } from "./seriesWorld.mjs";

const FILE = "20261211200000_q4_127_helpr_listings_get_handovers_on_approval.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const { check, failures } = checker();
const S = "11111111-1111-1111-1111-111111111111", T = "22222222-2222-2222-2222-222222222222";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${S}'), ('${T}');
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create table public.declutter_items (id uuid primary key default gen_random_uuid(), seller_id uuid not null, status text not null default 'draft',
    price_cents integer not null, handovers text[], porch_ok boolean, updated_at timestamptz default now());
  create table public.declutter_listed_for_seller (item_id uuid primary key, seller_id uuid not null, decided_at timestamptz);
  create table public.declutter_seller_defaults (member_id uuid primary key, handovers text[] not null default array['porch']);
  create table public.declutter_manager_payouts (id uuid primary key default gen_random_uuid(), attempts integer not null default 0);
  create table public.published_with (item_id uuid, handovers text[]);
  create function public.require_feature(text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.declutter_assert_member(boolean) returns uuid language sql as $f$ select auth.uid() $f$;
  create function public.declutter_attest_item(uuid, boolean, boolean, boolean, boolean) returns void language sql as $f$ select $f$;
  create function public.declutter_publish_item(p_id uuid) returns text language plpgsql as $f$
    begin
      insert into public.published_with select id, handovers from public.declutter_items where id = p_id;
      update public.declutter_items set status = 'live' where id = p_id;
      return 'live';
    end $f$;
  ${newestFunctionSql("declutter_set_handovers").sql}
  ${SKIP ? newestFunctionSql("declutter_approve_listed_for_me", "20261211200000").sql : ""}
  grant all on all tables in schema public to authenticated, service_role;
`);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(readMigration(FILE));
check("applies 3x (replay-safe)", true);

const waiting = async (price = 4000) => {
  const id = (await db.query(`insert into public.declutter_items (seller_id, status, price_cents) values ('${S}', 'pending_seller_approval', ${price}) returning id`)).rows[0].id;
  await db.query(`insert into public.declutter_listed_for_seller (item_id, seller_id) values ('${id}', '${S}')`);
  return id;
};
const approve = (id) => as(db, "authenticated", S, `select public.declutter_approve_listed_for_me(array['${id}']::uuid[], true, true, true, true) as out`);
const ways = async (id) => (await db.query(`select handovers h from public.published_with where item_id = '${id}'`)).rows[0]?.h;

let id = await waiting();
let r = await approve(id);
check("DEC-525: no saved ways -> goes live with porch pickup only, never NULL", r.ok && r.rows[0].out[0]?.status === "live" && JSON.stringify(await ways(id)) === '["porch"]', r.err ?? JSON.stringify(await ways(id)));

await db.query(`insert into public.declutter_seller_defaults values ('${S}', array['porch','meetup'])`);
id = await waiting();
r = await approve(id);
check("DEC-525: saved ways are the listing's ways", r.ok && JSON.stringify(await ways(id)) === '["meetup","porch"]', r.err ?? JSON.stringify(await ways(id)));

id = await waiting(0);
r = await approve(id);
check("DEC-525: a free listing is porch only whatever she saved", r.ok && JSON.stringify(await ways(id)) === '["porch"]', r.err ?? JSON.stringify(await ways(id)));

id = (await db.query(`insert into public.declutter_items (seller_id, status, price_cents, handovers) values ('${S}', 'pending_seller_approval', 500, array['delivery']) returning id`)).rows[0].id;
await db.query(`insert into public.declutter_listed_for_seller (item_id, seller_id) values ('${id}', '${S}')`);
r = await approve(id);
check("DEC-525: ways already on the listing are kept", r.ok && JSON.stringify(await ways(id)) === '["delivery"]', r.err ?? JSON.stringify(await ways(id)));

r = await as(db, "authenticated", T, `select public.declutter_approve_listed_for_me(array['${id}']::uuid[], true, true, true, true) as out`);
check("another member still gets item_not_found", r.ok && r.rows[0].out[0]?.error === "item_not_found");

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");

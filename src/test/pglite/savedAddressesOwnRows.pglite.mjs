#!/usr/bin/env node
/**
 * PGlite proof for 20261222070201_saved_addresses.sql (V-324): a member adds, reads, edits and removes only their own
 * saved addresses, four at most; nobody else and no signed-out visitor reaches them; the account's deletion takes them;
 * Download my data carries them; the migration applies 3 times.
 *
 *   node src/test/pglite/savedAddressesOwnRows.pglite.mjs
 */
import { PGlite, USERS, as, checker, readMigration, refused } from "./seriesWorld.mjs";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  insert into auth.users values ('${USERS.A}'), ('${USERS.B}');
  create function public.export_my_data() returns jsonb language plpgsql security definer set search_path = public as $$
  declare v_uid uuid := auth.uid(); v_out jsonb := '{}'; v_t jsonb := '{}';
  begin
    v_out := v_out || v_t; v_t := jsonb_build_object('shop_item_variants', '[]'::jsonb);
    return v_out || v_t;
  end $$;
  create function public.enforce_ban_gate() returns trigger language plpgsql as $$
  begin
    if current_setting('test.banned', true) = '1' then raise exception 'account_banned'; end if;
    return case when tg_op = 'DELETE' then old else new end;
  end $$;`);
const sql = readMigration("20261222070201_saved_addresses.sql");
for (let i = 0; i < 3; i++) await db.exec(sql);

const { check, failures } = checker();
const add = (uid, street, zip = "70503") => `insert into public.saved_addresses (user_id, street, city, zip) values ('${uid}', '${street}', 'Lafayette', '${zip}') returning id`;
const rows = async () => (await db.query("select street from public.saved_addresses order by created_at")).rows.map((r) => r.street);

let r = await as(db, "authenticated", USERS.A, add(USERS.A, "1 Test Ln"));
check("a member saves an address", r.ok, r.err);
r = await as(db, "authenticated", USERS.B, add(USERS.A, "9 Test Ln"));
check("nobody saves one for someone else", refused(r, /row-level security/), r.err);
r = await as(db, "authenticated", USERS.B, "select * from public.saved_addresses");
check("another member sees none of it", r.ok && r.rows.length === 0, r.err);
await as(db, "authenticated", USERS.B, "update public.saved_addresses set street = 'x'");
await as(db, "authenticated", USERS.B, "delete from public.saved_addresses");
check("another member can't edit or remove it", (await rows()).join() === "1 Test Ln");
r = await as(db, "anon", null, "select * from public.saved_addresses");
check("signed-out visitors can't read it", refused(r, /permission denied/), r.err);
r = await as(db, "authenticated", USERS.A, "update public.saved_addresses set street = '2 Test Ln'");
check("the member edits it", r.ok && (await rows()).join() === "2 Test Ln", r.err);
r = await as(db, "authenticated", USERS.A, `update public.saved_addresses set user_id = '${USERS.B}'`);
check("a saved address never changes owner", refused(r, /permission denied/), r.err);
r = await as(db, "authenticated", USERS.A, add(USERS.A, "3 Test Ln", "7050"));
check("a short ZIP is refused", refused(r, /check constraint/), r.err);
for (const n of [3, 4, 5]) await as(db, "authenticated", USERS.A, add(USERS.A, `${n} Test Ln`));
r = await as(db, "authenticated", USERS.A, add(USERS.A, "6 Test Ln"));
check("a fifth address is refused", refused(r, /up to 4 addresses/) && (await rows()).length === 4, r.err);
r = await as(db, "authenticated", USERS.B, add(USERS.B, "7 Test Ln"));
check("the limit is per member", r.ok, r.err);
r = await as(db, "authenticated", USERS.A, "select public.export_my_data() as d");
check("Download my data has the member's own four", r.ok && r.rows[0].d.saved_addresses.length === 4 && "shop_item_variants" in r.rows[0].d, r.err);
await db.exec("select set_config('test.banned', '1', false)");
r = await as(db, "authenticated", USERS.A, "update public.saved_addresses set city = 'Scott' where street = '5 Test Ln'");
check("a banned member cannot edit one", !r.ok && /account_banned|permission denied/.test(r.err ?? ""), r.err);
r = await as(db, "authenticated", USERS.A, "delete from public.saved_addresses where street = '5 Test Ln'");
check("the member removes one, banned or not", r.ok && (await rows()).length === 4, r.err);
r = await as(db, "authenticated", USERS.A, add(USERS.A, "8 Test Ln"));
check("a banned member cannot save an address", !r.ok && /account_banned/.test(r.err ?? ""), r.err);
await db.exec("select set_config('test.banned', '', false)");
await db.exec(`delete from auth.users where id = '${USERS.A}'`);
check("deleting the account deletes its addresses", (await rows()).join() === "7 Test Ln");
console.log(failures() ? `${failures()} FAILED` : "ALL PASS");
process.exit(failures() ? 1 : 0);

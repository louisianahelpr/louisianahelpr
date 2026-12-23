#!/usr/bin/env node
/**
 * PGlite proof for 20261221202005_job_card_hidden.sql (JOB-211): a member keeps, reads and clears only their own hidden
 * cards; signed-out visitors reach nothing; the migration applies 3 times. 20261222070304 adds the ban gate: a banned
 * member can't hide a card, and can still bring their own back.
 *
 *   node src/test/pglite/jobCardHiddenOwnRows.pglite.mjs
 */
import { PGlite, USERS, as, checker, readMigration, refused } from "./seriesWorld.mjs";

const JOB = "aaaaaaaa-0000-0000-0000-000000000001";
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  create table public.jobs (id uuid primary key);
  create function public.enforce_ban_gate() returns trigger language plpgsql as $$
  begin
    if current_setting('test.banned', true) = '1' then raise exception 'account_banned'; end if;
    return new;
  end $$;
  insert into auth.users values ('${USERS.A}'), ('${USERS.B}');
  insert into public.jobs values ('${JOB}');`);
const sql = readMigration("20261221202005_job_card_hidden.sql");
const gate = readMigration("20261222070304_job_card_hidden_ban_gate.sql");
for (let i = 0; i < 3; i++) await db.exec(sql + "\n" + gate);

const { check, failures } = checker();
const add = (uid) => `insert into public.job_card_hidden (user_id, job_id, jobs_list) values ('${uid}', '${JOB}', 'working') on conflict (user_id, jobs_list, job_id) do nothing`;
const mineCount = async () => (await db.query("select count(*)::int n from public.job_card_hidden")).rows[0].n;

let r = await as(db, "authenticated", USERS.A, add(USERS.A));
check("a member hides a card", r.ok, r.err);
r = await as(db, "authenticated", USERS.A, add(USERS.A));
check("hiding it twice is fine", r.ok && (await mineCount()) === 1, r.err);
r = await as(db, "authenticated", USERS.B, add(USERS.A));
check("nobody hides a card for someone else", refused(r, /row-level security/), r.err);
r = await as(db, "authenticated", USERS.B, "select * from public.job_card_hidden");
check("another member sees none of it", r.ok && r.rows.length === 0, r.err);
await as(db, "authenticated", USERS.B, "delete from public.job_card_hidden");
check("another member can't clear it", (await mineCount()) === 1);
r = await as(db, "authenticated", USERS.A, "update public.job_card_hidden set jobs_list = 'posted'");
check("rows are never edited", refused(r, /permission denied/), r.err);
r = await as(db, "anon", null, "select * from public.job_card_hidden");
check("signed-out visitors can't read it", refused(r, /permission denied/), r.err);
await db.exec("select set_config('test.banned', '1', false)");
r = await as(db, "authenticated", USERS.B, add(USERS.B));
check("a banned member can't hide a card", !r.ok && /account_banned/.test(r.err ?? ""), r.err);
r = await as(db, "authenticated", USERS.A, "delete from public.job_card_hidden");
check("the member brings it back, banned or not", r.ok && (await mineCount()) === 0, r.err);
await db.exec("select set_config('test.banned', '', false)");
console.log(failures() ? `${failures()} FAILED` : "ALL PASS");
process.exit(failures() ? 1 : 0);

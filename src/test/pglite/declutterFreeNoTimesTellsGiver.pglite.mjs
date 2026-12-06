#!/usr/bin/env node
/**
 * PGlite proof for 20261204073355_declutter_free_no_times_tells_giver (fix queue 1203 Q4-64, DEC-394 step 2 / FTU-0714).
 *
 *   node src/test/pglite/declutterFreeNoTimesTellsGiver.pglite.mjs                  # after (3x replay)
 *   MUTANT=<name> node src/test/pglite/declutterFreeNoTimesTellsGiver.pglite.mjs    # a planted defect: must FAIL
 *
 * World: the columns the function reads, the REAL declutter_member_out, declutter_slot_in_windows and
 * declutter_seller_slot_open (their newest definitions before this file), and this migration run verbatim. Stubbed, and
 * said so: declutter_notify (records the notice), require_feature (no-op), are_users_blocked (a table),
 * declutter_active_strike_count (a table), declutter_place_windows_fill (no extra hours).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261204073355_declutter_free_no_times_tells_giver.sql";
const MUTANT = process.env.MUTANT ?? "";

function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  throw new Error(`${name}: no definition before ${before}`);
}

const MUTANTS = {
  // No once-a-day limit: every open of the sheet tells the giver again (both the early read and the insert's answer).
  daily: [["  IF EXISTS (SELECT 1 FROM public.declutter_free_no_times_notes n WHERE n.item_id = it.id AND n.noted_on = v_today) THEN\n    RETURN;\n  END IF;", ""],
          ["  ON CONFLICT DO NOTHING;\n  IF NOT FOUND THEN\n    RETURN;\n  END IF;", "  ON CONFLICT DO NOTHING;"]],
  // The giver is told even when they have times this week.
  slots: ["              WHERE public.declutter_seller_slot_open(it.seller_id, s.t)) THEN", "              WHERE false) THEN"],
  // The giver opening their own item tells themselves.
  own: ["  IF it.id IS NULL OR it.seller_id = v_uid THEN", "  IF it.id IS NULL THEN"],
  // A banned or 3-strike member can still ping the giver.
  out: ["  IF public.declutter_member_out(v_uid) OR public.are_users_blocked(v_uid, it.seller_id) THEN", "  IF public.are_users_blocked(v_uid, it.seller_id) THEN"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m) throw new Error(`mutant ${MUTANT} unknown`);
  for (const [find, repl] of Array.isArray(m[0]) ? m : [m]) {
    if (!mig.includes(find)) throw new Error(`mutant ${MUTANT} did not apply`);
    mig = mig.replace(find, repl);
  }
}

let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const I = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const GIVER = U(1), ASKER = U(2), BANNED = U(3), BLOCKED = U(4), BUSY_GIVER = U(5), STRUCK = U(6);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.profiles (user_id uuid primary key, ban_status text not null default 'active', auto_suspended_until timestamptz);
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, status text not null default 'live', title text not null,
    current_price_cents integer not null, seller_hidden boolean not null default false, is_seed boolean not null default false);
  create table public.declutter_pickup_windows (seller_id uuid, weekday smallint, starts_local time, ends_local time);
  create table public.declutter_porch_places (seller_id uuid, windows jsonb, weekdays smallint[]);
  create table public.notes (user_id uuid, type text, title text, message text, link text);
  create table public.blocks (a uuid, b uuid);
  create table public.strikes (user_id uuid, n integer);
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
    returns void language sql as $f$ insert into public.notes values (p_user, p_type, p_title, p_message, p_link) $f$;
  create function public.require_feature(k text) returns void language sql as $f$ select $f$;
  -- Q807's gate (refuse_unconfirmed_email_write) is proven by unconfirmedEmailWritesRefused; a no-op stand-in here.
  create function public.attach_unconfirmed_email_gate() returns void language sql as $f$ select $f$;
  create function public.are_users_blocked(x uuid, y uuid) returns boolean language sql as $f$
    select exists (select 1 from public.blocks where (a = x and b = y) or (a = y and b = x)) $f$;
  create function public.declutter_active_strike_count(u uuid) returns integer language sql as $f$
    select coalesce((select n from public.strikes where user_id = u), 0) $f$;
  create function public.declutter_place_windows_fill(w jsonb, s uuid, d smallint[]) returns jsonb language sql as $f$ select '[]'::jsonb $f$;
`);
for (const fn of ["declutter_member_out", "declutter_slot_in_windows", "declutter_seller_slot_open"]) await db.exec(newest(fn));
for (let i = 0; i < 3; i++) await db.exec(mig);

await db.exec(`
  insert into public.profiles (user_id, ban_status) values
    ('${GIVER}', 'active'), ('${ASKER}', 'active'), ('${BANNED}', 'banned'), ('${BLOCKED}', 'active'), ('${BUSY_GIVER}', 'active'), ('${STRUCK}', 'active');
  insert into public.strikes values ('${STRUCK}', 3);
  insert into public.blocks values ('${GIVER}', '${BLOCKED}');
  insert into public.declutter_items (id, seller_id, title, current_price_cents, is_seed) values
    ('${I(1)}', '${GIVER}', 'Box fan', 0, false),
    ('${I(2)}', '${GIVER}', 'Priced lamp', 2000, false),
    ('${I(3)}', '${GIVER}', 'Test fan', 0, true),
    ('${I(4)}', '${BUSY_GIVER}', 'Free crib', 0, false);
  insert into public.declutter_pickup_windows (seller_id, weekday, starts_local, ends_local)
    select '${BUSY_GIVER}', d, '00:00', '23:59' from generate_series(0, 6) d;
`);

const seen = async (who, item) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${who ?? ""}', false)`);
  await db.query(`select public.declutter_free_no_times_seen(${item ? `'${item}'` : "null"})`);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
};
const notesTo = async (u) => (await db.query(`select type, title, message, link from public.notes where user_id = '${u}'`)).rows;

await seen(ASKER, I(1));
let n = await notesTo(GIVER);
check(n.length === 1 && n[0].title === "Someone wants your free item" && n[0].link === "/declutter/settings"
  && n[0].message === 'Someone tried to ask for "Box fan", but you have no pickup times in the next week. Add some so people can ask for it.',
  "a giver with no times this week is told once that someone wanted the item, linked to settings", n);
check(!n[0]?.message.includes(ASKER) && !/[—]/.test(n[0]?.message ?? ""), "the asker is never named; no em dash", n[0]);

await seen(ASKER, I(1));
await seen(U(9), I(1));
check((await notesTo(GIVER)).length === 1, "at most once a day per item (a second asker the same day sends nothing)", (await notesTo(GIVER)).length);

await seen(ASKER, I(4));
check((await notesTo(BUSY_GIVER)).length === 0, "a giver with a time open this week is not told", await notesTo(BUSY_GIVER));

await db.exec(`delete from public.declutter_free_no_times_notes`);
await db.exec(`delete from public.notes`);
await seen(GIVER, I(1));
check((await notesTo(GIVER)).length === 0, "the giver opening their own item tells no one", await notesTo(GIVER));
await seen(ASKER, I(2));
check((await notesTo(GIVER)).length === 0, "a priced item sends nothing", await notesTo(GIVER));
await seen(ASKER, I(3));
check((await notesTo(GIVER)).length === 0, "test data sends nothing", await notesTo(GIVER));
await seen(BANNED, I(1));
await seen(STRUCK, I(1));
check((await notesTo(GIVER)).length === 0, "a banned or 3-strike member sends nothing", await notesTo(GIVER));
await seen(BLOCKED, I(1));
check((await notesTo(GIVER)).length === 0, "a blocked member sends nothing", await notesTo(GIVER));
await seen(null, I(1));
await seen(ASKER, null);
check((await notesTo(GIVER)).length === 0, "signed out, or no item: nothing", await notesTo(GIVER));

// The next day it can tell again.
await seen(ASKER, I(1));
await db.exec(`update public.declutter_free_no_times_notes set noted_on = noted_on - 1`);
await seen(ASKER, I(1));
check((await notesTo(GIVER)).length === 2, "a new day tells the giver again", (await notesTo(GIVER)).length);

// Authz: signed-in members only; the rate-limit table is never readable by clients.
const priv = (await db.query(`select has_function_privilege('anon', 'public.declutter_free_no_times_seen(uuid)', 'execute') as anon,
  has_function_privilege('authenticated', 'public.declutter_free_no_times_seen(uuid)', 'execute') as authd,
  has_table_privilege('authenticated', 'public.declutter_free_no_times_notes', 'select') as tbl`)).rows[0];
check(priv.anon === false && priv.authd === true && priv.tbl === false, "grants: anon can't call it, members can; the notes table is closed", priv);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

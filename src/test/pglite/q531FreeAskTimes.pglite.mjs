#!/usr/bin/env node
/**
 * PGlite proof for 20261211230000_q5_31_free_ask_times_and_haul_away_words (fix queue 1203 Q5-31: DEC-396, DEC-399).
 *
 *   node src/test/pglite/q531FreeAskTimes.pglite.mjs                  # after (3x replay)
 *   MUTANT=<name> node src/test/pglite/q531FreeAskTimes.pglite.mjs    # a planted defect: must FAIL
 *
 * World: the columns the function reads; the REAL declutter_request_free_at from the new migration, run three times.
 * Stubbed, and said so: require_feature, declutter_request_free (inserts or returns the open ask), declutter_seller_slot_open
 * and declutter_free_ask_weekdays (both true: the hours and weekday checks are not under test), declutter_notify
 * (records the call), member_display_name.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(new URL("../../../supabase/migrations/20261211230000_q5_31_free_ask_times_and_haul_away_words.sql", import.meta.url));
const MUTANT = process.env.MUTANT ?? "";
const src = readFileSync(MIG, "utf8");
const start = src.indexOf("CREATE OR REPLACE FUNCTION public.declutter_request_free_at(");
let fnSql = src.slice(start, src.indexOf("GRANT EXECUTE ON FUNCTION public.declutter_request_free_at", start));
fnSql = fnSql.replace(/REVOKE ALL[^;]*;/, "");
const MUTANTS = {
  twohours: ["IF p_pickup_at < now() + interval '2 hours' THEN", "IF false THEN"],
  notify: ["IF v_old IS NOT NULL AND v_old IS DISTINCT FROM p_pickup_at THEN", "IF false THEN"],
  uuidcall: ["(SELECT public.member_display_name(p.full_name, NULL) FROM public.profiles p WHERE p.user_id = v_uid)", "public.member_display_name(v_uid)"],
  same: ["IF v_old IS NOT NULL AND v_old IS DISTINCT FROM p_pickup_at THEN", "IF v_old IS NOT NULL THEN"],
};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !fnSql.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  fnSql = fnSql.replace(m[0], m[1]);
}
let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const ASKER = "11111111-0000-0000-0000-000000000002", GIVER = "11111111-0000-0000-0000-000000000001", ITEM = "22222222-0000-0000-0000-000000000001";
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, title text);
  create table public.declutter_free_requests (id uuid primary key default gen_random_uuid(), item_id uuid, requester_id uuid,
    status text not null default 'open', pickup_at timestamptz);
  create table public.notes (to_user uuid, kind text, title text, message text, link text);
  create function public.require_feature(f text) returns void language sql as $f$ select $f$;
  create function public.declutter_request_free(p uuid) returns uuid language plpgsql as $f$
    declare v uuid; begin
      select id into v from public.declutter_free_requests where item_id = p and requester_id = auth.uid() and status = 'open';
      if v is null then insert into public.declutter_free_requests (item_id, requester_id) values (p, auth.uid()) returning id into v; end if;
      return v; end $f$;
  create function public.declutter_seller_slot_open(s uuid, t timestamptz) returns boolean language sql as $f$ select true $f$;
  create function public.declutter_free_ask_weekdays(p uuid) returns smallint[] language sql as $f$ select array[0,1,2,3,4,5,6]::smallint[] $f$;
  create table public.profiles (user_id uuid primary key, full_name text);
  insert into public.profiles values ('11111111-0000-0000-0000-000000000002', 'Ann L.');
  -- the REAL signature (the only one in the migrations): (p_full_name text, p_fallback text)
  create function public.member_display_name(p_full_name text, p_fallback text default 'A neighbor') returns text language sql as $f$ select coalesce(p_full_name, p_fallback) $f$;
  create function public.declutter_notify(u uuid, k text, t text, m text, l text, a uuid default null) returns void language sql as $f$
    insert into public.notes values (u, k, t, m, l) $f$;
  insert into public.declutter_items values ('${ITEM}', '${GIVER}', 'Lamp');
  select set_config('request.jwt.claim.sub', '${ASKER}', false);
`);
for (let i = 0; i < 3; i++) await db.exec(fnSql);
const at = (h) => new Date(Date.now() + h * 3_600_000 + 60_000).toISOString();
const ask = async (iso) => {
  try { await db.query(`select public.declutter_request_free_at('${ITEM}', '${iso}')`); return "ok"; }
  catch (e) { return /pickup_time_unavailable/.test(String(e.message)) ? `unavailable: ${e.hint ?? ""}` : String(e.message); }
};
const r1 = await ask(at(1));
check(r1.startsWith("unavailable"), "DEC-396 a time 1 hour away is refused", r1);
check(/at least 2 hours/.test(r1), "DEC-396 the refusal says why", r1);
check((await db.query("select count(*)::int c from public.declutter_free_requests")).rows[0].c === 0, "DEC-396 the refused ask leaves nothing behind", null);
const three = at(3);
check(await ask(three) === "ok", "control: a time 3 hours away is taken", null);
check((await db.query("select count(*)::int c from public.notes")).rows[0].c === 0, "control: a first ask sends no time-changed notice", null);
check(await ask(three) === "ok" && (await db.query("select count(*)::int c from public.notes")).rows[0].c === 0, "control: asking for the same time again sends nothing", null);
check(await ask(at(26)) === "ok", "control: moving the time is taken", null);
const n = (await db.query("select * from public.notes")).rows;
check(n.length === 1 && n[0].to_user === GIVER && n[0].title === "Pickup time changed", "DEC-399 moving the time tells the giver", n);
check(/^Ann L\. moved their pickup for "Lamp" to \w{3}, \w{3} \d+, \d+( |:\d\d )[AP]M\.$/.test(n[0]?.message ?? ""), "DEC-399/DEC-405 the notice names who, what and the time in the app's style", n[0]?.message);
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

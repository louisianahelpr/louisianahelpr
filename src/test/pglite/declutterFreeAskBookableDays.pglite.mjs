#!/usr/bin/env node
/**
 * PGlite proof for 20261209211500_declutter_free_ask_days_and_payout_words (fix queue 1203 Q4-64: DEC-386).
 *
 *   node src/test/pglite/declutterFreeAskBookableDays.pglite.mjs                  # after (3x replay)
 *   MUTANT=<name> node src/test/pglite/declutterFreeAskBookableDays.pglite.mjs    # a planted defect: must FAIL
 *
 * World: the columns the functions read, the REAL declutter_is_porch_day (its newest definition before this file) and
 * this migration run verbatim, three times. Stubbed, and said so: require_feature (nothing), declutter_request_free
 * (inserts an open ask), declutter_seller_slot_open (true: the hours check is unchanged and not under test here).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261209211500_declutter_free_ask_days_and_payout_words.sql";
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
  // The ask takes any day again (the pre-fix behaviour).
  ask: ["  IF (extract(dow FROM p_pickup_at AT TIME ZONE 'America/Chicago')::smallint\n          = ANY (public.declutter_free_ask_weekdays(p_item_id))) IS NOT TRUE THEN",
        "  IF false THEN"],
  // The days ignore porch days.
  days: ["AND (v_has_places OR COALESCE(public.declutter_is_porch_day(v_item.seller_id, g.d::smallint), false)))",
         "AND true)"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const I = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const GIVER = U(1), ASKER = U(2), PLACES_GIVER = U(3);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, status text not null default 'live',
    seller_hidden boolean not null default false, handovers text[], porch_ok boolean not null default true);
  create table public.declutter_porch_places (id uuid primary key default gen_random_uuid(), seller_id uuid);
  create table public.declutter_seller_porch_days (seller_id uuid primary key, weekdays smallint[]);
  create table public.declutter_pickup_windows (seller_id uuid, weekday smallint);
  create table public.declutter_free_requests (id uuid primary key default gen_random_uuid(), item_id uuid, requester_id uuid,
    status text not null default 'open', pickup_at timestamptz);
  create function public.require_feature(f text) returns void language sql as $f$ select $f$;
  create function public.declutter_request_free(p uuid) returns uuid language sql as $f$
    insert into public.declutter_free_requests (item_id, requester_id) values (p, auth.uid()) returning id $f$;
  create function public.declutter_seller_slot_open(s uuid, t timestamptz) returns boolean language sql as $f$ select true $f$;
`);
await db.exec(newest("declutter_is_porch_day"));
for (let i = 0; i < 3; i++) await db.exec(mig);

// The giver has no places, usual times Mon-Sat, and set their porch days to Saturday only.
// I(1): a new free listing (porch only). I(2): an older item that also takes pickup at home. I(3): porch only, giver has places.
await db.exec(`
  insert into public.declutter_pickup_windows values ${[1, 2, 3, 4, 5, 6].map((d) => `('${GIVER}', ${d})`).join(", ")};
  insert into public.declutter_seller_porch_days values ('${GIVER}', array[6]::smallint[]);
  insert into public.declutter_items (id, seller_id, handovers) values
    ('${I(1)}', '${GIVER}', array['porch']), ('${I(2)}', '${GIVER}', array['porch', 'pickup_home']), ('${I(3)}', '${PLACES_GIVER}', array['porch']);
  insert into public.declutter_porch_places (seller_id) values ('${PLACES_GIVER}');
  select set_config('request.jwt.claim.sub', '${ASKER}', false);
`);
const days = async (id) => (await db.query(`select public.declutter_free_ask_weekdays('${id}') as d`)).rows[0].d;
check(JSON.stringify(await days(I(1))) === "[6]", "DEC-386 a porch-only item on a giver with no places: only their porch days", await days(I(1)));
check((await days(I(2))).length === 7, "control: an item that also takes pickup at home keeps every day", await days(I(2)));
check((await days(I(3))).length === 7, "control: a giver with places keeps every day (their places' hours limit the times)", await days(I(3)));

// The next Friday (not a porch day) and Saturday (a porch day), 3 PM Central.
const { rows: [t] } = await db.query(`
  select min(x) as fri from (
    select ((date_trunc('day', now() AT TIME ZONE 'America/Chicago') + make_interval(days => g) + interval '15 hours') AT TIME ZONE 'America/Chicago') as x
      from generate_series(1, 7) g) s
   where extract(dow FROM x AT TIME ZONE 'America/Chicago') = 5`);
const fri = new Date(t.fri);
const sat = new Date(fri.getTime() + 86_400_000);
const ask = async (id, at) => {
  try { await db.query(`select public.declutter_request_free_at('${id}', '${at.toISOString()}')`); return "ok"; }
  catch (e) { return /pickup_time_unavailable/.test(String(e.message)) ? "unavailable" : String(e.message); }
};
const before = (await db.query("select count(*)::int as c from public.declutter_free_requests")).rows[0].c;
check(await ask(I(1), fri) === "unavailable", "DEC-386 an ask on a day the pick can't book is refused", await ask(I(1), fri));
const after = (await db.query("select count(*)::int as c from public.declutter_free_requests")).rows[0].c;
check(after === before, "DEC-386 the refused ask rolls back (no open ask left behind)", after - before);
check(await ask(I(1), sat) === "ok", "control: a porch-day time is taken", null);
check((await db.query(`select pickup_at from public.declutter_free_requests where item_id = '${I(1)}'`)).rows[0]?.pickup_at !== null, "control: the porch-day ask keeps its time", null);
check(await ask(I(2), fri) === "ok", "control: an item that takes pickup at home takes the Friday time", null);
check(await ask(I(3), fri) === "ok", "control: a giver with places takes the Friday time", null);

// Hidden items answer item_not_found, as declutter_item_pickup_windows does.
await db.exec(`update public.declutter_items set seller_hidden = true where id = '${I(2)}'`);
let hidden = "";
try { await days(I(2)); } catch (e) { hidden = String(e.message); }
check(/item_not_found/.test(hidden), "control: a hidden item answers item_not_found", hidden);
const acl = (await db.query(`select proacl::text as a from pg_proc where proname = 'declutter_free_ask_weekdays'`)).rows[0].a;
check(!/(^|[{,])anon=/.test(acl) && !/(^|[{,])=X/.test(acl), "control: anon and PUBLIC cannot run declutter_free_ask_weekdays", acl);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

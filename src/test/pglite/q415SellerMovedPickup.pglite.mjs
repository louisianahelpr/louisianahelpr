#!/usr/bin/env node
/**
 * PGlite proof for 20261203235910_q4_15_seller_moved_pickup_in_task_view (fix queue 12-03, packet Q4-15).
 *
 *   node src/test/pglite/q415SellerMovedPickup.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q415SellerMovedPickup.pglite.mjs # RED: the body before it
 *
 * FTU-0982 / FTU-1208: helpr_task_view tells the seller (pickup_contact) whether they already used their one move of
 *   this Helpr's pickup, by helpr_task_seller_move_pickup's already_moved rule: a pickup_moved event by the seller
 *   with created_at >= accepted_at. A move before this Helpr took it, or one by someone else, does not count. The
 *   Helpr and the buyer never get the key.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). The "before" body is
 * cut from its newest definition before this migration (20261203175650). Everything else it calls is stubbed:
 * helpr_task_source_held (false), member_display_name (the name), the candidate checks (pass).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261203235910_q4_15_seller_moved_pickup_in_task_view.sql");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function cut(file, name) {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const SELLER = "a0000000-0000-4000-8000-000000000001";
const BUYER = "a0000000-0000-4000-8000-000000000002";
const HELPR = "a0000000-0000-4000-8000-000000000003";
const T_MOVED = "c0000000-0000-4000-8000-000000000001"; // the seller moved it after this Helpr took it
const T_FRESH = "c0000000-0000-4000-8000-000000000002"; // no move
const T_OLD = "c0000000-0000-4000-8000-000000000003"; // moved before the current Helpr took it (a re-take)
const T_OTHER = "c0000000-0000-4000-8000-000000000004"; // a pickup_moved by someone else

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text DEFAULT 'declutter_delivery', source_id uuid, status text,
  size text DEFAULT 'small', title text DEFAULT 'Oak chair', customer_id uuid, pickup_contact_id uuid, helpr_id uuid,
  pay_cents int DEFAULT 1500, fee_cents int DEFAULT 0, trip_miles numeric, pickup_area text, dropoff_area text,
  pickup_address text, pickup_lat numeric, pickup_lng numeric, dropoff_address text, dropoff_lat numeric, dropoff_lng numeric,
  pickup_photo_path text, dropoff_photo_path text, handed_over_at timestamptz, handed_over_to uuid,
  accepted_at timestamptz, picked_up_at timestamptz, delivered_at timestamptz, confirmed_at timestamptz, confirmed_by uuid,
  pickup_slot_start timestamptz, latest_pickup_at timestamptz, open_until timestamptz,
  stuck_stage text, stuck_reason text, stuck_note text, stuck_fault text, stuck_fix_by timestamptz, stuck_fix_note text,
  stuck_return_by timestamptz, stuck_choice text, stuck_choice_by timestamptz, stuck_collect_note text,
  returned_at timestamptz, return_photo_path text, return_answer_by timestamptz);
CREATE TABLE public.helpr_task_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid, task_event text, actor_id uuid,
  detail text, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE FUNCTION public.helpr_task_source_held(k text, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.helpr_payout_round_down_cents(c int) RETURNS int LANGUAGE sql AS $$ SELECT c $$;
CREATE FUNCTION public.helpr_task_dropoff_shows_at(h uuid, s text, p timestamptz) RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() $$;
CREATE FUNCTION public.helpr_task_source_require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_assert_helpr() RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_vehicle_fits(u uuid, s text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.helpr_task_same_stripe_mode(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(n text, x text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
`);
await db.exec(cut("20261203175650_q1_07_delivery_address_strikes_profile.sql", "helpr_task_view"));
await db.exec(`REVOKE ALL ON FUNCTION public.helpr_task_view(uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.helpr_task_view(uuid) TO authenticated, service_role;`);

let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(NEW);
    applied++;
  }
}
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

// ── Data ──
await db.query(`INSERT INTO public.profiles VALUES ($1, 'Sally Seller'), ($2, 'Dee Buyer'), ($3, 'Yusef Helpr')`, [SELLER, BUYER, HELPR]);
for (const id of [T_MOVED, T_FRESH, T_OLD, T_OTHER]) {
  await db.query(`INSERT INTO public.helpr_tasks (id, status, customer_id, pickup_contact_id, helpr_id, accepted_at, pickup_slot_start)
    VALUES ($1, 'accepted', $2, $3, $4, now() - interval '3 hours', now() + interval '5 hours')`, [id, BUYER, SELLER, HELPR]);
}
const ev = (task, actor, ago) => db.query(`INSERT INTO public.helpr_task_events (task_id, task_event, actor_id, created_at)
  VALUES ($1, 'pickup_moved', $2, now() - $3::interval)`, [task, actor, ago]);
await ev(T_MOVED, SELLER, "1 hour");
await ev(T_OLD, SELLER, "5 hours"); // before accepted_at (3 hours ago)
await ev(T_OTHER, HELPR, "1 hour");

async function view(sub, task) {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub}'; SET ROLE authenticated;`);
  try {
    return (await db.query(`SELECT public.helpr_task_view('${task}') AS v`)).rows[0].v;
  } finally {
    await db.exec(`RESET ROLE;`);
  }
}

// ── FTU-0982 / FTU-1208 ──
check("FTU-0982: the seller who moved it after the Helpr took it reads seller_moved_pickup true",
  (await view(SELLER, T_MOVED))?.seller_moved_pickup === true, JSON.stringify((await view(SELLER, T_MOVED))?.seller_moved_pickup));
check("FTU-0982: no move reads false (the button stays)", (await view(SELLER, T_FRESH))?.seller_moved_pickup === false);
check("FTU-0982: a move before this Helpr took it does not count (same rule as already_moved)",
  (await view(SELLER, T_OLD))?.seller_moved_pickup === false);
check("FTU-0982: a pickup_moved by someone else does not count", (await view(SELLER, T_OTHER))?.seller_moved_pickup === false);
check("FTU-1208: the Helpr never gets the key", (await view(HELPR, T_MOVED))?.seller_moved_pickup == null);
check("FTU-1208: the buyer never gets the key", (await view(BUYER, T_MOVED))?.seller_moved_pickup == null);

// ── Every other key unchanged ──
const v = await view(SELLER, T_FRESH);
check("other keys unchanged: the seller still reads helpr_first_name and pickup_slot_start, never the address",
  v?.helpr_first_name === "Yusef" && v?.pickup_slot_start != null && v?.pickup_address == null, JSON.stringify({ n: v?.helpr_first_name }));

// ── Grants and settings, unchanged ──
const tv = (await db.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE oid = 'public.helpr_task_view(uuid)'::regprocedure`)).rows[0];
check("helpr_task_view: SECURITY DEFINER, authenticated + service_role only", tv.prosecdef && tv.acl.includes("authenticated=X") && !/[{,]=X/.test(tv.acl) && !tv.acl.includes("anon=X"), tv.acl);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

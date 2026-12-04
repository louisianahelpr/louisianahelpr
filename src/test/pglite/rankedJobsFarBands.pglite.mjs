#!/usr/bin/env node
/**
 * PGlite proof for 20261203214603_ranked_jobs_far_distance_bands (FTU-1740, fix queue 12-03): get_ranked_open_jobs'
 * distance_band says how far a far job is ('30+ mi' 30 to under 50, '50+ mi' 50 to under 100, '100+ mi' beyond), the
 * near bands are unchanged, an unknown distance is still no band, the block filter and the guest mask still hold,
 * and the grants are unchanged (anon, authenticated, service_role; never PUBLIC).
 *
 *   node src/test/pglite/rankedJobsFarBands.pglite.mjs                    # GREEN: the new migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/rankedJobsFarBands.pglite.mjs # RED: the definition before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). The schema and stubs
 * are rankedJobsHideBlocked.pglite.mjs's; miles_between is stubbed to 100 miles per degree of latitude, so each job's
 * distance is set by its latitude.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261203214603_ranked_jobs_far_distance_bands.sql");
const BEFORE = "20261115063613_ranked_jobs_hide_blocked_keep_guest_mask.sql";
const GUEST_TEXT = "20261114234033_guests_read_masked_job_text.sql";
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

const ME = "a0000000-0000-4000-8000-000000000001";
const POSTER = "a0000000-0000-4000-8000-000000000004";
const BLOCKER = "a0000000-0000-4000-8000-000000000002";
const J = {
  near: "b0000000-0000-4000-8000-000000000001", // 2 mi
  mid: "b0000000-0000-4000-8000-000000000002", // 20 mi
  far40: "b0000000-0000-4000-8000-000000000003", // 40 mi
  far70: "b0000000-0000-4000-8000-000000000004", // 70 mi
  far135: "b0000000-0000-4000-8000-000000000005", // 135 mi
  blocked: "b0000000-0000-4000-8000-000000000006", // 2 mi, poster blocked ME
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('cleaning', 'yard');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text, description text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 50,
  date_needed date, start_time time, date_window_end date, location text DEFAULT 'Lafayette, LA', parish text,
  is_urgent boolean DEFAULT false, urgent_fee numeric, is_flexible_schedule boolean DEFAULT false,
  is_recurring boolean DEFAULT false, recurrence_interval text, is_group_job boolean DEFAULT false,
  helpers_needed int DEFAULT 1, estimated_hours numeric, photos text[], special_requirements text,
  status public.job_status DEFAULT 'open', created_at timestamptz DEFAULT now() - interval '1 day',
  expires_at timestamptz, boosted_at timestamptz, boost_expires_at timestamptz, parent_job_id uuid,
  payment_status text DEFAULT 'escrow', customer_id uuid, offered_to_helper_id uuid, direct_offer_status text,
  pricing_mode text, latitude numeric DEFAULT 30.22, longitude numeric DEFAULT -92.02, credential_tier int DEFAULT 0,
  is_seed boolean DEFAULT false, helper_fee_flat_cents integer, helper_fee_percent numeric, zip_code text
);
CREATE TABLE public.louisiana_zip_parishes (zip_code text, parish text, latitude numeric, longitude numeric);
CREATE TABLE public.profiles (user_id uuid, parish text, latitude numeric, longitude numeric, subscription_tier text,
  subscription_expires_at timestamptz);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
REVOKE ALL ON public.user_blocks FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.get_user_credential_tier(u uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql AS $$ SELECT CASE WHEN c IS NULL THEN NULL ELSE abs(a - c) * 100 END $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.crew_spots_open(j uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
`);
await db.exec(cut(GUEST_TEXT, "mask_guest_contact"));
await db.exec(`GRANT EXECUTE ON FUNCTION public.mask_guest_contact(text) TO anon, authenticated, service_role;`);
await db.exec(cut("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));
// Supabase's default: a new function is EXECUTE-able by PUBLIC. Emulate, so the migration's REVOKE has to bite.
await db.exec(cut(BEFORE, "get_ranked_open_jobs"));
await db.exec(`GRANT EXECUTE ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) TO PUBLIC, anon, authenticated, service_role;`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);

await db.exec(`
  INSERT INTO public.jobs (id, title, customer_id, latitude) VALUES
    ('${J.near}', 'near', '${POSTER}', 30.02),
    ('${J.mid}', 'mid', '${POSTER}', 30.20),
    ('${J.far40}', 'far 40: call 337-555-0142', '${POSTER}', 30.40),
    ('${J.far70}', 'far 70', '${POSTER}', 30.70),
    ('${J.far135}', 'far 135', '${POSTER}', 31.35),
    ('${J.blocked}', 'blocked', '${BLOCKER}', 30.02);
  INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${BLOCKER}', '${ME}');`);

const read2 = async (role, sub, lat) => {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${role};`);
  try {
    const rows = (await db.query(`SELECT id, title, distance_band FROM public.get_ranked_open_jobs(50, 0, true, ${lat ?? "NULL"}, ${lat ? -92.02 : "NULL"}, NULL)`)).rows;
    return new Map(rows.map((r) => [r.id, r]));
  } finally {
    await db.exec(`RESET ROLE;`);
  }
};

const me = await read2("authenticated", ME, 30.0);
const band = (id) => me.get(id)?.distance_band ?? null;
check("near bands unchanged: 2 mi is 'Under 5 mi'", band(J.near) === "Under 5 mi", String(band(J.near)));
check("near bands unchanged: 20 mi is '15-30 mi'", band(J.mid) === "15-30 mi", String(band(J.mid)));
check("40 mi is '30+ mi'", band(J.far40) === "30+ mi", String(band(J.far40)));
check("70 mi is '50+ mi' (it read '30+ mi' before)", band(J.far70) === "50+ mi", String(band(J.far70)));
check("135 mi is '100+ mi' (it read '30+ mi' before)", band(J.far135) === "100+ mi", String(band(J.far135)));
check("the block filter still holds: a poster who blocked me is not listed", !me.has(J.blocked));
const unknown = await read2("authenticated", ME, null);
check("no location: no band at all (unchanged)", [...unknown.values()].every((r) => r.distance_band === null), `${unknown.size} rows`);
const guest = await read2("anon", null, 30.0);
check("guest: the title is still masked", guest.get(J.far40)?.title === "far 40: call [phone hidden]", String(guest.get(J.far40)?.title));
check("guest: far band read too", guest.get(J.far135)?.distance_band === "100+ mi", String(guest.get(J.far135)?.distance_band));

const acl = (await db.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE oid = 'public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric)'::regprocedure`)).rows[0];
check("still SECURITY DEFINER", acl.prosecdef === true);
check("grants: anon, authenticated and service_role may EXECUTE", ["anon=X", "authenticated=X", "service_role=X"].every((g) => acl.acl.includes(g)), acl.acl);
check("grants: PUBLIC may not EXECUTE", !/[{,]=X/.test(acl.acl), acl.acl);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

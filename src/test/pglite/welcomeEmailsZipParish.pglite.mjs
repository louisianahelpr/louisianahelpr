#!/usr/bin/env node
/**
 * PGlite proof for FTU-0120 (first-time user audit 12-03; 20261204064055_welcome_emails_claim_returns_zip_parish).
 *
 *   node src/test/pglite/welcomeEmailsZipParish.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/welcomeEmailsZipParish.pglite.mjs  # RED (20261114234041's body)
 *
 * The REAL claim_welcome_emails: 20261114234041_welcome_emails, then the newest body applied 3x (replay-safety).
 *   Z1 the claim returns each member's sign-up zip_code and parish, beside the old columns
 *   Z2 a member with neither gets nulls, and the saved position still comes back as before
 *   Z3 the same members are due as before (the restatement changed only the columns)
 *   Z4 client roles still cannot execute it; service_role can
 *   Z5 nothing is written to profiles (the position stays null for a ZIP-only member)
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), "utf8");
const BASE = "20261114234041_welcome_emails.sql";
const THIS = "20261204064055_welcome_emails_claim_returns_zip_parish.sql";
if (newestFunction("claim_welcome_emails").file !== THIS) throw new Error(`claim_welcome_emails' newest definition is not ${THIS}`);

let failures = 0;
let passes = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (ok) passes++;
  else failures++;
};
const tryq = async (db, q) => {
  try {
    return { rows: (await db.query(q)).rows, error: null };
  } catch (e) {
    return { rows: [], error: e.message };
  }
};
const asRole = async (db, role, q) => {
  await db.exec(`SET ROLE ${role}`);
  try {
    return await tryq(db, q);
  } finally {
    await db.exec("RESET ROLE");
  }
};

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz, is_anonymous boolean NOT NULL DEFAULT false, banned_until timestamptz, email_confirmed_at timestamptz);
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE, email text, full_name text,
  email_verified boolean NOT NULL DEFAULT false, marketing_consent boolean NOT NULL DEFAULT false,
  is_seed boolean NOT NULL DEFAULT false, anonymized_at timestamptz, ban_status text NOT NULL DEFAULT 'active',
  auto_suspended_until timestamptz, last_drip_at timestamptz, drip_step integer NOT NULL DEFAULT 0,
  language text NOT NULL DEFAULT 'en', latitude numeric, longitude numeric, zip_code text, parish text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_bans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, is_active boolean NOT NULL DEFAULT true, expires_at timestamptz);
CREATE TABLE public.notification_preferences (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL,
  email_promotions boolean DEFAULT NULL, email_enabled boolean NOT NULL DEFAULT true);
CREATE TABLE public.suppressed_emails (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE TABLE public.come_back_email_sends (user_id uuid NOT NULL, email_step smallint NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(), queued_at timestamptz, message_id text, PRIMARY KEY (user_id, email_step));
CREATE FUNCTION public.is_fixture_email(p_email text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT coalesce(lower(btrim(p_email)) LIKE '%@mailinator.com', false) $f$;
CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
{
  let err = null;
  try {
    await db.exec(mig(BASE));
  } catch (e) {
    err = e.message;
  }
  check(`base migration applies (${BASE})`, !err, err ?? "");
}
if (!skip) {
  for (let i = 0; i < 3; i++) {
    let err = null;
    try {
      await db.exec(mig(THIS));
    } catch (e) {
      err = e.message;
    }
    check(`migration applies (pass ${i + 1} of 3)`, !err, err ?? "");
  }
}

let n = 0;
const ids = {};
async function member(name, ageDays, o = {}) {
  n++;
  const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  ids[name] = id;
  const created = `now() - interval '${ageDays} days'`;
  const lit = (v) => (v == null ? "NULL" : `'${v}'`);
  await db.exec(`
    INSERT INTO auth.users (id, email, created_at, email_confirmed_at) VALUES ('${id}', '${name}@gmail.com', ${created}, ${created});
    INSERT INTO public.profiles (user_id, email, full_name, email_verified, marketing_consent, latitude, longitude, zip_code, parish, created_at)
    VALUES ('${id}', '${name}@gmail.com', 'Pat ${name}', true, ${o.consent ?? true}, ${o.lat ?? "NULL"}, ${o.lng ?? "NULL"},
            ${lit(o.zip)}, ${lit(o.parish)}, ${created});
  `);
}
await member("ziponly", 1.5, { zip: "70119", parish: "Orleans" });
await member("located", 2, { lat: 30.45, lng: -91.15, zip: "70806", parish: "East Baton Rouge" });
await member("nowhere", 2.5);
await member("d3zip", 4, { zip: "70501", parish: null });
await member("noconsent", 2, { zip: "70119", parish: "Orleans", consent: false });

const name = (id) => Object.keys(ids).find((k) => ids[k] === id);
const claim = async (step) => {
  const r = await asRole(db, "service_role", `SELECT * FROM public.claim_welcome_emails(${step}, 50)`);
  return { rows: r.rows, names: r.rows.map((x) => name(x.user_id)).sort(), error: r.error };
};

const c1 = await claim(1);
const by = (who) => c1.rows.find((x) => x.user_id === ids[who]);
check("Z1 the claim returns the ZIP-only member's zip_code and parish", by("ziponly")?.zip_code === "70119" && by("ziponly")?.parish === "Orleans", c1.error ?? JSON.stringify(by("ziponly") ?? {}));
check("Z1 ...and the located member's too", by("located")?.zip_code === "70806" && by("located")?.parish === "East Baton Rouge", c1.error ?? JSON.stringify(by("located") ?? {}));
check(
  "Z2 a member with neither gets nulls; the saved position still comes back",
  !c1.error && by("nowhere") && by("nowhere").zip_code == null && by("nowhere").parish == null && Math.abs(Number(by("located")?.latitude) - 30.45) < 1e-9,
  c1.error ?? JSON.stringify(by("nowhere") ?? {}),
);
check("Z3 day 1 is due for exactly the same members", JSON.stringify(c1.names) === JSON.stringify(["located", "nowhere", "ziponly"]), c1.error ?? c1.names.join(","));
const c3 = await claim(3);
check("Z3 day 3 is due for exactly the same members, with its ZIP", JSON.stringify(c3.names) === JSON.stringify(["d3zip"]) && c3.rows[0]?.zip_code === "70501", c3.error ?? JSON.stringify(c3.rows));
for (const role of ["anon", "authenticated"]) {
  const r = await asRole(db, role, `SELECT * FROM public.claim_welcome_emails(1, 10)`);
  check(`Z4 ${role} cannot execute claim_welcome_emails`, /permission denied/.test(r.error ?? ""), r.error ?? "executed");
}
const p = await tryq(db, `SELECT latitude, longitude FROM public.profiles WHERE user_id = '${ids.ziponly}'`);
check("Z5 the ZIP-only member's profile position stays null", p.rows[0]?.latitude == null && p.rows[0]?.longitude == null, p.error ?? JSON.stringify(p.rows));

console.log(`\n${passes} PASS, ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);

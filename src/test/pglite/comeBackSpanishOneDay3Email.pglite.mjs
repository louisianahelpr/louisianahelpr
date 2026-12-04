#!/usr/bin/env node
/**
 * PGlite proof for 20261204071144_come_back_spanish_and_one_day3_email (fix queue 12-03, Q4-111):
 *   FTU-0119  claim_come_back_emails returns the member's language, so a Spanish member gets the Spanish note.
 *   FTU-0118  day 3 is ONE email: a member who never came back gets the come-back note and not the day 3 welcome;
 *             a member who came back gets the day 3 welcome and no note; neither claim picks someone the other
 *             one already mailed; with the come-back switch off for a member, the day 3 welcome still goes.
 *
 *   node src/test/pglite/comeBackSpanishOneDay3Email.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/comeBackSpanishOneDay3Email.pglite.mjs # RED: the bodies before it
 *
 * The bodies before it are loaded from their own files (20261114234041 whole, claim_come_back_emails from
 * 20261021135832). pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261204071144_come_back_spanish_and_one_day3_email.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the bodies before it (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY, email text, created_at timestamptz NOT NULL DEFAULT now(), last_sign_in_at timestamptz,
  deleted_at timestamptz, is_anonymous boolean NOT NULL DEFAULT false, banned_until timestamptz, email_confirmed_at timestamptz);
CREATE TABLE auth.sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  created_at timestamptz, updated_at timestamptz, refreshed_at timestamp);
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE, email text, full_name text,
  email_verified boolean NOT NULL DEFAULT true, marketing_consent boolean NOT NULL DEFAULT true,
  is_seed boolean NOT NULL DEFAULT false, anonymized_at timestamptz, ban_status text NOT NULL DEFAULT 'active',
  auto_suspended_until timestamptz, last_drip_at timestamptz, drip_step integer NOT NULL DEFAULT 0,
  language text NOT NULL DEFAULT 'en', latitude numeric, longitude numeric, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_bans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, is_active boolean NOT NULL DEFAULT true, expires_at timestamptz);
CREATE TABLE public.notification_preferences (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL,
  email_promotions boolean DEFAULT NULL, email_enabled boolean NOT NULL DEFAULT true);
CREATE TABLE public.suppressed_emails (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE TABLE public.come_back_email_sends (user_id uuid NOT NULL, email_step smallint NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(), queued_at timestamptz, message_id text,
  CONSTRAINT come_back_email_sends_pkey PRIMARY KEY (user_id, email_step));
CREATE TABLE public.login_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.analytics_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, event text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.switch_off (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT NOT EXISTS (SELECT 1 FROM public.switch_off s WHERE s.user_id = u) $f$;
CREATE FUNCTION public.is_fixture_email(p_email text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$ SELECT false $f$;
CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);

// The bodies before this migration.
await db.exec(readFileSync(MIG + "20261114234041_welcome_emails.sql", "utf8"));
{
  const sql = readFileSync(MIG + "20261021135832_promotions_not_chosen_until_set.sql", "utf8");
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.claim_come_back_emails");
  const end = sql.indexOf("GRANT EXECUTE ON FUNCTION public.claim_come_back_emails", start);
  await db.exec(sql.slice(start, sql.indexOf(";", end) + 1));
}
if (!MODE) {
  for (let i = 0; i < 3; i++) {
    let err = null;
    try {
      await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));
    } catch (e) {
      err = e.message;
    }
    check(`migration applies (pass ${i + 1} of 3)`, !err, err ?? "");
  }
}

let n = 0;
const ids = {};
async function member(name, o = {}) {
  n++;
  const id = `42000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  ids[name] = id;
  const created = `now() - interval '${o.age ?? 4} days'`;
  await db.exec(`
    INSERT INTO auth.users (id, email, created_at, last_sign_in_at, email_confirmed_at)
    VALUES ('${id}', '${name}@gmail.com', ${created}, ${o.cameBack ? `now() - interval '1 day'` : "NULL"}, ${created});
    INSERT INTO public.profiles (user_id, email, full_name, language, created_at)
    VALUES ('${id}', '${name}@gmail.com', 'Pat ${name}', '${o.language ?? "en"}', ${created});
  `);
  return id;
}
await member("esgone", { language: "es" }); // never came back, Spanish
await member("back", { cameBack: true }); // came back
await member("hadwelcome3"); // never came back, but already got the day 3 welcome (before this shipped)
await member("hadnote"); // came back later, already got the come-back note
await member("switchoff"); // never came back, come-back note off for them
await db.exec(`
  INSERT INTO public.welcome_email_sends (user_id, email_step, claimed_at) VALUES ('${ids.hadwelcome3}', 3, now() - interval '3 days');
  INSERT INTO public.come_back_email_sends (user_id, email_step, claimed_at, queued_at) VALUES ('${ids.hadnote}', 1, now() - interval '3 days', now() - interval '3 days');
  INSERT INTO public.analytics_events (user_id, event, created_at) VALUES ('${ids.hadnote}', 'page_view', now() - interval '1 day');
  INSERT INTO public.switch_off VALUES ('${ids.switchoff}');
`);

// The cron order: welcome-emails (15:17) runs before come-back-emails (15:41).
const welcome3 = (await db.query(`SELECT * FROM public.claim_welcome_emails(3, 100)`)).rows;
const note1 = (await db.query(`SELECT * FROM public.claim_come_back_emails(1, 100)`)).rows;
const w = new Set(welcome3.map((r) => r.user_id));
const c = new Map(note1.map((r) => [r.user_id, r]));

check("FTU-0119: the come-back claim returns language", c.get(ids.esgone)?.language === "es", JSON.stringify(c.get(ids.esgone) ?? null));
check("FTU-0118: never came back gets the come-back note", c.has(ids.esgone));
check("FTU-0118: never came back gets no day 3 welcome", !w.has(ids.esgone));
check("FTU-0118: came back gets the day 3 welcome", w.has(ids.back));
check("FTU-0118: came back gets no come-back note", !c.has(ids.back));
check("FTU-0118: had the day 3 welcome, so no come-back note", !c.has(ids.hadwelcome3));
check("FTU-0118: had the come-back note, so no day 3 welcome", !w.has(ids.hadnote));
check("FTU-0118: come-back off for them, the day 3 welcome still goes", w.has(ids.switchoff));
check("FTU-0118: nobody got both on day 3", [...w].every((id) => !c.has(id)), `${[...w].filter((id) => c.has(id)).length} both`);

const acl = (await db.query(`SELECT has_function_privilege('authenticated', 'public.claim_come_back_emails(integer, integer)', 'EXECUTE') AS cb,
  has_function_privilege('anon', 'public.claim_welcome_emails(integer, integer)', 'EXECUTE') AS wl,
  has_function_privilege('service_role', 'public.claim_come_back_emails(integer, integer)', 'EXECUTE') AS svc`)).rows[0];
check("grants: service_role only", acl.cb === false && acl.wl === false && acl.svc === true, JSON.stringify(acl));

console.log(failures ? `\n${failures} FAIL` : "\nall PASS");
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for FTU-0107 (fix queue Q3-41): Promotions turned on counts as
 * email consent for the welcome and come-back emails.
 *
 *   20261209141741_welcome_claim_promotions_on_is_consent
 *   20261209141742_come_back_claim_promotions_on_is_consent
 *
 *   node src/test/pglite/promotionsOnIsEmailConsent.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/promotionsOnIsEmailConsent.pglite.mjs   # RED (the train before this change)
 *
 * The REAL switch (20261012031120), come-back (20261021113827), consent
 * (20261021135832), go-live (20261021135921) and welcome (20261114234041)
 * migrations are applied first, then the two new ones 3x. Two paths in:
 *   Settings:     sign-up box off, Promotions turned on in Settings.
 *   Get started:  the exact writes optInToEmails (emailsOptIn.ts) makes,
 *                 marketing_consent true AND email_promotions true AND
 *                 email_enabled true, here on a member an unsubscribe link
 *                 had turned off.
 * Never chosen, turned off, Email master off and suppressed stay unpicked.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const BEFORE = [
  "20261012031120_hidden_feature_switches.sql",
  "20261021113827_come_back_emails.sql",
  "20261021135832_promotions_not_chosen_until_set.sql",
  "20261021135921_come_back_emails_on_for_everyone.sql",
  "20261114234041_welcome_emails.sql",
].map(mig);
const NEW = [
  "20261209141741_welcome_claim_promotions_on_is_consent.sql",
  "20261209141742_come_back_claim_promotions_on_is_consent.sql",
].map(mig);
const skipNew = process.env.NEW_MIGRATION === "skip";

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
const execTry = async (db, sql) => {
  try {
    await db.exec(sql);
    return null;
  } catch (e) {
    return e.message;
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
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, created_at timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at timestamptz, deleted_at timestamptz, is_anonymous boolean NOT NULL DEFAULT false, banned_until timestamptz,
  email_confirmed_at timestamptz);
CREATE TABLE auth.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz, updated_at timestamptz, refreshed_at timestamp);
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY, enrolled_at timestamptz NOT NULL DEFAULT now(), note text);
CREATE TABLE public.admin_audit_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid, action text NOT NULL,
  target_type text, target_id text, details jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE, email text, full_name text,
  email_verified boolean NOT NULL DEFAULT false, marketing_consent boolean NOT NULL DEFAULT false,
  is_seed boolean NOT NULL DEFAULT false, anonymized_at timestamptz, ban_status text NOT NULL DEFAULT 'active',
  auto_suspended_until timestamptz, last_drip_at timestamptz, drip_step integer NOT NULL DEFAULT 0,
  language text NOT NULL DEFAULT 'en', latitude numeric, longitude numeric, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_bans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, is_active boolean NOT NULL DEFAULT true, expires_at timestamptz);
CREATE TABLE public.notification_preferences (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL,
  email_promotions boolean NOT NULL DEFAULT false, email_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
  AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
CREATE TRIGGER update_notification_preferences_updated_at BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TABLE public.suppressed_emails (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE TABLE public.login_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.analytics_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, event text, created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.is_fixture_email(p_email text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT coalesce(lower(btrim(p_email)) LIKE '%@mailinator.com' OR lower(btrim(p_email)) LIKE '%@helpr.test', false) $f$;
CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
for (const sql of BEFORE) {
  const err = await execTry(db, sql);
  check("an earlier real migration applies", !err, err ?? "");
}
if (!skipNew) {
  for (let i = 0; i < 3; i++) {
    for (const sql of NEW) {
      const err = await execTry(db, sql);
      check(`new migration applies (pass ${i + 1} of 3)`, !err, err ?? "");
    }
  }
}

// ── Members ───────────────────────────────────────────────────────────────
// Cohort w: signed up 2 days ago (welcome day 1). Cohort c: 4 days ago and
// never came back (come-back step 1). Same people in each cohort.
let n = 0;
const ids = {};
async function member(name, ageDays, o) {
  n++;
  const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  ids[name] = id;
  const email = o.email ?? `${name}@gmail.com`;
  const created = `now() - interval '${ageDays} days'`;
  await db.exec(`
    INSERT INTO auth.users (id, email, created_at, last_sign_in_at, email_confirmed_at)
    VALUES ('${id}', '${email}', ${created}, ${created} + interval '10 minutes', ${created});
    INSERT INTO public.profiles (user_id, email, full_name, email_verified, marketing_consent, created_at)
    VALUES ('${id}', '${email}', 'Pat ${name}', true, ${o.consent}, ${created});
  `);
  if (o.promotions !== "none") {
    await db.exec(`INSERT INTO public.notification_preferences (user_id, email_promotions, email_enabled)
                   VALUES ('${id}', ${o.promotions}, ${o.emailEnabled ?? true})`);
  }
}
// optInToEmails (emailsOptIn.ts): the profile write, then the preferences upsert.
const getStartedTap = (id) =>
  execTry(db, `
    UPDATE public.profiles SET marketing_consent = true WHERE user_id = '${id}';
    INSERT INTO public.notification_preferences (user_id, email_promotions, email_enabled)
    VALUES ('${id}', true, true)
    ON CONFLICT (user_id) DO UPDATE SET email_promotions = EXCLUDED.email_promotions, email_enabled = EXCLUDED.email_enabled;
  `);

const PEOPLE = {
  settings: { consent: false, promotions: "true" }, // Settings path: box off, Promotions on
  getstarted: { consent: false, promotions: "false", emailEnabled: false }, // unsubscribed + Email off, then taps Get started
  boxonly: { consent: true, promotions: "NULL" }, // Q2299: the box alone, unchanged
  boxnoprefs: { consent: true, promotions: "none" },
  neverchose: { consent: false, promotions: "NULL" },
  noprefs: { consent: false, promotions: "none" },
  turnedoff: { consent: false, promotions: "false" },
  boxbutoff: { consent: true, promotions: "false" }, // box on, Promotions off: the old tap's result after an unsubscribe
  masteroff: { consent: false, promotions: "true", emailEnabled: false },
  boxmasteroff: { consent: true, promotions: "true", emailEnabled: false },
  suppressed: { consent: false, promotions: "true", email: "Bounced.Member@Gmail.com" },
};
for (const cohort of [["w", 2], ["c", 4]]) {
  for (const [who, o] of Object.entries(PEOPLE)) {
    await member(`${cohort[0]}_${who}`, cohort[1], { ...o, email: o.email ? `${cohort[0]}.${o.email}` : undefined });
  }
  await db.exec(`INSERT INTO public.suppressed_emails (email) VALUES ('${cohort[0]}.bounced.member@gmail.com')`);
  const err = await getStartedTap(ids[`${cohort[0]}_getstarted`]);
  check(`the Get started writes apply (cohort ${cohort[0]})`, !err, err ?? "");
}

const name = (id) => Object.keys(ids).find((k) => ids[k] === id);
const EXPECTED = ["boxnoprefs", "boxonly", "getstarted", "settings"];
const NOT = ["neverchose", "noprefs", "turnedoff", "boxbutoff", "masteroff", "boxmasteroff", "suppressed"];

for (const [label, prefix, q] of [
  ["welcome day 1", "w", "SELECT user_id FROM public.claim_welcome_emails(1, 50)"],
  ["come-back step 1", "c", "SELECT user_id FROM public.claim_come_back_emails(1, 50)"],
]) {
  const r = await asRole(db, "service_role", q);
  const picked = r.rows.map((x) => name(x.user_id)).filter((x) => x.startsWith(`${prefix}_`)).map((x) => x.slice(2)).sort();
  check(`${label}: no error`, !r.error, r.error ?? "");
  check(`${label}: picks exactly box, box without prefs row, Get started, Settings`, JSON.stringify(picked) === JSON.stringify(EXPECTED), picked.join(","));
  check(`${label}: the Settings path (box off, Promotions on) IS picked`, picked.includes("settings"));
  check(`${label}: the Get started path after an unsubscribe IS picked`, picked.includes("getstarted"));
  for (const who of NOT) check(`${label}: not picked: ${who}`, !r.error && picked.length > 0 && !picked.includes(who));
  const again = await asRole(db, "service_role", q);
  check(`${label}: a second run claims nobody twice`, !again.error && again.rows.length === 0, again.error ?? String(again.rows.length));
}

// The restated claims keep their grants.
for (const fn of ["claim_welcome_emails", "claim_come_back_emails"]) {
  for (const role of ["anon", "authenticated"]) {
    const r = await asRole(db, role, `SELECT * FROM public.${fn}(1, 10)`);
    check(`${role} cannot execute ${fn}`, /permission denied/.test(r.error ?? ""), r.error ?? "executed");
  }
}

console.log(`\n${passes} PASS, ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);

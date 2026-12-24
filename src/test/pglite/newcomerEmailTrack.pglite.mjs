/**
 * PGlite proof for FTU-0118, one email track for a newcomer:
 *   20261224230713_one_track_welcome_claim    (and newcomers_not_back_yet)
 *   20261224230714_one_track_come_back_claim
 *
 *   node src/test/pglite/newcomerEmailTrack.pglite.mjs                      (green)
 *   NEW_MIGRATION=skip node src/test/pglite/newcomerEmailTrack.pglite.mjs   (red: a newcomer gets both)
 *   DEFECT=<n> ...  plants one defect in the new SQL (red): see DEFECTS below
 *
 * The REAL switch, come-back, consent, go-live, welcome and FTU-0107 claim migrations run first, then the new pair 3x.
 * Members sign up in the past and their clock is moved on; the two claims run in the crons' own order (welcome first).
 *
 * PGlite is one connection, so two claims at the same moment cannot be run here. What is checked is that both claims
 * hold the same transaction lock; src/test/newcomerEmailTrack.test.ts pins that it is taken before the claim's query.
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
  "20261209141741_welcome_claim_promotions_on_is_consent.sql",
  "20261209141742_come_back_claim_promotions_on_is_consent.sql",
].map(mig);
const NEW = ["20261224230713_one_track_welcome_claim.sql", "20261224230714_one_track_come_back_claim.sql"].map(mig);
const skipNew = process.env.NEW_MIGRATION === "skip";
const DEFECTS = {
  1: [0, "AND NOT EXISTS (SELECT 1 FROM public.newcomers_not_back_yet(ARRAY[p.user_id]))", ""],
  2: [0, "AND NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c3 WHERE c3.user_id = p.user_id AND c3.email_step = 1)", ""],
  3: [1, "AND NOT EXISTS (SELECT 1 FROM public.welcome_email_sends w3 WHERE w3.user_id = p.user_id AND w3.email_step = 3)", ""],
  4: [0, "AND public.feature_enabled_for_user('come_back_emails', p.user_id)", ""],
  5: [1, "hashtextextended('newcomer_emails', 0)", "hashtextextended('come_back_emails', 0)"],
};
if (process.env.DEFECT) {
  const [i, find, put] = DEFECTS[process.env.DEFECT];
  if (NEW[i].split(find).length !== 2) throw new Error("the planted defect no longer matches exactly once");
  NEW[i] = NEW[i].replace(find, put);
}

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

let n = 0;
const ids = {};
async function member(name, ageDays, { drip = 0 } = {}) {
  n++;
  const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  ids[name] = id;
  const created = `now() - interval '${ageDays} days'`;
  await db.exec(`
    INSERT INTO auth.users (id, email, created_at, last_sign_in_at, email_confirmed_at)
    VALUES ('${id}', '${name}@gmail.com', ${created}, ${created} + interval '10 minutes', ${created});
    INSERT INTO public.profiles (user_id, email, full_name, email_verified, marketing_consent, drip_step, created_at)
    VALUES ('${id}', '${name}@gmail.com', 'Pat', true, true, ${drip}, ${created});
  `);
}
const nameOf = (id) => Object.keys(ids).find((k) => ids[k] === id);
const claim = async (label, fn, step) => {
  const r = await asRole(db, "service_role", `SELECT user_id FROM public.${fn}(${step}, 100)`);
  check(`${label}: no error`, !r.error, r.error ?? "");
  return r.rows.map((x) => nameOf(x.user_id)).sort();
};
const welcome = (label, step) => claim(label, "claim_welcome_emails", step);
const comeBack = (label, step) => claim(label, "claim_come_back_emails", step);
const same = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify([...want].sort()), got.join(",") || "nobody");
// Moves every member's clock on by `days`: their rows get that much older.
const later = (days) => db.exec(`
  UPDATE auth.users SET created_at = created_at - interval '${days} days', last_sign_in_at = last_sign_in_at - interval '${days} days';
  UPDATE public.profiles SET created_at = created_at - interval '${days} days';
  UPDATE public.login_history SET created_at = created_at - interval '${days} days';
  UPDATE public.analytics_events SET created_at = created_at - interval '${days} days';
  UPDATE auth.sessions SET created_at = created_at - interval '${days} days', updated_at = updated_at - interval '${days} days', refreshed_at = refreshed_at - interval '${days} days';
  UPDATE public.come_back_email_sends SET claimed_at = claimed_at - interval '${days} days', queued_at = queued_at - interval '${days} days';
  UPDATE public.welcome_email_sends SET claimed_at = claimed_at - interval '${days} days', queued_at = queued_at - interval '${days} days';
`);

// ── Day 1: everyone gets the welcome ──────────────────────────────────────
const CAME_BACK = ["back_signin", "back_session", "back_login", "back_event"];
for (const m of ["never", "late", ...CAME_BACK]) await member(m, 1.1);
same("day 1: all six get the welcome", await welcome("day 1", 1), ["never", "late", ...CAME_BACK]);
await db.exec(`UPDATE public.welcome_email_sends SET queued_at = claimed_at`);

// ── Day 3: one of the two, never both ─────────────────────────────────────
await later(2);
await db.exec(`
  UPDATE auth.users SET last_sign_in_at = now() - interval '1 day' WHERE id = '${ids.back_signin}';
  INSERT INTO auth.sessions (user_id, created_at, updated_at) VALUES ('${ids.back_session}', now() - interval '3 days', now() - interval '1 day');
  INSERT INTO public.login_history (user_id, created_at) VALUES ('${ids.back_login}', now() - interval '1 day');
  INSERT INTO public.analytics_events (user_id, event, created_at) VALUES ('${ids.back_event}', 'x', now() - interval '1 day');
`);
same("day 3: the welcome email goes only to members who came back", await welcome("day 3 welcome", 3), CAME_BACK);
same("day 3: the come-back email goes only to members who did not", await comeBack("day 3 come-back", 1), ["never", "late"]);
await db.exec(`UPDATE public.come_back_email_sends SET queued_at = claimed_at; UPDATE public.welcome_email_sends SET queued_at = claimed_at`);

// ── Day 5: 'late' opens the app after the come-back email ─────────────────
await later(2);
await db.exec(`INSERT INTO public.login_history (user_id, created_at) VALUES ('${ids.late}', now() - interval '1 hour')`);
same("day 5: nobody gets a second one (welcome)", await welcome("day 5 welcome", 3), []);
same("day 5: nobody gets a second one (come-back)", await comeBack("day 5 come-back", 1), []);

// ── The other direction: the day 3 welcome went out, no sign of use is left ──
await member("welcomed", 4);
await db.exec(`INSERT INTO public.welcome_email_sends (user_id, email_step, claimed_at) VALUES ('${ids.welcomed}', 3, now() - interval '21 hours')`);
same("a member who got the day 3 welcome never gets the come-back email", await comeBack("after welcome", 1), []);

// ── Who the day 7 tips skip ───────────────────────────────────────────────
await later(3);
if (!skipNew) {
  const all = `ARRAY[${Object.values(ids).map((x) => `'${x}'`).join(",")}]::uuid[]`;
  const r = await asRole(db, "service_role", `SELECT t AS user_id FROM public.newcomers_not_back_yet(${all}) t`);
  same("day 8: not back yet = never + welcomed", r.rows.map((x) => nameOf(x.user_id)).sort(), ["never", "welcomed"]);
  const one = await asRole(db, "service_role", `SELECT t AS user_id FROM public.newcomers_not_back_yet(ARRAY['${ids.back_login}']::uuid[]) t`);
  check("it answers only about the members asked for", !one.error && one.rows.length === 0, one.error ?? "");
} else check("newcomers_not_back_yet exists", false, "skipped");

// ── Day 11: the last note still follows the first one ─────────────────────
await later(3);
same("day 11: come-back step 2 goes to the member who never came back", await comeBack("day 11", 2), ["never"]);

// ── Nobody, on any day, got both ──────────────────────────────────────────
const both = await db.query(`SELECT count(*)::int AS n FROM public.welcome_email_sends w JOIN public.come_back_email_sends c USING (user_id) WHERE w.email_step = 3 AND c.email_step = 1`);
check("no member has both day 3 rows", both.rows[0].n === 0, String(both.rows[0].n));

// ── The switch off for everyone: no come-back email is coming, so the welcome goes ──
await member("switchoff", 3.5);
await db.exec(`UPDATE public.feature_switches SET audience = 'off' WHERE key = 'come_back_emails'`);
same("switch off: a member who never came back gets the day 3 welcome, as before", await welcome("switch off", 3), ["switchoff"]);
same("switch off: no come-back email", await comeBack("switch off", 1), []);

// ── The lock: the same single key in both claims, held to the end of the transaction ──
const lockKey = async (fn, step) => {
  await db.exec("BEGIN");
  await db.query(`SELECT * FROM public.${fn}(${step}, 1)`);
  const r = await db.query("SELECT classid::text || ':' || objid::text AS k FROM pg_locks WHERE locktype = 'advisory'");
  await db.exec("ROLLBACK");
  return r.rows.map((x) => x.k).join(",");
};
const k1 = await lockKey("claim_welcome_emails", 3);
const k2 = await lockKey("claim_come_back_emails", 1);
check("both claims hold the same transaction lock", k1 !== "" && k1 === k2, `${k1} / ${k2}`);

for (const [fn, args] of [["claim_welcome_emails", "1, 10"], ["claim_come_back_emails", "1, 10"], ["newcomers_not_back_yet", "ARRAY[]::uuid[]"]]) {
  for (const role of ["anon", "authenticated"]) {
    const r = await asRole(db, role, `SELECT * FROM public.${fn}(${args})`);
    check(`${role} cannot execute ${fn}`, /permission denied/.test(r.error ?? ""), r.error ?? "executed");
  }
}

console.log(`\n${passes} PASS, ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);

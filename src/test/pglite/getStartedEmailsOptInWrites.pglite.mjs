#!/usr/bin/env node
/**
 * PGlite proof for FTU-0107 (fix queue Q3-41 review, finding 3): the writes
 * Get started's "Email me jobs and items near me" makes (optInToEmails in
 * src/pages/home/homeDashboard/emailsOptIn.ts) go through for a confirmed,
 * signed-in member under RLS, the column grants and every trigger that fires
 * on them:
 *   1. notification_preferences upsert (email_promotions, email_enabled)
 *   2. UPDATE profiles SET marketing_consent = true ... RETURNING user_id
 *   3. SELECT their newest legal_acceptances row, INSERT a new one with
 *      marketing_opted_in = true
 * and that the same writes are refused on someone else's row and for a
 * session whose email is unconfirmed.
 *
 *   node src/test/pglite/getStartedEmailsOptInWrites.pglite.mjs
 *   GUARDS=skip node src/test/pglite/getStartedEmailsOptInWrites.pglite.mjs   # RED: no RLS/guards, the refusals pass through
 *
 * Built from the repo, not by hand: the profiles and notification_preferences
 * columns come from src/integrations/supabase/types.ts, and every function
 * below is the NEWEST CREATE OR REPLACE in supabase/migrations (found by
 * name, the last file wins). The trigger events and the RLS policies are the
 * live set, listed from the migrations on 2026-12-09 (every trigger on
 * profiles whose event is a plain UPDATE or names marketing_consent; every
 * trigger on notification_preferences and legal_acceptances; every surviving
 * policy on the three tables). The column UPDATE grants are made by the real
 * sync_profiles_update_grants() from the real profiles_locked_update_columns().
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const ROOT = new URL("../../../", import.meta.url).pathname;
const MIG = `${ROOT}supabase/migrations/`;
const files = readdirSync(MIG).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
const skipGuards = process.env.GUARDS === "skip";

let failures = 0;
let passes = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (ok) passes++;
  else failures++;
};

/** The newest CREATE [OR REPLACE] FUNCTION public.<name>( statement in the migrations. */
function newestFunction(name) {
  let best = null;
  const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:public\\.)?${name}\\s*\\(`, "gi");
  for (const f of files) {
    const t = readFileSync(MIG + f, "utf8");
    for (const m of t.matchAll(head)) {
      const rest = t.slice(m.index);
      const as = /AS\s+(\$[A-Za-z_]*\$)/.exec(rest);
      const close = rest.indexOf(as[1], as.index + as[0].length);
      const semi = rest.indexOf(";", close + as[1].length);
      best = { file: f, sql: rest.slice(0, semi + 1) };
    }
  }
  if (!best) throw new Error(`no definition of ${name}`);
  return best;
}

/** Columns of a table's Row type in the generated Supabase types. */
function typeColumns(table) {
  const t = readFileSync(`${ROOT}src/integrations/supabase/types.ts`, "utf8");
  const start = t.indexOf(`      ${table}: {\n        Row: {`);
  if (start < 0) throw new Error(`no ${table} in types.ts`);
  const end = t.indexOf("\n        }", start + 30);
  return [...t.slice(start, end).matchAll(/^ {10}(\w+)\??: (.+)$/gm)].map((m) => [m[1], m[2]]);
}
function sqlType(col, ts) {
  if (col === "user_id" || col === "id" || /_by$|_helper_id$/.test(col)) return "uuid";
  if (col === "date_of_birth") return "date";
  if (/(_at|_until)$/.test(col)) return "timestamptz";
  if (ts.startsWith("boolean")) return "boolean";
  if (ts.startsWith("number")) return "numeric";
  if (ts.startsWith("string[]")) return "text[]";
  if (/Json/.test(ts)) return "jsonb";
  return "text";
}
function tableDdl(table, extra = {}) {
  const cols = typeColumns(table).map(([c, ts]) => {
    const ty = sqlType(c, ts);
    const nullable = /\| null/.test(ts);
    let def = extra[c] ?? "";
    if (!def && !nullable) {
      def = { boolean: "DEFAULT false", numeric: "DEFAULT 0", text: "DEFAULT ''", jsonb: "DEFAULT '{}'", timestamptz: "DEFAULT now()", uuid: "DEFAULT gen_random_uuid()" }[ty] ?? "";
    }
    return `  ${c} ${ty} ${nullable ? "" : "NOT NULL"} ${def}`.trimEnd();
  });
  return `CREATE TABLE public.${table} (\n${cols.join(",\n")}\n);`;
}

const FUNCTIONS = [
  "is_server_context",
  "has_role",
  "is_caller_banned",
  "profiles_locked_update_columns",
  "sync_profiles_update_grants",
  "prevent_self_escalation",
  "enforce_banned_profile_text_lock",
  "preserve_first_consent",
  "profiles_stamp_auto_tip_enabled_at",
  "log_verification_change",
  "clear_promotions_undo_on_consent_change",
  "clear_promotions_undo_on_promotions_change",
  "update_updated_at_column",
  "hold_match_digest_mode_off",
  "session_email_unconfirmed",
  "refuse_unconfirmed_email_write",
  "attach_unconfirmed_email_gate",
].map(newestFunction);

const db = new PGlite();
const run = async (sql) => db.exec(sql);
await run(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
-- Supabase's default ACL: new tables and functions are open to the client roles unless a migration closes them.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.role() TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
GRANT SELECT ON auth.users TO service_role;
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE TABLE public.error_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), severity text, message text, tags jsonb, context jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.helper_verifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, changed_by uuid, field text,
  old_value text, new_value text, created_at timestamptz NOT NULL DEFAULT now());
${tableDdl("profiles", { ban_status: "DEFAULT 'active'", auto_tip_mode: "DEFAULT 'off'", user_id: "PRIMARY KEY" })}
${tableDdl("notification_preferences", { user_id: "UNIQUE" })}
-- 20260422213631 (user_id NOT NULL later dropped by 20260902051631).
CREATE TABLE public.legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, terms_version text NOT NULL, privacy_version text NOT NULL,
  marketing_opted_in boolean NOT NULL DEFAULT false, ip_address text, user_agent text, created_at timestamptz NOT NULL DEFAULT now());
`);
for (const f of FUNCTIONS) {
  try {
    await run(f.sql);
  } catch (e) {
    check(`newest ${f.sql.match(/FUNCTION\s+(?:public\.)?(\w+)/i)[1]} (${f.file}) applies`, false, e.message);
  }
}
check("every guard function loaded from its newest migration", failures === 0, FUNCTIONS.map((f) => f.file).join(", "));

if (!skipGuards) {
  await run(`
-- Triggers: the live set that fires on these writes (events as in the migrations named).
CREATE TRIGGER tr_prevent_self_escalation BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.prevent_self_escalation();
CREATE TRIGGER enforce_banned_profile_text_lock BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.enforce_banned_profile_text_lock();
CREATE TRIGGER tr_preserve_first_consent BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.preserve_first_consent();
CREATE TRIGGER profiles_stamp_auto_tip_enabled_at BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_stamp_auto_tip_enabled_at();
CREATE TRIGGER profiles_verification_history AFTER UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.log_verification_change();
CREATE TRIGGER trg_clear_promotions_undo_on_consent_change BEFORE UPDATE OF marketing_consent ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.clear_promotions_undo_on_consent_change();
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_clear_promotions_undo_on_promotions_change AFTER INSERT OR UPDATE OF email_promotions ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION public.clear_promotions_undo_on_promotions_change();
CREATE TRIGGER trg_hold_match_digest_mode_off BEFORE INSERT OR UPDATE OF match_digest_mode ON public.notification_preferences FOR EACH ROW WHEN (NEW.match_digest_mode IS TRUE) EXECUTE FUNCTION public.hold_match_digest_mode_off();
CREATE TRIGGER update_notification_preferences_updated_at BEFORE UPDATE ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
SELECT public.attach_unconfirmed_email_gate();

-- RLS: every surviving policy on the three tables.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own profile" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins can view all profiles" ON public.profiles FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Users can update their own safe fields" ON public.profiles FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Admins can update all profiles" ON public.profiles FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own preferences" ON public.notification_preferences FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own preferences" ON public.notification_preferences FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own preferences" ON public.notification_preferences FOR UPDATE TO authenticated USING (auth.uid() = user_id);
ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users_insert_own_legal" ON public.legal_acceptances FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "users_read_own_legal" ON public.legal_acceptances FOR SELECT USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- Column grants: the real sync narrows UPDATE to every column not locked.
SELECT public.sync_profiles_update_grants();
`);
}

// ── Members ───────────────────────────────────────────────────────────────
const ME = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";
const UNCONFIRMED = "00000000-0000-0000-0000-000000000003";
const BANNED = "00000000-0000-0000-0000-000000000004";
for (const [id, confirmed, ban] of [[ME, true, "active"], [OTHER, true, "active"], [UNCONFIRMED, false, "active"], [BANNED, true, "banned"]]) {
  await db.query(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1::uuid, $1::text || '@gmail.com', ${confirmed ? "now()" : "NULL"})`, [id]);
  // An unsubscribed member: consent off, the undo record kept, Promotions and the Email master off.
  await db.query(
    `INSERT INTO public.profiles (user_id, id, email, full_name, marketing_consent, ban_status, email_verified, accepted_terms_at)
     VALUES ($1::uuid, $1::uuid, $1::text || '@gmail.com', 'Pat', false, $2, true, now() - interval '3 days')`,
    [id, ban],
  );
  await db.query(`INSERT INTO public.notification_preferences (user_id, email_promotions, email_enabled) VALUES ($1, false, false)`, [id]);
  // After the preferences row: its AFTER INSERT trigger clears the record (20261102063312), as on prod.
  await db.query(`UPDATE public.profiles SET promotions_before_unsubscribe = '{"marketing_consent": true}' WHERE user_id = $1`, [id]);
  await db.query(`INSERT INTO public.legal_acceptances (user_id, terms_version, privacy_version, created_at) VALUES ($1, 'Sep 2026', 'Sep 2026', now() - interval '3 days')`, [id]);
}

/** One PostgREST request: its own transaction, SET ROLE authenticated, the JWT claims set. */
async function asMember(uid, sql, params = []) {
  try {
    return await db.transaction(async (tx) => {
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [uid]);
      await tx.exec("SET LOCAL ROLE authenticated");
      return { rows: (await tx.query(sql, params)).rows, error: null };
    });
  } catch (e) {
    return { rows: [], error: e.message };
  }
}
// The exact statements optInToEmails sends (supabase-js upsert = INSERT ... ON CONFLICT DO UPDATE ... RETURNING).
const upsertPrefs = (uid, target) =>
  asMember(uid,
    `INSERT INTO public.notification_preferences (user_id, email_promotions, email_enabled) VALUES ($1, true, true)
     ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id, email_promotions = EXCLUDED.email_promotions, email_enabled = EXCLUDED.email_enabled
     RETURNING user_id`, [target]);
const updateConsent = (uid, target) =>
  asMember(uid, `UPDATE public.profiles SET marketing_consent = true WHERE user_id = $1 RETURNING user_id`, [target]);
const readLast = (uid, target) =>
  asMember(uid, `SELECT terms_version, privacy_version FROM public.legal_acceptances WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [target]);
const insertLegal = (uid, target) =>
  asMember(uid,
    `INSERT INTO public.legal_acceptances (user_id, terms_version, privacy_version, marketing_opted_in) VALUES ($1, 'Sep 2026', 'Sep 2026', true)`,
    [target]);
const state = async (id) => {
  const p = (await db.query(`SELECT marketing_consent, promotions_before_unsubscribe AS rec, accepted_terms_at FROM public.profiles WHERE user_id = $1`, [id])).rows[0];
  const np = (await db.query(`SELECT email_promotions, email_enabled FROM public.notification_preferences WHERE user_id = $1`, [id])).rows[0];
  const la = (await db.query(`SELECT count(*)::int AS n FROM public.legal_acceptances WHERE user_id = $1 AND marketing_opted_in`, [id])).rows[0].n;
  return { ...p, ...np, optIns: la };
};

// 1. The member's own writes go through.
const before = await state(ME);
check("set-up: the member starts unsubscribed, with an undo record", before.marketing_consent === false && before.email_promotions === false && before.rec !== null, JSON.stringify(before));
let r = await upsertPrefs(ME, ME);
check("member: the preferences upsert returns their row", !r.error && r.rows.length === 1, r.error ?? JSON.stringify(r.rows));
r = await updateConsent(ME, ME);
check("member: UPDATE profiles SET marketing_consent = true returns their row", !r.error && r.rows.length === 1, r.error ?? JSON.stringify(r.rows));
r = await readLast(ME, ME);
check("member: reads their own newest legal_acceptances row", !r.error && r.rows[0]?.terms_version === "Sep 2026", r.error ?? JSON.stringify(r.rows));
r = await insertLegal(ME, ME);
check("member: INSERT legal_acceptances with marketing_opted_in = true is accepted", !r.error, r.error ?? "");
const after = await state(ME);
check("member: marketing_consent is now true", after.marketing_consent === true, JSON.stringify(after));
check("member: Promotions and the Email master are now on", after.email_promotions === true && after.email_enabled === true, JSON.stringify(after));
check("member: the opt-in is recorded", after.optIns === 1, JSON.stringify(after));
check("member: the first Terms acceptance time is kept", String(after.accepted_terms_at) === String(before.accepted_terms_at));
check("member: the member's own choice clears the old unsubscribe-undo record", after.rec === null, JSON.stringify(after.rec));

// 2. A banned member may still turn consent on (enforce_banned_profile_text_lock lists marketing_consent).
r = await updateConsent(BANNED, BANNED);
check("banned member: the consent write is not refused", !r.error && r.rows.length === 1, r.error ?? JSON.stringify(r.rows));

// 3. The guards are live: someone else's row and an unconfirmed session are refused.
r = await updateConsent(ME, OTHER);
check("another member's profile: zero rows (RLS)", !r.error && r.rows.length === 0, r.error ?? JSON.stringify(r.rows));
r = await upsertPrefs(ME, OTHER);
check("another member's preferences: refused (RLS)", !!r.error, r.error ?? JSON.stringify(r.rows));
r = await insertLegal(ME, OTHER);
check("another member's consent record: refused (RLS)", /row-level security/.test(r.error ?? ""), r.error ?? "inserted");
r = await updateConsent(UNCONFIRMED, UNCONFIRMED);
check("unconfirmed email session: refused (email_unconfirmed)", /email_unconfirmed/.test(r.error ?? ""), r.error ?? "updated");
const other = await state(OTHER);
check("the other member's rows are untouched", other.marketing_consent === false && other.email_promotions === false && other.optIns === 0 && other.rec !== null, JSON.stringify(other));
r = await asMember(ME, `UPDATE public.profiles SET promotions_before_unsubscribe = '{"marketing_consent": true}' WHERE user_id = $1 RETURNING user_id`, [ME]);
check("a locked column stays locked for the member (grant sync is live)", /permission denied/.test(r.error ?? ""), r.error ?? "updated");

console.log(`\n${passes} PASS, ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);

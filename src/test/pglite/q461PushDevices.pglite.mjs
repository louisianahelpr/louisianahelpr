#!/usr/bin/env node
/**
 * PGlite proof for *_q4_61_push_devices_follow_sign_out.sql (fix queue 12-03 Q4-61, JOB-608): a phone's push token
 * belongs to one account, and "Log out everywhere" / a password reset remove the account's other push devices.
 *
 *   node src/test/pglite/q461PushDevices.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q461PushDevices.pglite.mjs # RED: no RPCs
 *   MUTANT=<name> node src/test/pglite/q461PushDevices.pglite.mjs      # each must FAIL
 *
 * Tables as their migrations made them (push_tokens 20260422213631 with the platform CHECK of 20261004191820;
 * push_subscriptions trimmed to the columns used). Stubbed, and said so: auth.uid() (a setting).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_61_push_devices_follow_sign_out.sql"));
if (!FILE) throw new Error("migration *_q4_61_push_devices_follow_sign_out.sql not found");
let FIX = readMigration(FILE);
const MUTANTS = {
  // the last account's row for the same phone stays
  keepold: ["  DELETE FROM public.push_tokens WHERE token = NEW.token AND user_id <> NEW.user_id;", "  PERFORM 1;"],
  // the revoke reaches other accounts' rows
  anyuser: ["  DELETE FROM public.push_tokens\n   WHERE user_id = v_uid AND", "  DELETE FROM public.push_tokens\n   WHERE true AND"],
  // the kept browser is removed too
  nokeep: ["(p_keep_endpoint IS NULL OR endpoint <> p_keep_endpoint)", "true"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: before the fix (expect FAILs)`);
const { check, failures } = checker();

const A = "a0000000-0000-4000-8000-00000000000a";
const B = "a0000000-0000-4000-8000-00000000000b";
const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TABLE public.push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL, token TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform = ANY (ARRAY['ios'::text, 'android'::text])), device_id TEXT, app_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (user_id, token));
CREATE TABLE public.push_subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, endpoint text NOT NULL UNIQUE);
`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const as = async (uid, sql, args) => {
  await db.exec(`SET request.uid = '${uid}'`);
  try { return { ok: true, rows: (await db.query(sql, args)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec(`RESET request.uid`); }
};
const tokens = async () => q(`SELECT user_id, token FROM public.push_tokens ORDER BY user_id, token`);

// The app's own save (persistPushToken: upsert on user_id,token), run as the member.
// A's phone registers; A's session ends without a Log Out; B signs in on the same phone.
await as(A, `INSERT INTO public.push_tokens (user_id, token, platform, device_id, app_version) VALUES (auth.uid(), 'tok-phone1', 'ios', 'ios-x', 'v1') ON CONFLICT (user_id, token) DO UPDATE SET app_version = EXCLUDED.app_version, updated_at = now()`);
await as(A, `INSERT INTO public.push_tokens (user_id, token, platform, device_id, app_version) VALUES (auth.uid(), 'tok-phone2', 'android', 'android-x', 'v1') ON CONFLICT (user_id, token) DO UPDATE SET app_version = EXCLUDED.app_version, updated_at = now()`);
const rB = await as(B, `INSERT INTO public.push_tokens (user_id, token, platform, device_id, app_version) VALUES (auth.uid(), 'tok-phone1', 'ios', 'ios-x', 'v1') ON CONFLICT (user_id, token) DO UPDATE SET app_version = EXCLUDED.app_version, updated_at = now()`);
let t = await tokens();
check("JOB-608: B registers the handed-over phone", rB.ok, rB.err);
check("JOB-608: the phone's token now belongs to B only (A's row for it is gone)",
  t.filter((r) => r.token === "tok-phone1").length === 1 && t.find((r) => r.token === "tok-phone1")?.user_id === B, JSON.stringify(t));
check("JOB-608: A's other phone is untouched", t.some((r) => r.token === "tok-phone2" && r.user_id === A), JSON.stringify(t));
const again = await as(B, `INSERT INTO public.push_tokens (user_id, token, platform, device_id, app_version) VALUES (auth.uid(), 'tok-phone1', 'ios', 'ios-x', 'v2') ON CONFLICT (user_id, token) DO UPDATE SET app_version = EXCLUDED.app_version, updated_at = now()`);
check("registering the same token again is an update, not an error", again.ok && (await tokens()).length === 2, again.err);

// A has two browsers and another phone; "Log out everywhere" from browser 1 keeps nothing.
await db.exec(`INSERT INTO public.push_subscriptions (user_id, endpoint) VALUES ('${A}', 'https://push/a1'), ('${A}', 'https://push/a2'), ('${B}', 'https://push/b1');`);
await as(A, `INSERT INTO public.push_tokens (user_id, token, platform, device_id, app_version) VALUES (auth.uid(), 'tok-phone3', 'ios', 'ios-x', 'v1') ON CONFLICT (user_id, token) DO UPDATE SET app_version = EXCLUDED.app_version, updated_at = now()`);
const rev = await as(A, `SELECT public.revoke_push_devices() n`);
check("JOB-608: Log out everywhere removes every phone and browser of the account", rev.ok
  && (await q(`SELECT count(*)::int n FROM public.push_tokens WHERE user_id = $1`, [A]))[0].n === 0
  && (await q(`SELECT count(*)::int n FROM public.push_subscriptions WHERE user_id = $1`, [A]))[0].n === 0, JSON.stringify(rev));
check("JOB-608: another account's devices are never touched",
  (await q(`SELECT count(*)::int n FROM public.push_tokens WHERE user_id = $1`, [B]))[0].n === 1
  && (await q(`SELECT count(*)::int n FROM public.push_subscriptions WHERE user_id = $1`, [B]))[0].n === 1);

// A password reset in browser a1 keeps that browser (it stays signed in).
await db.exec(`INSERT INTO public.push_subscriptions (user_id, endpoint) VALUES ('${A}', 'https://push/a1'), ('${A}', 'https://push/a2') ON CONFLICT DO NOTHING;`);
await as(A, `INSERT INTO public.push_tokens (user_id, token, platform, device_id, app_version) VALUES (auth.uid(), 'tok-phone4', 'ios', 'ios-x', 'v1') ON CONFLICT (user_id, token) DO UPDATE SET app_version = EXCLUDED.app_version, updated_at = now()`);
await as(A, `SELECT public.revoke_push_devices(NULL, 'https://push/a1')`);
const subs = await q(`SELECT endpoint FROM public.push_subscriptions WHERE user_id = $1`, [A]);
check("JOB-608: the reset keeps this browser and drops the others",
  subs.length === 1 && subs[0].endpoint === "https://push/a1"
  && (await q(`SELECT count(*)::int n FROM public.push_tokens WHERE user_id = $1`, [A]))[0].n === 0, JSON.stringify(subs));

const anon = await as("", `SELECT public.revoke_push_devices()`);
check("a caller with no session is refused", !anon.ok, JSON.stringify(anon));
const acl = await q(`SELECT proname, proacl::text a FROM pg_proc WHERE proname IN ('revoke_push_devices', 'push_token_one_account') ORDER BY proname`);
check("revoke_push_devices: signed-in members only; the trigger function: no role",
  acl.length === 2 && /authenticated=X/.test(acl[1].a ?? "") && !/anon=X|(^|[{,])=X/.test(acl[1].a ?? "")
  && !/anon=X|authenticated=X|(^|[{,])=X/.test(acl[0].a ?? ""), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);

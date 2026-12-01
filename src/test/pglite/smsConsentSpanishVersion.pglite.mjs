#!/usr/bin/env node
/**
 * PGlite proof for 20261201083040_sms_consent_spanish_version (Q2870; audit 11-30 High #8 follow-up).
 *
 *   node src/test/pglite/smsConsentSpanishVersion.pglite.mjs              # GREEN: every check passes
 *   SKIP_NEW=1 node src/test/pglite/smsConsentSpanishVersion.pglite.mjs   # the OLD bodies (expect FAILs)
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). Stubs and Supabase default
 * privileges as in smsConfirmCodeInApp.pglite.mjs. 20261021193738, 20261023181442 and 20261102084156 are applied as
 * on prod, then this migration 3x (replay safety), then:
 *   - a Spanish request (p_lang 'es') is stamped sms-v2-es on the request event, and on the row + opt_in event when
 *     confirmed by a YES <code> reply AND when confirmed by the in-app code;
 *   - an English request (p_lang 'en') and an old 2-argument call stay sms-v2;
 *   - a request made before the migration (pending_consent_version null) still confirms as sms-v2;
 *   - turning texts off, or a STOP, clears the waiting version; the old 2-argument signature is gone (no ambiguous overload);
 *   - grants: set_sms_consent(boolean,text,text) authenticated only.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const M1 = new URL("../../../supabase/migrations/20261021193738_sms_alerts.sql", import.meta.url).pathname;
const M2 = new URL("../../../supabase/migrations/20261023181442_sms_no_nearby_job_texts.sql", import.meta.url).pathname;
const M3 = new URL("../../../supabase/migrations/20261102084156_sms_confirm_code_in_app.sql", import.meta.url).pathname;
const mig = process.argv[2] ?? new URL("../../../supabase/migrations/20261201083040_sms_consent_spanish_version.sql", import.meta.url).pathname;
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const S = "33333333-3333-3333-3333-333333333333";
const JOB = "44444444-4444-4444-4444-444444444444";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true),'')::uuid $$;
CREATE SCHEMA net; CREATE TABLE net.calls (id serial, url text, body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer DEFAULT 5000) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls(url, body) VALUES (url, body) RETURNING id::bigint $$;
CREATE TYPE public.app_role AS ENUM ('admin','user');
CREATE TABLE public.user_roles (user_id uuid, role app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=_user_id AND role=_role) $$;
CREATE TABLE public.test_accounts (user_id uuid, enrolled_at timestamptz, note text);
CREATE TABLE public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid, is_seed boolean default false, phone text,
  ban_status text default 'active', auto_suspended_until timestamptz);
CREATE TABLE public.banned_stub (user_id uuid primary key);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.banned_stub WHERE user_id = auth.uid()) $$;
CREATE TABLE public.feature_switches (key text primary key, audience text, description text, created_at timestamptz default now(), updated_at timestamptz default now());
CREATE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE((SELECT CASE s.audience WHEN 'everyone' THEN true WHEN 'testers' THEN COALESCE(public.has_role(p_user_id, 'admin'::app_role), false) OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p_user_id) ELSE false END FROM public.feature_switches s WHERE s.key = p_key AND p_user_id IS NOT NULL), false); $function$;
CREATE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql AS $$ SELECT 'https://x.supabase.co' $$;
CREATE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql AS $$ SELECT 'k' $$;
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null, message text not null, type text not null, read boolean not null default false, link text, created_at timestamptz not null default now(), job_id uuid);
CREATE TABLE public.notification_preferences (id uuid default gen_random_uuid(), user_id uuid unique, messages boolean default true, job_matches boolean default true, work_status boolean default true, job_updates boolean default true, new_offers boolean default true, job_applications boolean default true, system_alerts boolean default true, payments boolean default true, financial_alerts boolean default true, quiet_start time, quiet_end time);
CREATE TABLE public.error_logs (id serial, severity text, message text, url text, tags jsonb, context jsonb);
CREATE TABLE public.notification_type_pref_map (type text primary key, pref_column text);
INSERT INTO notification_type_pref_map VALUES ('message','messages'),('job_match','job_matches'),('info','work_status'),('success','work_status'),('work_status','work_status'),('job_updates','job_updates'),('job_update','job_updates'),('expired','job_updates'),('new_offers','new_offers'),('application','job_applications'),('warning','system_alerts'),('payment','payments'),('financial_alerts','financial_alerts');
INSERT INTO auth.users VALUES ('${A}'),('${B}'),('${S}');
INSERT INTO user_roles VALUES ('${A}','admin'),('${S}','admin');
INSERT INTO profiles(user_id,is_seed) VALUES ('${A}',false),('${B}',false),('${S}',true);
INSERT INTO test_accounts(user_id) VALUES ('${S}');
`);
const q =async (s, p = []) => (await db.query(s, p)).rows;
const one = async (s, p = []) => Object.values((await q(s, p))[0] ?? {})[0];
const as = async (uid, s, p = []) => { await db.exec(`SET request.uid='${uid ?? ""}'`); try { return await q(s, p); } finally { await db.exec(`RESET request.uid`); } };
const results = [];
const check = (name, ok, detail) => { results.push([name, ok]); console.log(ok ? "PASS" : "FAIL", name, detail ?? ""); };
const err = async (fn) => { try { await fn(); return "NO ERROR"; } catch (e) { return e.message; } };

await db.exec(readFileSync(M1, "utf8"));
await db.exec(readFileSync(M2, "utf8"));
await db.exec(readFileSync(M3, "utf8"));
if (!process.env.SKIP_NEW) {
  const sql = readFileSync(mig, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}
await db.exec(`update feature_switches set audience='testers' where key='sms_alerts'`);
const ES = "55555555-5555-4555-8555-555555555555";
const ES2 = "66666666-6666-4666-8666-666666666666";
const EN = "77777777-7777-4777-8777-777777777777";
const OLD = "88888888-8888-4888-8888-888888888888";
await db.exec(`INSERT INTO auth.users VALUES ('${ES}'),('${ES2}'),('${EN}'),('${OLD}'); INSERT INTO user_roles VALUES ('${ES}','admin'),('${ES2}','admin'),('${EN}','admin'),('${OLD}','admin'); INSERT INTO profiles(user_id) VALUES ('${ES}'),('${ES2}'),('${EN}'),('${OLD}');`);
const claim = async (uid) => (await q(`select sms_claim_confirmation($1,true) r`, [uid]))[0].r;
const row = async (uid) => one(`select coalesce(opt_in_source,'') || '/' || coalesce(consent_text_version,'') from sms_consent where user_id=$1`, [uid]);
const ev = async (uid, event) => one(`select string_agg(consent_text_version, ',' order by created_at) from sms_consent_events where user_id=$1 and event=$2`, [uid, event]);

// Spanish, confirmed by a YES <code> reply
const r1 = await err(() => as(ES, `select set_sms_consent(true,'2255550201','es')`));
check("a Spanish request is accepted (3-argument call)", r1 === "NO ERROR", r1);
check("the Spanish request event is stamped sms-v2-es", (await ev(ES, "opt_in_requested")) === "sms-v2-es", await ev(ES, "opt_in_requested"));
const c1 = await claim(ES);
check("YES <code> confirms the Spanish request", c1?.code && (await one(`select sms_inbound_keyword('2255550201','start',$1)`, [c1.code])) === 1);
check("the confirmed Spanish row is sms_confirm/sms-v2-es", (await row(ES)) === "sms_confirm/sms-v2-es", await row(ES));
check("the Spanish opt_in event is sms-v2-es", (await ev(ES, "opt_in")) === "sms-v2-es", await ev(ES, "opt_in"));

// Spanish, confirmed by the in-app code
await err(() => as(ES2, `select set_sms_consent(true,'2255550202','es')`));
const c2 = await claim(ES2);
const t2 = c2?.code ? (await as(ES2, `select confirm_sms_code($1) r`, [c2.code]))[0].r : null;
check("the in-app code confirms the Spanish request", t2?.status === "confirmed", JSON.stringify(t2));
check("the in-app Spanish row is app_code/sms-v2-es", (await row(ES2)) === "app_code/sms-v2-es", await row(ES2));
check("the in-app Spanish opt_in event is sms-v2-es", (await ev(ES2, "opt_in")) === "sms-v2-es", await ev(ES2, "opt_in"));

// English (explicit 'en' and the old 2-argument call)
await err(() => as(EN, `select set_sms_consent(true,'2255550203','en')`));
const c3 = await claim(EN);
await one(`select sms_inbound_keyword('2255550203','start',$1)`, [c3?.code ?? "0000"]);
check("an English request stays sms-v2 (request, row, opt_in)", (await ev(EN, "opt_in_requested")) === "sms-v2" && (await row(EN)) === "sms_confirm/sms-v2" && (await ev(EN, "opt_in")) === "sms-v2");
const r4 = await err(() => as(OLD, `select set_sms_consent(true,'2255550204')`));
check("a 2-argument call (an older app build) still works and is sms-v2", r4 === "NO ERROR" && (await ev(OLD, "opt_in_requested")) === "sms-v2", r4);

// A request made before the migration: no stored version -> sms-v2
await db.exec(`update sms_consent set pending_consent_version = null where user_id='${OLD}'`);
const c4 = await claim(OLD);
await one(`select sms_inbound_keyword('2255550204','start',$1)`, [c4?.code ?? "0000"]);
check("a pre-migration request (no stored version) confirms as sms-v2", (await row(OLD)) === "sms_confirm/sms-v2", await row(OLD));

// Off clears the waiting version
await err(() => as(EN, `select set_sms_consent(false,'')`));
await err(() => as(EN, `select set_sms_consent(true,'2255550205','es')`));
await err(() => as(EN, `select set_sms_consent(false,'')`));
check("turning texts off clears the waiting version", (await one(`select pending_consent_version from sms_consent where user_id=$1`, [EN])) === null);

// A STOP from the number drops the waiting request and its version
await err(() => as(EN, `select set_sms_consent(true,'2255550206','es')`));
await one(`select sms_inbound_keyword('2255550206','stop')`);
check("a STOP drops the waiting request's version too", (await one(`select coalesce(pending_phone,'') || '/' || coalesce(pending_consent_version,'') from sms_consent where user_id=$1`, [EN])) === "/");

// Signatures and grants
const sigs = (await q(`select pg_get_function_identity_arguments(oid) a, coalesce(proacl::text,'') acl from pg_proc where proname='set_sms_consent'`));
check("exactly one set_sms_consent (no ambiguous overload)", sigs.length === 1 && /p_lang/.test(sigs[0]?.a ?? ""), JSON.stringify(sigs));
check("set_sms_consent: authenticated yes, anon no", /authenticated=X/.test(sigs[0]?.acl ?? "") && !/anon=/.test(sigs[0]?.acl ?? ""), sigs[0]?.acl);

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);

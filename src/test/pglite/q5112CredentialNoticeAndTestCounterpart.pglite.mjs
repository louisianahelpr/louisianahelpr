#!/usr/bin/env node
/**
 * PGlite proof for 20261205191740_credential_rejection_reason_and_test_counterpart_guard.sql (fix queue 1203,
 * Q5-112 FTU-1662 / FTU-0660 and Q5-109 SHO-501, SHO-491). The two functions are cut from the new migration itself;
 * is_test_subject is the real one (20261030143141); the helpers around them are stubs.
 *
 *   node src/test/pglite/q5112CredentialNoticeAndTestCounterpart.pglite.mjs                    # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/q5112CredentialNoticeAndTestCounterpart.pglite.mjs # RED: the old bodies
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = "20261205191740_credential_rejection_reason_and_test_counterpart_guard.sql";
const MIGRATION = readFileSync(url(NEW), "utf8");

/** The newest CREATE OR REPLACE of `name` in `file`, whatever its dollar-quote tag. */
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, HELPR, REAL, SEED, FIXTURE, TESTACCT] = [1, 2, 3, 4, 5, 6].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${ADMIN}'::uuid $$;
CREATE FUNCTION public.has_role(u uuid, r text) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${ADMIN}'::uuid $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false,
  license_status text, is_licensed boolean, license_reviewed_at timestamptz, license_reviewed_by uuid,
  license_expires_at date, license_rejection_reason text,
  insurance_status text, is_insured boolean, insurance_reviewed_at timestamptz, insurance_reviewed_by uuid,
  insurance_expires_at date, insurance_rejection_reason text);
CREATE TABLE public.helper_credentials (user_id uuid, credential_type text, status text, verified_at timestamptz,
  expiration_date date, rejection_reason text, updated_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text,
  type text, link text, declutter_ref uuid);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_id text, target_type text, details jsonb);
CREATE TABLE public.notification_type_pref_map (type text PRIMARY KEY, pref_column text, description text);
INSERT INTO public.notification_type_pref_map VALUES ('shops_updates', 'shops_updates', 'Shops: your shop''s settings and Shops strikes.');
CREATE FUNCTION public.is_test_member(p uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT COALESCE((SELECT is_seed FROM public.profiles WHERE user_id = p), false)
      OR EXISTS (SELECT 1 FROM public.test_accounts WHERE user_id = p) $$;
CREATE FUNCTION public.is_fixture_email(e text) RETURNS boolean LANGUAGE sql AS $$ SELECT e LIKE 'fixture+%' $$;
${cutFn("20261030143141_admin_alerts_skip_test_accounts.sql", "is_test_subject")}
CREATE FUNCTION public.declutter_notice_link(p text) RETURNS text LANGUAGE sql AS $$ SELECT p $$;
CREATE FUNCTION public.declutter_notice_order_link(u uuid, o uuid, p text) RETURNS text LANGUAGE sql AS $$ SELECT p $$;
CREATE FUNCTION public.declutter_notice_type(t text, ti text, l text) RETURNS text LANGUAGE sql AS $$ SELECT t $$;
CREATE FUNCTION public.declutter_price_words(m text) RETURNS text LANGUAGE sql AS $$ SELECT m $$;
CREATE FUNCTION public.declutter_notice_names_item(u uuid, o uuid, l text, m text) RETURNS text LANGUAGE sql AS $$ SELECT m $$;
${cutFn("20260907195145_review_credential_clears_boolean_and_queue_reads_helper_credentials.sql", "review_credential")}
${cutFn("20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql", "declutter_notify_strict")}
INSERT INTO auth.users VALUES ('${REAL}', 'real@gmail.com'), ('${SEED}', 'seed@gmail.com'),
  ('${FIXTURE}', 'fixture+buyer@gmail.com'), ('${TESTACCT}', 'tester@gmail.com'), ('${HELPR}', 'h@gmail.com');
INSERT INTO public.profiles (user_id, is_seed) VALUES ('${REAL}', false), ('${SEED}', true), ('${FIXTURE}', false),
  ('${TESTACCT}', false), ('${HELPR}', false);
INSERT INTO public.test_accounts VALUES ('${TESTACCT}');
`;

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); }
};

const db = new PGlite();
await db.exec(SCHEMA);
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
}
const q = async (sql) => (await db.query(sql)).rows;
const lastMessage = async (user) =>
  (await q(`SELECT message FROM public.notifications WHERE user_id = '${user}' ORDER BY ctid DESC LIMIT 1`))[0]?.message;

// FTU-1662 / FTU-0660: the rejection notice carries the reason once, with no "clearer document" tail.
await q(`SELECT public.review_credential('${HELPR}', 'license', 'rejected', 'Document is blurry, please re-upload a clearer photo.')`);
const lic = await lastMessage(HELPR);
ok(lic === "Your license wasn't approved: Document is blurry, please re-upload a clearer photo. Open Licenses & insurance to send a new one.",
  `FTU-1662 the license notice says the reason once and where to send a new one (got: ${lic})`);
await q(`SELECT public.review_credential('${HELPR}', 'insurance', 'rejected', 'The policy expired in May')`);
const ins = await lastMessage(HELPR);
ok(ins === "Your insurance document wasn't approved: The policy expired in May. Open Licenses & insurance to send a new one.",
  `FTU-0660 an expired policy is not told to send a clearer copy (got: ${ins})`);
await q(`SELECT public.review_credential('${HELPR}', 'license', 'rejected', NULL)`);
const bare = await lastMessage(HELPR);
ok(bare === "Your license wasn't approved. Open Licenses & insurance to send a new one.", `FTU-1662 no reason reads cleanly (got: ${bare})`);
await q(`SELECT public.review_credential('${HELPR}', 'license', 'verified', NULL, current_date + 30)`);
ok(/^Your professional license has been verified\./.test(await lastMessage(HELPR)), "the verified notice is unchanged");

// SHO-501: a test-subject counterpart that is not is_seed never notifies a real member.
const before = async () => (await q(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = '${REAL}'`))[0].n;
const n0 = await before();
await q(`SELECT public.declutter_notify_strict('${REAL}', 'shops_orders', 'New order', 'words', '/shops/dashboard', '${FIXTURE}')`);
ok((await before()) === n0, "SHO-501 a fixture-email buyer does not ring a real shop owner");
await q(`SELECT public.declutter_notify_strict('${REAL}', 'shops_orders', 'New order', 'words', '/shops/dashboard', '${TESTACCT}')`);
ok((await before()) === n0, "SHO-501 a test_accounts buyer does not ring a real shop owner");
await q(`SELECT public.declutter_notify_strict('${REAL}', 'shops_orders', 'New order', 'words', '/shops/dashboard', '${SEED}')`);
ok((await before()) === n0, "a seed buyer still does not (Q137 kept)");
await q(`SELECT public.declutter_notify_strict('${REAL}', 'shops_orders', 'New order', 'words', '/shops/dashboard', '${HELPR}')`);
ok((await before()) === n0 + 1, "a real counterpart still notifies");
await q(`SELECT public.declutter_notify_strict('${TESTACCT}', 'shops_orders', 'New order', 'words', '/shops/dashboard', '${FIXTURE}')`);
ok((await q(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = '${TESTACCT}'`))[0].n === 1,
  "a test member still hears from a test counterpart");

// SHO-491: the pref map row says what shops_updates carries.
const desc = (await q(`SELECT description FROM public.notification_type_pref_map WHERE type = 'shops_updates'`))[0].description;
ok(desc === "Shops: item and permit checks, items taken down, and Shops strikes.", `SHO-491 the shops_updates description (got: ${desc})`);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for DEC-586 part 2 (Declutter deep audit 12-03): 20261215194754_dec586_admin_test_user_ids.sql,
 * applied 3x. admin_test_user_ids answers which of the given ids are test accounts by the same rule the admin alerts
 * use (public.is_test_subject: profiles.is_seed, a test_accounts row, or a fixture email), so the admin screens' own
 * filters (seedRows.ts, fetchReports.ts) no longer miss a test account that is not marked is_seed. Admins only.
 * The REAL is_test_subject (20261030143141), is_test_member (20261030015205) and is_fixture_email (20260926040523)
 * are loaded; stubs: auth.users, profiles, test_accounts, user_roles/has_role.
 *
 *   node src/test/pglite/dec586AdminTestUserIds.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec586AdminTestUserIds.pglite.mjs  # RED
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261215194754_dec586_admin_test_user_ids.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 3) + tag.length + 1);
}
const U = (n) => `5a861000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const REAL = U(1), SEED = U(2), LISTED = U(3), MAILINATOR = U(4), DOTTEST = U(5), ADMIN = U(9), MEMBER = U(8);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE
    AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
  INSERT INTO auth.users VALUES ('${REAL}', 'neighbor@gmail.com'), ('${SEED}', 'seed@gmail.com'), ('${LISTED}', 'listed@gmail.com'),
    ('${MAILINATOR}', 'x@mailinator.com'), ('${DOTTEST}', 'y@helpr.test'), ('${ADMIN}', 'admin@gmail.com'), ('${MEMBER}', 'm@gmail.com');
  INSERT INTO public.profiles VALUES ('${REAL}', false), ('${SEED}', true), ('${LISTED}', false), ('${MAILINATOR}', false), ('${DOTTEST}', false);
  INSERT INTO public.test_accounts VALUES ('${LISTED}');
`);
await db.exec(fnFrom("20260926040523_seed_flag_derived_at_birth.sql", "is_fixture_email"));
await db.exec(fnFrom("20261030015205_test_data_never_counts.sql", "is_test_member"));
await db.exec(fnFrom("20261030143141_admin_alerts_skip_test_accounts.sql", "is_test_subject"));
if (!skip) {
  const sql = readFileSync(DIR + FIX, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const ask = async (uid, ids) => {
  try {
    await db.exec(`SELECT set_config('request.uid', '${uid}', false)`);
    return (await db.query(`SELECT * FROM public.admin_test_user_ids($1::uuid[]) AS id ORDER BY 1`, [ids])).rows.map((r) => r.id ?? r.admin_test_user_ids);
  } catch (e) { return { error: String(e.message ?? e) }; }
};
const got = await ask(ADMIN, [REAL, SEED, LISTED, MAILINATOR, DOTTEST, null]);
check(Array.isArray(got) && got.includes(SEED), "an is_seed profile is a test account", got);
check(Array.isArray(got) && got.includes(LISTED), "a test_accounts row NOT marked is_seed is a test account (the gap)", got);
check(Array.isArray(got) && got.includes(MAILINATOR) && got.includes(DOTTEST), "a fixture email (mailinator, .test) NOT marked is_seed is a test account (the gap)", got);
check(Array.isArray(got) && !got.includes(REAL) && got.length === 4, "a real member is never listed; nothing else is", got);
const empty = await ask(ADMIN, []);
check(Array.isArray(empty) && empty.length === 0, "no ids, no answer", empty);
const member = await ask(MEMBER, [SEED]);
check(!skip && member?.error?.includes("not_admin"), "a non-admin is refused", member);
const acl = skip ? null : (await db.query(`SELECT has_function_privilege('anon', 'public.admin_test_user_ids(uuid[])', 'EXECUTE') AS a,
  has_function_privilege('authenticated', 'public.admin_test_user_ids(uuid[])', 'EXECUTE') AS b`)).rows[0];
check(acl?.a === false && acl?.b === true, "anon may not call it; signed-in admins may", acl);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);

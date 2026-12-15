#!/usr/bin/env node
/**
 * PGlite proof for 20261215232433_store_review_switch_grants (SHO-508; owner 12-03 #3 A): a store review account
 * (App Review) sees a 'testers' switch only when that key is granted to it; a granted key set to 'off' stays off;
 * 'everyone' is unchanged; every other account's testers rule is exactly as before (admin, test account, member list);
 * only an admin can grant, each change is audited, and no client role can read or write the grants table.
 *
 *   node src/test/pglite/storeReviewSwitchGrants.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/storeReviewSwitchGrants.pglite.mjs   # RED: the base (20261101154236) only
 *   PLANT=<name> node src/test/pglite/storeReviewSwitchGrants.pglite.mjs         # a planted defect must go RED
 *     PLANT=grant_any   a reviewer sees every testers switch (the grant is not checked per key)
 *     PLANT=no_admin    the admin check is dropped from admin_set_store_review_grant
 *     PLANT=off_opens   a granted key is on for the reviewer even when the switch is 'off'
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). The REAL switch migrations
 * (20261012031120, 20261028151647, 20261101154236) are applied first, then this migration 3x (replay-safety).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const SWITCHES = mig("20261012031120_hidden_feature_switches.sql");
const MEMBERS = mig("20261028151647_feature_switch_members.sql");
const REVIEWER_BASE = mig("20261101154236_store_reviewer_sees_member_switches.sql");
let NEW = mig("20261215232433_store_review_switch_grants.sql");
const PLANT = process.env.PLANT ?? "";
const plant = (find, repl) => {
  if (!NEW.includes(find)) throw new Error(`plant ${PLANT}: find-string not in the migration`);
  NEW = NEW.replace(find, repl);
};
if (PLANT === "grant_any") plant("THEN EXISTS (SELECT 1 FROM public.store_review_switch_grants g WHERE g.key = s.key)", "THEN true");
if (PLANT === "no_admin") plant("IF v_admin IS NULL OR NOT COALESCE(public.has_role(v_admin, 'admin'::public.app_role), false) THEN", "IF false THEN");
if (PLANT === "off_opens") plant("WHEN 'everyone' THEN true", "WHEN 'everyone' THEN true\n             WHEN 'off' THEN EXISTS (SELECT 1 FROM public.store_review_switch_grants g WHERE g.key = s.key)");
if (process.env.NEW_MIGRATION === "skip") console.log("NEW_MIGRATION=skip: base state only (expect FAILs)");
if (PLANT) console.log(`PLANT=${PLANT} (expect FAILs)`);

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
const asRole = async (db, role, q, sub = "") => {
  await db.exec(`SET ROLE ${role}`);
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${sub}', false)`);
  try {
    return await tryq(db, q);
  } finally {
    await db.exec("RESET ROLE");
    await db.exec("SELECT set_config('request.jwt.claim.sub', '', false)");
  }
};

const REVIEWER = "00000000-0000-0000-0000-0000000000a1";
const ADMIN = "00000000-0000-0000-0000-0000000000a2";
const TESTER = "00000000-0000-0000-0000-0000000000a3";
const LISTED = "00000000-0000-0000-0000-0000000000a4";
const MEMBER = "00000000-0000-0000-0000-0000000000a5";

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
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY, enrolled_at timestamptz NOT NULL DEFAULT now(), note text);
CREATE TABLE public.admin_audit_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, action text NOT NULL,
  target_type text, target_id text, details jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.attach_unconfirmed_email_gate() RETURNS void LANGUAGE sql AS $$ SELECT $$;
INSERT INTO auth.users (id, email) VALUES
  ('${REVIEWER}', 'apple-reviewer@louisianahelpr.com'), ('${ADMIN}', 'admin@example.com'), ('${TESTER}', 'tester@example.com'),
  ('${LISTED}', 'listed@example.com'), ('${MEMBER}', 'member@example.com');
INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'admin');
INSERT INTO public.test_accounts (user_id) VALUES ('${TESTER}'), ('${REVIEWER}');
`);
await db.exec(SWITCHES);
await db.exec(`
INSERT INTO public.feature_switches (key, audience, description) VALUES
  ('shops', 'testers', 's'), ('quotes', 'testers', 'q'), ('dark_one', 'off', 'o'), ('declutter', 'testers', 'd')
ON CONFLICT (key) DO UPDATE SET audience = EXCLUDED.audience;
`);
await db.exec(MEMBERS);
await db.exec(REVIEWER_BASE);
await db.exec(`INSERT INTO public.feature_switch_members (key, user_id) VALUES ('shops', '${LISTED}') ON CONFLICT DO NOTHING;`);
const reviewerRows = (await tryq(db, `SELECT count(*)::int AS n FROM public.store_review_accounts WHERE user_id = '${REVIEWER}'`)).rows[0]?.n;
check("fixture: the reviewer is enrolled by the base migration", reviewerRows === 1, `n=${reviewerRows}`);

if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) {
    let err = null;
    try {
      await db.exec(NEW);
    } catch (e) {
      err = e.message;
    }
    check(`migration applies (pass ${i + 1} of 3)`, !err, err ?? "");
  }
}

const on = async (key, uid) => (await tryq(db, `SELECT public.feature_enabled_for_user('${key}', '${uid}') AS v`)).rows[0]?.v === true;
const grant = (key, v, sub) => asRole(db, "authenticated", `SELECT public.admin_set_store_review_grant('${key}', ${v}) AS v`, sub);

// Before any grant: the reviewer sees no testers switch (20261101154236 unchanged), everyone else as before.
check("ungranted: the reviewer does not see Shops", !(await on("shops", REVIEWER)));
check("an admin sees Shops (testers)", await on("shops", ADMIN));
check("a test account sees Shops (testers)", await on("shops", TESTER));
check("a listed member sees Shops (feature_switch_members)", await on("shops", LISTED));
check("an ordinary member does not see Shops", !(await on("shops", MEMBER)));

// An admin grants Shops to the reviewer.
const g1 = await grant("shops", "true", ADMIN);
check("an admin can grant Shops to the reviewer", !g1.error && g1.rows[0]?.v === true, g1.error ?? "");
check("granted: the reviewer sees Shops", await on("shops", REVIEWER));
check("granted: the reviewer still does not see another testers switch (quotes)", !(await on("quotes", REVIEWER)));
check("granted: an ordinary member still does not see Shops", !(await on("shops", MEMBER)));
check("granted: a test account still sees Shops", await on("shops", TESTER));
const audit1 = (await tryq(db, "SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'set_store_review_grant' AND target_id = 'shops'")).rows[0]?.n;
check("the grant is audited once", audit1 === 1, `n=${audit1}`);
await grant("shops", "true", ADMIN);
const audit2 = (await tryq(db, "SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'set_store_review_grant'")).rows[0]?.n;
check("granting again changes nothing and writes no second audit row", audit2 === 1, `n=${audit2}`);

// A granted switch set to 'off' stays off; 'everyone' stays on for the reviewer without a grant.
await grant("dark_one", "true", ADMIN);
check("a granted 'off' switch stays off for the reviewer", !(await on("dark_one", REVIEWER)));
// The switch's own audit trigger names the admin who flipped it (auth.uid()).
await db.exec(`SELECT set_config('request.jwt.claim.sub', '${ADMIN}', false); UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter'; SELECT set_config('request.jwt.claim.sub', '', false);`);
check("an 'everyone' switch is on for the reviewer with no grant", await on("declutter", REVIEWER));

// Only an admin can grant; no client role touches the table or the decision function.
const nonAdmin = await grant("quotes", "true", MEMBER);
check("a non-admin member cannot grant", !!nonAdmin.error, nonAdmin.error ?? "grant succeeded");
check("after a refused grant the reviewer still does not see quotes", !(await on("quotes", REVIEWER)));
const anonCall = await asRole(db, "anon", "SELECT public.admin_set_store_review_grant('quotes', true)");
check("anon cannot call admin_set_store_review_grant", !!anonCall.error, anonCall.error ?? "call succeeded");
const unknown = await grant("no_such_switch", "true", ADMIN);
check("an unknown key is refused", !!unknown.error && /unknown_switch/.test(unknown.error), unknown.error ?? "grant succeeded");
for (const role of ["anon", "authenticated"]) {
  const read = await asRole(db, role, "SELECT * FROM public.store_review_switch_grants", ADMIN);
  check(`${role} cannot read the grants table`, !!read.error, read.error ?? "read succeeded");
  const write = await asRole(db, role, "INSERT INTO public.store_review_switch_grants (key) VALUES ('quotes')", ADMIN);
  check(`${role} cannot write the grants table`, !!write.error, write.error ?? "insert succeeded");
  const call = await asRole(db, role, `SELECT public.feature_enabled_for_user('shops', '${REVIEWER}')`);
  check(`${role} cannot call feature_enabled_for_user`, !!call.error, call.error ?? "call succeeded");
}

// Revoking turns it off again, audited.
const r = await grant("shops", "false", ADMIN);
check("an admin can take the grant back", !r.error && r.rows[0]?.v === false, r.error ?? "");
check("revoked: the reviewer no longer sees Shops", !(await on("shops", REVIEWER)));
const audit3 = (await tryq(db, "SELECT details FROM public.admin_audit_log WHERE action = 'set_store_review_grant' AND target_id = 'shops' ORDER BY created_at DESC, id LIMIT 2")).rows;
check("the revoke is audited (2 rows for shops)", audit3.length === 2, `n=${audit3.length}`);

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

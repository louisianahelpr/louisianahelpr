#!/usr/bin/env node
/**
 * PGlite proof for 20261207143951_checkout_nudge_skips_reposted_job (FTU-0270, fix queue 12-03 Q3-12): a job the
 * poster already re-posted and paid for is never nudged with "Finish posting your job".
 *
 *   node src/test/pglite/checkoutNudgeSuperseded.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/checkoutNudgeSuperseded.pglite.mjs   # RED (the 20261025170841 definition)
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). The REAL switch migration and the
 * REAL checkout-nudge migration (20261025170841) are applied first, then this migration 3x (replay-safety).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const SWITCHES = mig("20261012031120_hidden_feature_switches.sql");
const BASE = mig("20261025170841_checkout_nudge.sql");
const MIGRATION = process.env.MIGRATION_PATH
  ? readFileSync(process.env.MIGRATION_PATH, "utf8")
  : mig("20261207143951_checkout_nudge_skips_reposted_job.sql");

let failures = 0;
let passes = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (ok) passes++;
  else failures++;
};
const tryq = async (db, q) => {
  try {
    return { rows: (await db.query(q)).rows, error: null, code: null };
  } catch (e) {
    return { rows: [], error: e.message, code: e.code ?? null };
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
-- Prod's default ACL: new tables are open to the client roles unless the migration closes them.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY, enrolled_at timestamptz NOT NULL DEFAULT now(), note text);
CREATE TABLE public.admin_audit_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid, action text NOT NULL,
  target_type text, target_id text, details jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid, title text, category text, status text NOT NULL DEFAULT 'open', payment_status text, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.jobs TO service_role;
`);
await db.exec(SWITCHES);
await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;`);
await db.exec(BASE);
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) {
    let err = null;
    try {
      await db.exec(MIGRATION);
    } catch (e) {
      err = e.message;
    }
    check(`migration applies (pass ${i + 1} of 3)`, !err, err ?? "");
  }
}

const POSTER = "33333333-3333-3333-3333-333333333333";
const OTHER = "66666666-6666-6666-6666-666666666666";
const id = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
await db.exec(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'checkout_nudge'`);
await db.exec(`INSERT INTO auth.users (id) VALUES ('${POSTER}'), ('${OTHER}');`);
const job = (n, user, title, category, pay, ageHours, status = "open") =>
  `('${id(n)}', '${user}', '${title}', '${category}', '${status}', '${pay}', now() - interval '${ageHours} hours')`;
await db.exec(`INSERT INTO public.jobs (id, customer_id, title, category, status, payment_status, created_at) VALUES
  ${job(1, POSTER, "Mow my yard", "yard", "unpaid", 2)}, ${job(2, POSTER, "Mow my yard", "yard", "held", 1)},
  ${job(3, POSTER, "Clean gutters", "gutters", "unpaid", 2)}, ${job(4, POSTER, "Gutter cleaning", "gutters", "escrow", 1)},
  ${job(5, POSTER, "Paint fence", "painting", "unpaid", 2)}, ${job(6, POSTER, "Move a couch", "moving", "escrow", 1)},
  ${job(7, POSTER, "Wash car", "car", "unpaid", 2)}, ${job(8, POSTER, "Wash car", "car", "unpaid", 1)},
  ${job(9, POSTER, "Rake leaves", "yard2", "unpaid", 2)}, ${job(10, OTHER, "Rake leaves", "yard2", "escrow", 1)},
  ${job(11, POSTER, "Hang lights", "lights", "unpaid", 30)}, ${job(12, POSTER, "Hang lights", "lights", "escrow", 1)},
  ${job(13, POSTER, "Fix sink", "plumbing", "unpaid", 1)}, ${job(14, POSTER, "Fix sink", "plumbing", "escrow", 2)};`);
const claim = (n) => asRole(db, "service_role", `SELECT public.claim_checkout_nudge('${id(n)}', (SELECT customer_id FROM public.jobs WHERE id = '${id(n)}'), 'cs_1', false) AS r`);

const cases = [
  [1, "not_nudgeable", "re-posted with the same title and the card is held"],
  [3, "not_nudgeable", "re-posted in the same category and paid"],
  [5, "claimed", "a newer paid job of another title and category does not hide it"],
  [7, "claimed", "a newer job that is also unpaid does not hide it"],
  [9, "claimed", "another poster's paid job does not hide it"],
  [11, "claimed", "a paid job made more than 24 hours later does not hide it"],
  [13, "claimed", "an OLDER paid job with the same title does not hide it"],
];
for (const [n, want, why] of cases) {
  const r = await claim(n);
  check(`${why}: ${want}`, r.rows[0]?.r === want, JSON.stringify(r));
}
const r = await claim(1);
check("a superseded job stays not_nudgeable on a re-delivered expiry", r.rows[0]?.r === "not_nudgeable", JSON.stringify(r));
const rows = await tryq(db, `SELECT count(*)::int AS n FROM public.job_checkout_nudges WHERE job_id IN ('${id(1)}', '${id(3)}')`);
check("no claim row is written for a superseded job", rows.rows[0]?.n === 0, JSON.stringify(rows.rows));

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

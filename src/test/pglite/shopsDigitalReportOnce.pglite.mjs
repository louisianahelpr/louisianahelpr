#!/usr/bin/env node
/**
 * PGlite proof for 20261206165330_shops_digital_report_once.sql (fix queue 12-03, Q1-24: SHO-354).
 *
 * A buyer's first "Report a problem" on a paid download opens the problem and tells the shop and every admin once.
 * A second report answers 'already_reported' and tells nobody again; the first note is kept. A test party's report
 * still reaches no admin. The gates before it (order_not_found for someone else's order) still hold.
 *
 *   node src/test/pglite/shopsDigitalReportOnce.pglite.mjs                    # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsDigitalReportOnce.pglite.mjs # RED: the old body (20261112073633)
 *   MUTANT=noCheck node ...                                                    # RED: the check removed
 *
 * Real: shops_report_digital_problem, verbatim from the migration (or, with NEW_MIGRATION=skip, from its previous
 * newest CREATE in 20261112073633). Stubbed, and said so: auth.uid() from a setting; require_feature, is_caller_banned
 * and contact_leak_reason pass; declutter_notify records its call; is_test_subject reads a table.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261206165330_shops_digital_report_once.sql";
const PREV = "20261112073633_shops_audit_highs.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const MUTANTS = {
  noCheck: ["AND h.problem_at IS NOT NULL) THEN", "AND false) THEN"],
};

/** A function's CREATE ... $tag$; from a migration file (the LAST one in that file). */
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  const end = t.indexOf(`\n${tag}`, open) + 1 + tag.length;
  return t.slice(s, end) + ";";
}

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5d0b5d0c-0354-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), ADMIN = U(3), OTHER = U(4), TEST_BUYER = U(5);
const ORDER = U(10), TEST_ORDER = U(11);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL,
  is_digital boolean NOT NULL DEFAULT false, captured_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text);
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.test_subjects (user_id uuid PRIMARY KEY);
CREATE TABLE public.notices (user_id uuid, title text, link text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT p IS NOT NULL AND EXISTS (SELECT 1 FROM public.test_subjects t WHERE t.user_id = p) $f$;
CREATE FUNCTION public.declutter_notify(u uuid, kind text, title text, body text, link text, actor uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notices VALUES (u, title, link) $f$;
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.test_subjects VALUES ('${TEST_BUYER}');
INSERT INTO public.shop_orders (id, buyer_id, seller_id, status, is_digital, captured_at) VALUES
  ('${ORDER}', '${BUYER}', '${SELLER}', 'accepted', true, now() - interval '2 hours'),
  ('${TEST_ORDER}', '${TEST_BUYER}', '${SELLER}', 'accepted', true, now() - interval '2 hours');
`);

if (skip) {
  await db.exec(fnFrom(PREV, "shops_report_digital_problem"));
} else {
  let mig = readFileSync(MIG_DIR + THIS, "utf8");
  const M = process.env.MUTANT ?? "";
  if (M) {
    const m = MUTANTS[M];
    if (!m || mig.split(m[0]).length < 2) throw new Error(`mutant ${M} did not apply`);
    mig = mig.replace(m[0], m[1]);
  }
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}

const q = async (s, p = []) => (await db.query(s, p)).rows;
/** Calls the RPC as `uid`; answers { r } or { err, hint }. */
const report = async (uid, order, note = "Pages 3 to 9 are blank.") => {
  await db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
  try {
    const rows = await q(`SELECT public.shops_report_digital_problem($1, 'broken', $2) AS r`, [order, note]);
    return { r: rows[0].r };
  } catch (e) {
    return { err: e.message, hint: e.hint ?? null };
  }
};
const notices = async () => q(`SELECT user_id, title FROM public.notices ORDER BY title`);

try {
  const first = await report(BUYER, ORDER);
  check(first.r?.result === "reported", "SHO-354: the first report opens the problem", JSON.stringify(first));
  let n = await notices();
  check(n.length === 2 && n.some((x) => x.user_id === SELLER) && n.some((x) => x.user_id === ADMIN),
    "SHO-354: the first report tells the shop and the admin once each", JSON.stringify(n));

  const second = await report(BUYER, ORDER, "Still blank, please look.");
  check(second.err === "already_reported", "SHO-354: a second report answers already_reported", JSON.stringify(second));
  check(second.hint === "You already reported this. Louisiana Helpr is looking at it.", "SHO-354: in plain words (HINT)", String(second.hint));
  n = await notices();
  check(n.length === 2, "SHO-354: a second report sends no notice to the shop or any admin", JSON.stringify(n));
  const h = await q(`SELECT problem_note FROM public.shop_handovers WHERE order_id = $1`, [ORDER]);
  check(h[0]?.problem_note === "The file is broken or will not open: Pages 3 to 9 are blank.", "SHO-354: the first report's note is kept", JSON.stringify(h));

  const third = await report(BUYER, ORDER, "Third tap.");
  check(third.err === "already_reported" && (await notices()).length === 2, "SHO-354: every later tap is refused the same way, still silent");

  await db.exec(`DELETE FROM public.notices`);
  const t1 = await report(TEST_BUYER, TEST_ORDER);
  n = await notices();
  check(t1.r?.result === "reported" && n.length === 1 && n[0].user_id === SELLER, "a test party's first report reaches the shop, never an admin", JSON.stringify(n));
  const t2 = await report(TEST_BUYER, TEST_ORDER);
  check(t2.err === "already_reported" && (await notices()).length === 1, "SHO-354: a test party's second report is refused too");

  const other = await report(OTHER, ORDER);
  check(other.err === "order_not_found", "someone else's order still answers order_not_found (the gate runs before the new check)", JSON.stringify(other));

  const acl = await q(`SELECT has_function_privilege('anon', 'public.shops_report_digital_problem(uuid, text, text)', 'EXECUTE') AS a,
    has_function_privilege('authenticated', 'public.shops_report_digital_problem(uuid, text, text)', 'EXECUTE') AS b`);
  check(acl[0].a === false && acl[0].b === true, "grants: anon cannot call it, a signed-in member can", JSON.stringify(acl));
} catch (e) {
  check(false, `threw: ${e.message}`);
}

console.log(failures ? `\n${failures} FAIL${skip ? " (NEW_MIGRATION=skip)" : ""}` : "\nALL PASS");
process.exit(failures ? 1 : 0);

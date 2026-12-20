#!/usr/bin/env node
/**
 * PGlite proof for 20261220063446_test_held_payouts_never_page.sql: a payout or
 * refund held for review that is TEST money (is_seed row/order, or a payee that
 * public.is_test_subject says is a test account) writes NO error_logs row from
 * payout_held_check, so the owner is never paged about it; a real held row still
 * pages once a day, exactly as before. held_notified_at is stamped on both.
 *
 *   node src/test/pglite/testHeldPayoutsNeverPage.pglite.mjs                       # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/testHeldPayoutsNeverPage.pglite.mjs    # RED: the 20261101234732 body
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/testHeldPayoutsNeverPage.pglite.mjs
 *
 * Stubs carry exactly the columns payout_held_check reads. is_test_subject is a
 * stub with the same contract (profiles.is_seed OR a test_accounts row).
 * Prod sighting: declutter f1154a71-9d2f-4e9a-86a1-b93d9d02f815, run 202612171729e814e7, paged 12-17..12-20.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261220063446_test_held_payouts_never_page.sql";
const OLD = "20261101234732_declutter_manager_payout_admin_held.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const path = process.env.MIGRATION_PATH ?? `${MIG_DIR}${skip ? OLD : THIS}`;

/** The payout_held_check CREATE statement in `sql`, any dollar tag. */
function heldCheck(sql) {
  const m = /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.payout_held_check\s*\(/i.exec(sql);
  if (!m) throw new Error(`no payout_held_check in ${path}`);
  const as = /\bAS\s+(\$\w*\$)/g;
  as.lastIndex = m.index;
  const t = as.exec(sql);
  const end = sql.indexOf(t[1], t.index + t[0].length);
  return `${sql.slice(m.index, end + t[1].length)};`;
}

const db = new PGlite();
await db.exec(`
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT p IS NOT NULL AND (EXISTS (SELECT 1 FROM public.profiles WHERE user_id = p AND is_seed)
                            OR EXISTS (SELECT 1 FROM public.test_accounts WHERE user_id = p)) $f$;
CREATE TABLE public.error_logs (id bigserial PRIMARY KEY, severity text, message text, tags jsonb, context jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.notices (user_id uuid, title text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text) RETURNS void
  LANGUAGE sql AS $f$ INSERT INTO public.notices VALUES (p_user, p_title) $f$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY, order_id uuid, seller_id uuid, amount_cents int, status text,
  review_reason text, held_notified_at timestamptz);
CREATE TABLE public.declutter_manager_payouts (id uuid PRIMARY KEY, manager_id uuid, amount_cents int, status text,
  review_reason text, held_notified_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.helpr_task_payouts (id uuid PRIMARY KEY, helpr_id uuid, amount_cents int, status text,
  review_reason text, held_notified_at timestamptz);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, seller_id uuid, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY, order_id uuid, amount_cents int, status text, review_reason text,
  held_notified_at timestamptz);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text, review_reason text,
  held_notified_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_delivery_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text,
  review_reason text, held_notified_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY, refund_cents int, status text, review_reason text,
  held_notified_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
DO $d$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $d$;
`);

const fn = heldCheck(readFileSync(path, "utf8"));
// Applied 3x: the restatement is replay-safe.
for (let i = 0; i < 3; i++) await db.exec(fn);

const REAL_SELLER = "00000000-0000-0000-0000-0000000000a1";
const SEED_SELLER = "00000000-0000-0000-0000-0000000000a2";
const ENROLLED_SELLER = "00000000-0000-0000-0000-0000000000a3";
await db.exec(`
INSERT INTO public.profiles VALUES ('${REAL_SELLER}', false), ('${SEED_SELLER}', true), ('${ENROLLED_SELLER}', false);
INSERT INTO public.test_accounts VALUES ('${ENROLLED_SELLER}');
INSERT INTO public.declutter_orders VALUES
  ('10000000-0000-0000-0000-000000000001', NULL, false),
  ('10000000-0000-0000-0000-000000000002', NULL, true),
  ('10000000-0000-0000-0000-000000000003', NULL, false);
INSERT INTO public.declutter_payouts VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '${REAL_SELLER}', 500, 'held_for_review', 'real hold', NULL),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '${SEED_SELLER}', 500, 'held_for_review', 'payout_proof_failed: run x', NULL),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', '${ENROLLED_SELLER}', 500, 'held_for_review', 'enrolled test seller', NULL);
`);

let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; };
const rows = async (sql) => (await db.query(sql)).rows;

const n = (await rows(`SELECT public.payout_held_check() AS n`))[0].n;
await rows(`SELECT public.payout_held_check()`); // a second run the same day adds nothing
const logs = await rows(`SELECT tags ->> 'row_id' AS id FROM public.error_logs ORDER BY id`);
const ids = logs.map((l) => l.id);
ok(n === 3, `the check still walks every held row (${n} of 3)`);
ok(ids.includes("20000000-0000-0000-0000-000000000001"), "a REAL held payout still pages (one error_logs row)");
ok(!ids.includes("20000000-0000-0000-0000-000000000002"), "a held payout on an is_seed order (the payout proof's) writes NO error_logs row");
ok(!ids.includes("20000000-0000-0000-0000-000000000003"), "a held payout to an enrolled test account writes NO error_logs row");
ok(ids.length === 1, `exactly one page in total (${ids.length})`);
const stamped = await rows(`SELECT count(*)::int AS c FROM public.declutter_payouts WHERE held_notified_at IS NOT NULL`);
ok(stamped[0].c === 3, `held_notified_at is stamped on all three (${stamped[0].c})`);
const realNotice = await rows(`SELECT count(*)::int AS c FROM public.notices WHERE user_id = '${REAL_SELLER}'`);
ok(realNotice[0].c === 1, "the real payee is told once");

console.log(failed ? `\n${failed} FAILED (${path.split("/").pop()})` : `\nall passed (${path.split("/").pop()})`);
process.exit(failed ? 1 : 0);

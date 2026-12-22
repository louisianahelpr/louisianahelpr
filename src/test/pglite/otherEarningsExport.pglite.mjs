#!/usr/bin/env node
/**
 * PGlite proof for 20261221205004_other_earnings_export (FTU-1356 / FTU-0674 / JOB-336).
 *
 *   node src/test/pglite/otherEarningsExport.pglite.mjs                 every check must PASS (applied 3x)
 *   NEW_MIGRATION=skip node ...                                         must FAIL
 *   MUTANT=<auth|byhand|completed|spent|utc|feepaid|sharepaid|blockpaid> node ...                   must FAIL
 *
 * The tables are stubs with the columns the function reads.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const FILE = new URL("../../../supabase/migrations/20261221205004_other_earnings_export.sql", import.meta.url).pathname;
let sql = readFileSync(FILE, "utf8");
const MUTANTS = {
  auth: ["RAISE EXCEPTION 'Not authorized';", "NULL;"],
  byhand: ["ELSE p.settled_by_hand_cents END AS cents", "ELSE p.amount_cents END AS cents"],
  completed: [" AND j.status::text = 'completed'", ""],
  spent: [" AND r.stripe_transfer_id IS NOT NULL", ""],
  feepaid: [" AND cf.status = 'paid'", ""],
  sharepaid: [" AND cs.status = 'paid'", ""],
  blockpaid: [" AND cb.status = 'paid'", ""],
  utc: ["(p.at AT TIME ZONE 'America/Chicago')::date BETWEEN", "p.at::date BETWEEN"],
};
if (process.env.MUTANT) {
  const [from, to] = MUTANTS[process.env.MUTANT];
  if (!sql.includes(from)) throw new Error(`mutant ${process.env.MUTANT} no longer applies`);
  sql = sql.replace(from, to);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (${detail})`}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = U(1), OTHER = U(2), ADMIN = U(3);
const db = new PGlite();
await db.exec("SET TIME ZONE 'UTC'"); // prod's session zone
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO PUBLIC;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}' $$;
CREATE TYPE public.job_status AS ENUM ('open', 'completed', 'cancelled');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, status public.job_status);
CREATE TABLE public.tips (id uuid DEFAULT gen_random_uuid(), helper_id uuid, job_id uuid, amount numeric, payment_status text, created_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid DEFAULT gen_random_uuid(), order_id uuid, seller_id uuid, item_title text, created_at timestamptz);
CREATE TABLE public.declutter_payouts (order_id uuid, seller_id uuid, amount_cents int, settled_by_hand_cents int, status text, executed_at timestamptz);
CREATE TABLE public.declutter_manager_payouts (order_id uuid, manager_id uuid, amount_cents int, settled_by_hand_cents int, status text, executed_at timestamptz);
CREATE TABLE public.shop_orders (id uuid, seller_id uuid);
CREATE TABLE public.shop_order_lines (id uuid DEFAULT gen_random_uuid(), order_id uuid, title text, created_at timestamptz);
CREATE TABLE public.shop_payouts (order_id uuid, amount_cents int, settled_by_hand_cents int, status text, executed_at timestamptz);
CREATE TABLE public.helpr_tasks (id uuid, title text);
CREATE TABLE public.helpr_task_payouts (task_id uuid, helpr_id uuid, amount_cents int, settled_by_hand_cents int, status text, executed_at timestamptz);
CREATE TABLE public.helpr_task_tips (task_id uuid, helpr_id uuid, tip_cents int, payment_status text, paid_at timestamptz);
CREATE TABLE public.referral_credits (user_id uuid, amount numeric, redeemed boolean, redeemed_at timestamptz, stripe_transfer_id text);
CREATE TABLE public.cancellation_fee_transfers (job_id uuid, helper_id uuid, helper_amount numeric, status text, created_at timestamptz, paid_at timestamptz);
CREATE TABLE public.crew_cancellation_fee_shares (job_id uuid, helper_id uuid, share_amount numeric, status text, created_at timestamptz, paid_at timestamptz);
CREATE TABLE public.crew_block_fees (job_id uuid, helper_id uuid, fee_cents int, status text, created_at timestamptz, paid_at timestamptz);

INSERT INTO public.jobs VALUES ('${U(10)}', 'Mow', 'completed'), ('${U(11)}', 'Gone', 'cancelled');
INSERT INTO public.tips (helper_id, job_id, amount, payment_status, created_at) VALUES
  ('${ME}', '${U(10)}', 5.50, 'paid', '2026-03-01 18:00Z'),
  ('${ME}', '${U(10)}', 70, 'pending', '2026-03-01 18:00Z'),
  ('${ME}', '${U(11)}', 80, 'paid', '2026-03-01 18:00Z'),
  -- 7 PM on Dec 31 in Louisiana: last year's tip.
  ('${ME}', '${U(10)}', 9, 'paid', '2027-01-01 01:00Z'),
  ('${OTHER}', '${U(10)}', 90, 'paid', '2026-03-01 18:00Z');
INSERT INTO public.declutter_cart_items (order_id, seller_id, item_title, created_at) VALUES
  ('${U(20)}', '${ME}', 'Sofa', '2026-02-01Z'), ('${U(20)}', '${ME}', 'Lamp', '2026-02-02Z'), ('${U(20)}', '${ME}', 'Rug', '2026-02-03Z'),
  ('${U(21)}', '${ME}', 'Desk', '2026-02-01Z');
INSERT INTO public.declutter_payouts VALUES
  ('${U(20)}', '${ME}', 4000, NULL, 'succeeded', '2026-02-10 18:00Z'),
  ('${U(21)}', '${ME}', 3000, 2500, 'settled_by_hand', '2026-02-11 18:00Z'),
  ('${U(22)}', '${ME}', 1111, NULL, 'failed', '2026-02-12 18:00Z'),
  ('${U(23)}', '${ME}', 2222, NULL, 'settled_by_hand', '2026-02-12 18:00Z'),
  ('${U(24)}', '${ME}', 3333, NULL, 'pending', NULL);
INSERT INTO public.declutter_manager_payouts VALUES ('${U(25)}', '${ME}', 700, NULL, 'succeeded', '2026-02-13 18:00Z');
INSERT INTO public.shop_orders VALUES ('${U(30)}', '${ME}'), ('${U(31)}', '${OTHER}');
INSERT INTO public.shop_order_lines (order_id, title, created_at) VALUES ('${U(30)}', 'Pralines', '2026-02-01Z');
INSERT INTO public.shop_payouts VALUES ('${U(30)}', 1200, NULL, 'succeeded', '2026-02-14 18:00Z'), ('${U(31)}', 9900, NULL, 'succeeded', '2026-02-14 18:00Z');
INSERT INTO public.helpr_tasks VALUES ('${U(40)}', 'Bring the desk');
INSERT INTO public.helpr_task_payouts VALUES ('${U(40)}', '${ME}', 1500, NULL, 'succeeded', '2026-02-15 18:00Z');
INSERT INTO public.helpr_task_tips VALUES ('${U(40)}', '${ME}', 300, 'paid', '2026-02-16 18:00Z'), ('${U(40)}', '${ME}', 400, 'pending', NULL);
INSERT INTO public.referral_credits VALUES
  ('${ME}', 10, true, '2026-02-17 18:00Z', 'tr_test'),
  ('${ME}', 25, true, '2026-02-17 18:00Z', NULL),
  ('${ME}', 35, false, NULL, NULL);
INSERT INTO public.cancellation_fee_transfers VALUES
  ('${U(11)}', '${ME}', 22.50, 'paid', '2026-02-18 18:00Z', '2026-02-19 18:00Z'),
  ('${U(10)}', '${ME}', 44, 'failed', '2026-02-18 18:00Z', NULL),
  ('${U(11)}', '${OTHER}', 55, 'paid', '2026-02-18 18:00Z', '2026-02-19 18:00Z');
INSERT INTO public.crew_cancellation_fee_shares VALUES
  ('${U(11)}', '${ME}', 7.25, 'paid', '2026-02-20 18:00Z', NULL),
  ('${U(10)}', '${ME}', 66, 'pending', '2026-02-20 18:00Z', NULL);
INSERT INTO public.crew_block_fees VALUES
  ('${U(11)}', '${ME}', 1500, 'paid', '2026-02-18 18:00Z', '2026-02-21 18:00Z'),
  ('${U(10)}', '${ME}', 7700, 'owed', '2026-02-18 18:00Z', NULL);
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(sql);

const read = async (uid, member, a, b, role = "authenticated") => {
  try {
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`);
    const r = await db.query(`SELECT kind, date_paid::text d, title, amount::text a FROM public.get_other_earnings_export('${member}', '${a}', '${b}')`);
    return r.rows.map((x) => `${x.kind}|${x.d}|${x.title}|${x.a}`).sort();
  } catch (e) {
    return `ERR ${e.message}`;
  } finally {
    await db.exec("RESET ROLE");
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify([...b].sort());
const mine = await read(ME, ME, "2026-01-01", "2026-12-31");
check("the year lists every kind once, by Louisiana day, and nothing unpaid", same(mine, [
  "sale|2026-02-10|Sofa + 2|40.00", "sale|2026-02-11|Desk|25.00", "sale|2026-02-13|null|7.00", "sale|2026-02-14|Pralines|12.00",
  "delivery|2026-02-15|Bring the desk|15.00", "tip|2026-02-16|Bring the desk|3.00", "tip|2026-03-01|Mow|5.50", "tip|2026-12-31|Mow|9.00",
  "cancellation_fee|2026-02-19|Gone|22.50", "cancellation_fee|2026-02-20|Gone|7.25", "crew_block_fee|2026-02-21|Gone|15.00",
  "referral|2026-02-17|null|10.00"]), JSON.stringify(mine));
const next = await read(ME, ME, "2027-01-01", "2027-12-31");
check("the next year does not list the Dec 31 evening tip", same(next, []), JSON.stringify(next));
const spy = await read(OTHER, ME, "2026-01-01", "2026-12-31");
check("another member is refused", /Not authorized/.test(String(spy)), JSON.stringify(spy));
const nobody = await read(null, ME, "2026-01-01", "2026-12-31");
check("a caller with no uid is refused", /Not authorized/.test(String(nobody)), JSON.stringify(nobody));
const anon = await read(null, ME, "2026-01-01", "2026-12-31", "anon");
check("anon cannot run it", /permission denied/.test(String(anon)), JSON.stringify(anon));
check("an admin can read it", same(await read(ADMIN, ME, "2026-01-01", "2026-12-31"), mine), "admin differs");
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);

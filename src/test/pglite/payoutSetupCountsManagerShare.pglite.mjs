#!/usr/bin/env node
/**
 * PGlite proof for 20261203154639_payout_setup_counts_manager_share (fix queue 12-03, DEC-273): a manager owed a
 * share of a seller's sale may set up payouts; a manager with only a grant (or a share on an unpaid or free order)
 * may not. The seller, Helpr and Shops rules are unchanged.
 *
 *   node src/test/pglite/payoutSetupCountsManagerShare.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/payoutSetupCountsManagerShare.pglite.mjs # RED: the body before it
 *
 * The "before" body is the newest definition older than the new file (20261027170717_declutter_free_section.sql),
 * cut from the tree. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203154639_payout_setup_counts_manager_share.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the body before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const id = (n) => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), MANAGER_PAID = id(2), MANAGER_GRANT_ONLY = id(3), MANAGER_PAYOUT_ROW = id(4),
  MANAGER_FREE = id(5), NOBODY = id(6), MANAGER_UNPAID = id(7);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE FUNCTION public.job_payment_is_funded(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT p IN ('held','captured') $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, helper_id uuid, payment_status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.job_accept_pending (job_id uuid, helper_id uuid);
CREATE TABLE public.cancellation_fee_transfers (helper_id uuid);
CREATE TABLE public.crew_cancellation_fee_shares (helper_id uuid);
CREATE TABLE public.crew_block_fees (helper_id uuid);
CREATE TABLE public.payout_transfers (helper_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, seller_id uuid, status text, paid_with text);
CREATE TABLE public.declutter_payouts (seller_id uuid);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, seller_id uuid, captured_at timestamptz, status text);
CREATE TABLE public.shop_payouts (order_id uuid);
CREATE TABLE public.helpr_tasks (helpr_id uuid, status text);
CREATE TABLE public.helpr_task_payouts (helpr_id uuid);
CREATE TABLE public.declutter_manager_payouts (manager_id uuid);
CREATE TABLE public.declutter_order_manager_shares (order_id uuid, manager_id uuid);
-- a paid card sale with a manager's share
INSERT INTO public.declutter_orders VALUES ('${id(101)}', '${SELLER}', 'paid', 'card');
INSERT INTO public.declutter_order_manager_shares VALUES ('${id(101)}', '${MANAGER_PAID}');
-- a share on an order still in the cart (not paid): owes nothing yet
INSERT INTO public.declutter_orders VALUES ('${id(102)}', '${SELLER}', 'in_cart', 'card');
INSERT INTO public.declutter_order_manager_shares VALUES ('${id(102)}', '${MANAGER_UNPAID}');
-- a free claim: owes nothing
INSERT INTO public.declutter_orders VALUES ('${id(103)}', '${id(9)}', 'paid', 'free');
INSERT INTO public.declutter_order_manager_shares VALUES ('${id(103)}', '${MANAGER_FREE}');
-- a manager payout row recorded to them
INSERT INTO public.declutter_manager_payouts VALUES ('${MANAGER_PAYOUT_ROW}');
`);

if (MODE) await db.exec(bodyBefore("payout_setup_hire_allowed"));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const allowed = async (uid) => (await db.query(`SELECT public.payout_setup_hire_allowed($1::uuid) AS ok`, [uid])).rows[0].ok;

check("a manager with a share of a paid sale may set up payouts", (await allowed(MANAGER_PAID)) === true);
check("a manager with a payout row recorded to them may set up payouts", (await allowed(MANAGER_PAYOUT_ROW)) === true);
check("a manager with only a grant (no share) may not", (await allowed(MANAGER_GRANT_ONLY)) === false);
check("a manager whose share sits on an unpaid order may not", (await allowed(MANAGER_UNPAID)) === false);
check("a manager whose share sits on a free claim may not", (await allowed(MANAGER_FREE)) === false);
check("the seller of a paid sale still may (seller rule unchanged)", (await allowed(SELLER)) === true);
check("nobody owed anything may not", (await allowed(NOBODY)) === false);
check("a null id never allows", (await allowed(null)) === false);

if (!MODE) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'payout_setup_hire_allowed'`)).rows[0].a;
  check("only service_role may run it (not anon, not authenticated)", /service_role=X/.test(acl) && !/authenticated=X/.test(acl) && !/anon=X/.test(acl) && !/(?:^\{|,)=X/.test(acl), acl);
}

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

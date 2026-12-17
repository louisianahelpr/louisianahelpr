#!/usr/bin/env node
/**
 * PGlite proof for 20261217024427_export_my_data_shops_money_and_details.sql (SHO-481, Shops deep audit 12-03).
 * Download My Data carries the Shops money and shop details: the shop gets its payouts (never the buyer); both sides of
 * an order get its refunds, hand-recorded refunds and delivery refunds; the owner gets the shop's hours, FAQs and item
 * options. Stripe ids, error text, staff ids and staff notes are left out. A stranger gets empty sections.
 *
 *   node src/test/pglite/exportShopsMoneyAndDetails.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/exportShopsMoneyAndDetails.pglite.mjs  # RED: 20261212132303's body has no sections
 *
 * Only the export_my_data statements (DROP / CREATE / REVOKE / GRANT) are applied. Every table export_my_data reads
 * is stubbed with the columns it reads (the exportReferralCreditRemovals.pglite.mjs method); the Shops tables below get
 * the columns this proof checks.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
const FILE = skip ? "20261212132303_export_my_data_referral_credit_removals.sql" : "20261217024427_export_my_data_shops_money_and_details.sql";
const SQL = readFileSync(process.env.MIGRATION_PATH ?? DIR + FILE, "utf8");

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5b0481e0-0194-4000-9000-${String(n).padStart(12, "0")}`;
const [SELLER, BUYER, STRANGER] = [1, 2, 3].map(U);
const [SHOP, ITEM, ORDER, PAYOUT, REFUND, DREFUND] = [10, 11, 20, 30, 31, 32].map(U);

/** The export_my_data statements of the migration: the no-arg DROP, the (uuid) CREATE (any dollar tag), its REVOKE/GRANT. */
function exportStatements(sql) {
  const out = [];
  const drop = /^DROP FUNCTION IF EXISTS public\.export_my_data\(\);$/m.exec(sql);
  if (drop) out.push(drop[0]);
  const s = sql.lastIndexOf("CREATE OR REPLACE FUNCTION public.export_my_data(p_user_id uuid)");
  if (s < 0) throw new Error("export_my_data(uuid) not found");
  const tag = sql.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = sql.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  out.push(sql.slice(s, sql.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";");
  for (const m of sql.matchAll(/^(?:REVOKE|GRANT) [^\n]*public\.export_my_data\(uuid\)[^\n]*;$/gm)) out.push(m[0]);
  return out.join("\n");
}

const db = await PGlite.create();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now());
`);
for (let i = 0; i < 3; i++) {
  try { await db.exec(exportStatements(SQL)); check(true, `${FILE}'s export_my_data applies (run ${i + 1} of 3)`); }
  catch (e) { check(false, `${FILE}'s export_my_data applies (run ${i + 1} of 3)`, e.message); }
}
const priv = (await db.query(`SELECT has_function_privilege('anon', 'public.export_my_data(uuid)', 'EXECUTE') AS a,
  has_function_privilege('authenticated', 'public.export_my_data(uuid)', 'EXECUTE') AS b,
  has_function_privilege('service_role', 'public.export_my_data(uuid)', 'EXECUTE') AS c`)).rows[0];
check(!priv.a && !priv.b && priv.c, "export_my_data stays service_role only", JSON.stringify(priv));

// Stub every other table the body reads, with the columns it reads.
const def = (await db.query(`SELECT pg_get_functiondef('public.export_my_data(uuid)'::regprocedure) AS d`)).rows[0].d;
const body = def.slice(def.indexOf("BEGIN"));
const tables = new Map();
for (const chunk of body.split(/;\s*\n/)) {
  const alias = new Map();
  for (const m of chunk.matchAll(/\b(?:FROM|JOIN)\s+(public|auth|storage)\.(\w+)\s+(?:AS\s+)?(\w+)/gi)) {
    const t = `${m[1]}.${m[2]}`;
    if (!tables.has(t)) tables.set(t, new Set());
    if (!alias.has(m[3])) alias.set(m[3], new Set());
    alias.get(m[3]).add(t);
  }
  for (const m of chunk.matchAll(/\b([a-z]\w*)\.([a-z_]\w*)\b/g)) for (const t of alias.get(m[1]) ?? []) tables.get(t).add(m[2]);
}
const BOOL = new Set([...body.matchAll(/coalesce\(\w+\.(\w+),\s*(?:true|false)\)|\w+\.(\w+) IS (?:NOT )?(?:TRUE|FALSE)\b/gi)].map((m) => m[1] ?? m[2]));
const TEXT_COLS = new Set([...body.matchAll(/\w+\.(\w+)\s*(?:=|<>|IN)\s*\(?'[a-z_]+'/g)].map((m) => m[1]));
const typeOf = (c) =>
  TEXT_COLS.has(c) ? "text"
  : BOOL.has(c) ? "boolean"
  : c === "id" || c.endsWith("_id") || c.endsWith("_by") ? "uuid"
  : c.endsWith("_at") || c === "slot_start" || c === "slot_end" ? "timestamptz"
  : c.endsWith("_on") || c === "pickup_day" ? "date"
  : c.startsWith("is_") ? "boolean"
  : c.endsWith("_cents") || c === "rating" || c === "slot_no" ? "integer"
  : c === "weekdays" ? "smallint[]"
  : "text";
const stubs = [];
for (const [t, cols] of tables) {
  cols.delete("id");
  const colSql = ["id uuid PRIMARY KEY DEFAULT gen_random_uuid()", ...[...cols].map((c) => `${c} ${typeOf(c)}`)];
  stubs.push(`CREATE TABLE IF NOT EXISTS ${t} (${colSql.join(", ")});`);
}
await db.exec(stubs.join("\n"));
await db.exec(`
  ALTER TABLE public.declutter_manager_grants ALTER COLUMN ended_by TYPE uuid USING NULL;
  CREATE TABLE IF NOT EXISTS public.helpr_tasks (id uuid PRIMARY KEY);
  ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS status text, ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
  -- The Shops tables this proof checks (columns the body does not name, so the stubs above lack them).
  CREATE TABLE IF NOT EXISTS public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  ALTER TABLE public.shop_payouts ADD COLUMN IF NOT EXISTS order_id uuid, ADD COLUMN IF NOT EXISTS amount_cents integer,
    ADD COLUMN IF NOT EXISTS status text, ADD COLUMN IF NOT EXISTS stripe_transfer_id text, ADD COLUMN IF NOT EXISTS last_error text,
    ADD COLUMN IF NOT EXISTS review_reason text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
  CREATE TABLE IF NOT EXISTS public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  ALTER TABLE public.shop_refunds ADD COLUMN IF NOT EXISTS order_id uuid, ADD COLUMN IF NOT EXISTS refund_cents integer,
    ADD COLUMN IF NOT EXISTS stripe_refund_id text, ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text, ADD COLUMN IF NOT EXISTS note text,
    ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
  CREATE TABLE IF NOT EXISTS public.shop_hand_refunds (id uuid);
  ALTER TABLE public.shop_hand_refunds ADD COLUMN IF NOT EXISTS order_id uuid, ADD COLUMN IF NOT EXISTS amount_cents integer,
    ADD COLUMN IF NOT EXISTS recorded_by uuid, ADD COLUMN IF NOT EXISTS stripe_refund_id text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
  CREATE TABLE IF NOT EXISTS public.shop_delivery_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  ALTER TABLE public.shop_delivery_refunds ADD COLUMN IF NOT EXISTS order_id uuid, ADD COLUMN IF NOT EXISTS refund_cents integer,
    ADD COLUMN IF NOT EXISTS stripe_refund_id text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
  CREATE TABLE IF NOT EXISTS public.shop_hours (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  ALTER TABLE public.shop_hours ADD COLUMN IF NOT EXISTS shop_id uuid, ADD COLUMN IF NOT EXISTS weekday integer, ADD COLUMN IF NOT EXISTS opens_local text;
  CREATE TABLE IF NOT EXISTS public.shop_faqs (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  ALTER TABLE public.shop_faqs ADD COLUMN IF NOT EXISTS shop_id uuid, ADD COLUMN IF NOT EXISTS position integer, ADD COLUMN IF NOT EXISTS question text;
  CREATE TABLE IF NOT EXISTS public.shop_item_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  ALTER TABLE public.shop_item_variants ADD COLUMN IF NOT EXISTS item_id uuid, ADD COLUMN IF NOT EXISTS position integer, ADD COLUMN IF NOT EXISTS price_cents integer;
  CREATE OR REPLACE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.user_may_see_job_address(j uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
  INSERT INTO auth.users (id, email) VALUES ('${SELLER}', 's@example.com'), ('${BUYER}', 'b@example.com'), ('${STRANGER}', 'x@example.com');
  INSERT INTO public.shops (id, owner_id) VALUES ('${SHOP}', '${SELLER}');
  INSERT INTO public.shop_items (id, owner_id) VALUES ('${ITEM}', '${SELLER}');
  INSERT INTO public.shop_orders (id, buyer_id, seller_id) VALUES ('${ORDER}', '${BUYER}', '${SELLER}');
  INSERT INTO public.shop_payouts (id, order_id, amount_cents, status, stripe_transfer_id, last_error, review_reason)
    VALUES ('${PAYOUT}', '${ORDER}', 4200, 'succeeded', 'tr_secret', 'boom', 'staff note');
  INSERT INTO public.shop_refunds (id, order_id, refund_cents, stripe_refund_id, stripe_payment_intent_id, note)
    VALUES ('${REFUND}', '${ORDER}', 1000, 're_secret', 'pi_secret', 'staff note');
  INSERT INTO public.shop_hand_refunds (id, order_id, amount_cents, recorded_by, stripe_refund_id) VALUES ('${U(33)}', '${ORDER}', 500, '${STRANGER}', 're_hand');
  INSERT INTO public.shop_delivery_refunds (id, order_id, refund_cents, stripe_refund_id) VALUES ('${DREFUND}', '${ORDER}', 800, 're_del');
  INSERT INTO public.shop_hours (shop_id, weekday, opens_local) VALUES ('${SHOP}', 1, '09:00');
  INSERT INTO public.shop_faqs (shop_id, position, question) VALUES ('${SHOP}', 1, 'Do you deliver?');
  INSERT INTO public.shop_item_variants (item_id, position, price_cents) VALUES ('${ITEM}', 1, 1500);
`);
const exportOf = async (uid) => {
  try { return (await db.query(`SELECT public.export_my_data('${uid}') AS j`)).rows[0].j; } catch (e) { check(false, `export_my_data runs for ${uid}`, e.message); return null; }
};
const seller = await exportOf(SELLER), buyer = await exportOf(BUYER), stranger = await exportOf(STRANGER);
const one = (x) => (Array.isArray(x) && x.length === 1 ? x[0] : null);
const p = one(seller?.shop_payouts);
check(p?.id === PAYOUT && p.amount_cents === 4200 && p.status === "succeeded", "the shop gets its payout", JSON.stringify(seller?.shop_payouts));
check(p && !("stripe_transfer_id" in p) && !("last_error" in p) && !("review_reason" in p), "  without the Stripe id, error text or staff note", JSON.stringify(p));
check(JSON.stringify(buyer?.shop_payouts) === "[]", "the buyer never gets the shop's payout", JSON.stringify(buyer?.shop_payouts));
for (const [who, x] of [["the buyer", buyer], ["the shop", seller]]) {
  const r = one(x?.shop_refunds);
  check(r?.id === REFUND && r.refund_cents === 1000 && !("stripe_refund_id" in r) && !("stripe_payment_intent_id" in r) && !("note" in r),
    `${who} gets the order's refund, without Stripe ids or the staff note`, JSON.stringify(x?.shop_refunds));
  const h = one(x?.shop_hand_refunds);
  check(h?.amount_cents === 500 && !("recorded_by" in h) && !("stripe_refund_id" in h), `${who} gets the hand-recorded refund, without who recorded it`, JSON.stringify(x?.shop_hand_refunds));
  const d = one(x?.shop_delivery_refunds);
  check(d?.id === DREFUND && d.refund_cents === 800 && !("stripe_refund_id" in d), `${who} gets the delivery refund`, JSON.stringify(x?.shop_delivery_refunds));
}
check(Number(one(seller?.shop_hours)?.weekday) === 1, "the owner gets the shop's opening hours", JSON.stringify(seller?.shop_hours));
check(one(seller?.shop_faqs)?.question === "Do you deliver?", "the owner gets the shop's FAQs", JSON.stringify(seller?.shop_faqs));
check(one(seller?.shop_item_variants)?.price_cents === 1500, "the owner gets the item options", JSON.stringify(seller?.shop_item_variants));
check(JSON.stringify(buyer?.shop_hours) === "[]" && JSON.stringify(buyer?.shop_faqs) === "[]" && JSON.stringify(buyer?.shop_item_variants) === "[]",
  "the buyer does not get the shop's hours, FAQs or options (not theirs)");
for (const k of ["shop_payouts", "shop_refunds", "shop_hand_refunds", "shop_delivery_refunds", "shop_hours", "shop_faqs", "shop_item_variants"]) {
  check(JSON.stringify(stranger?.[k]) === "[]", `a stranger gets an empty ${k}`, JSON.stringify(stranger?.[k]));
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

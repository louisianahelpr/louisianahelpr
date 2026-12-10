#!/usr/bin/env node
/**
 * PGlite proof for 20261211001000_q4_64_payout_notices_say_you_money.sql (fix queue 12-03, Q4-64, DEC-286).
 *
 *   node src/test/pglite/q464PayoutNoticesSayYouMoney.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q464PayoutNoticesSayYouMoney.pglite.mjs # RED: the body before it
 *
 * A seller with no payout account reads "Set up payouts in You › Money" on "Handover done" (code and admin), and a
 * manager with no payout account reads it on "You earned a share", linked to /profile?tab=earnings. A manager who can
 * be paid keeps the Selling tab link; the payout rows are unchanged.
 *
 * Real: declutter_complete_handover (the newest definition before this migration, then this one),
 * declutter_order_items_named. Stubbed (said in the SQL below): declutter_notify (writes the row as given),
 * declutter_new_handover_code, declutter_consume_fee_debt (0), declutter_manager_share_cents (100 when a share row
 * exists), declutter_manager_first_name, declutter_delivery_tip_open (false).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261211001000_q4_64_payout_notices_say_you_money.sql");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function cut(file, name) {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const PAID_SELLER = "c0000000-0000-4000-8000-000000000001";
const NEW_SELLER = "c0000000-0000-4000-8000-000000000002";
const BUYER = "c0000000-0000-4000-8000-000000000003";
const NEW_MANAGER = "c0000000-0000-4000-8000-000000000004";
const PAID_MANAGER = "c0000000-0000-4000-8000-000000000005";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, stripe_account_id text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  status text DEFAULT 'sold', updated_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, status text,
  close_reason text, closed_at timestamptz, handed_over_at timestamptz, paid_with text DEFAULT 'card',
  handover text DEFAULT 'pickup', items_cents int DEFAULT 500, delivery_cents int DEFAULT 0);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid,
  status text DEFAULT 'paid', price_cents int DEFAULT 500, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, confirmed_at timestamptz, confirmed_by text);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, seller_id uuid,
  items_cents int, delivery_cents int, manager_share_cents int, debt_cents int, amount_cents int, status text);
CREATE TABLE public.declutter_order_manager_shares (order_id uuid, grant_id uuid, manager_id uuid, share_type text, share_pct int);
CREATE TABLE public.declutter_manager_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, seller_payout_id uuid,
  grant_id uuid, seller_id uuid, manager_id uuid, share_cents int, amount_cents int, status text);
-- Only for the row types the handover declares (a pickup order never reads them).
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, status text, stuck_stage text);
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);

CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, ty, ti, m, l) $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
CREATE FUNCTION public.declutter_manager_share_cents(o uuid) RETURNS integer LANGUAGE sql
  AS $$ SELECT CASE WHEN EXISTS (SELECT 1 FROM public.declutter_order_manager_shares s WHERE s.order_id = o) THEN 100 ELSE 0 END $$;
CREATE FUNCTION public.declutter_consume_fee_debt(u uuid, k text, c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_manager_first_name(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Mo' $$;
CREATE FUNCTION public.declutter_delivery_tip_open(o uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
await db.exec(cut("20261028210552_declutter_sale_notices_name_inline.sql", "declutter_order_items_named"));
// The body before this migration.
await db.exec(cut("20261210200527_q4_34_block_preview_free_and_seller_review_links.sql", "declutter_complete_handover"));
let applied = 0;
if (!skip) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
await db.exec(`INSERT INTO public.profiles (user_id, full_name, stripe_account_id) VALUES
  ('${PAID_SELLER}', 'Sam S.', 'acct_1'), ('${NEW_SELLER}', 'Nan N.', NULL), ('${BUYER}', 'Bea B.', NULL),
  ('${NEW_MANAGER}', 'Mo M.', NULL), ('${PAID_MANAGER}', 'Pat P.', 'acct_2');`);

async function handover({ seller, title, by = "code", manager = null }) {
  const it = await one(`INSERT INTO public.declutter_items (seller_id, title) VALUES ($1, $2) RETURNING id`, [seller, title]);
  const o = await one(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status) VALUES ($1, $2, 'paid') RETURNING id`, [seller, BUYER]);
  await q(`INSERT INTO public.declutter_cart_items (order_id, item_id) VALUES ($1, $2)`, [o.id, it.id]);
  if (manager) await q(`INSERT INTO public.declutter_order_manager_shares (order_id, grant_id, manager_id, share_type, share_pct)
    VALUES ($1, gen_random_uuid(), $2, 'percent', 20)`, [o.id, manager]);
  await q(`SELECT public.declutter_complete_handover($1, $2)`, [o.id, by]);
  return o.id;
}
const note = async (user, title, link) => one(`SELECT message, link FROM public.notifications WHERE user_id = $1 AND title = $2
  AND ($3::text IS NULL OR message LIKE '%' || $3 || '%') ORDER BY message LIMIT 1`, [user, title, link ?? null]);

// Seller with no payout account, code handover.
await handover({ seller: NEW_SELLER, title: "Oak desk" });
const s1 = (await note(NEW_SELLER, "Handover done", "Oak desk"))?.message ?? "";
check("DEC-286: the seller with no payout account is sent to You › Money",
  s1 === 'The handover of "Oak desk" is done. Set up payouts in You › Money to get your $5.00. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', s1);
check("DEC-286: no seller notice names Settings", !s1.includes("Settings"), s1);
// Same seller, admin decision.
await handover({ seller: NEW_SELLER, title: "Lamp", by: "admin" });
const s2 = (await note(NEW_SELLER, "Handover done", "Lamp"))?.message ?? "";
check("DEC-286: the admin-decided words say You › Money too",
  s2.includes("Set up payouts in You › Money to get your $5.00. We send it as soon as you do."), s2);

// Manager with no payout account.
const mo = await handover({ seller: PAID_SELLER, title: "Rug", manager: NEW_MANAGER });
const m1 = await note(NEW_MANAGER, "You earned a share");
check("DEC-286: the manager with no payout account is sent to You › Money",
  (m1?.message ?? "").endsWith("Next: set up payouts in You › Money to get it. We send it as soon as you do and the sale is final."), m1?.message);
check("DEC-286: that manager's notice opens You › Money", m1?.link === "/profile?tab=earnings", m1?.link);
// Manager who can be paid keeps the Selling tab link.
await handover({ seller: PAID_SELLER, title: "Chair", manager: PAID_MANAGER });
const m2 = await note(PAID_MANAGER, "You earned a share");
check("a manager who can be paid keeps the Selling tab link", m2?.link === "/declutter?tab=selling", m2?.link);
check("the payout rows are unchanged ($4.00 seller, $1.00 manager)",
  (await one(`SELECT amount_cents FROM public.declutter_payouts WHERE order_id = $1`, [mo]))?.amount_cents === 400
  && (await one(`SELECT amount_cents FROM public.declutter_manager_payouts WHERE order_id = $1`, [mo]))?.amount_cents === 100);

console.log(failures ? `\n${failures} FAIL` : "\nall PASS");
process.exit(failures ? 1 : 0);

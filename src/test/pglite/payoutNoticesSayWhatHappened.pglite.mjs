#!/usr/bin/env node
/**
 * PGlite proof for 20261203231748_payout_notices_say_what_happened.sql (fix queue 12-03, Q4-31).
 *
 *   DEC-471  helpr_task_send_message: a shop delivery's chat notice to the Shops buyer and the shop is 'shops_messages';
 *            the Helpr's (a /declutter?tab=deliver link) and every Declutter delivery's stay 'declutter_sales'.
 *   DEC-294  admin_payout_settle_by_hand: a payout settled by hand tells its payee "Your payout was sent", naming the
 *            items of a Declutter order and linking to that sale; a refund settled by hand sends no payout notice.
 *   DEC-290  payout_payee_wait_seen: no_account is told to add a bank (never "Finish"); no reminder names an
 *            "Earnings tab" or promises "right away" (identity included); they name You › Money. A payee whose old
 *            account stripe-connect cleared (a server 'stale-clear' error_logs row) is told it stopped working; a
 *            client-written row with the same kind changes nothing.
 *
 *   node src/test/pglite/payoutNoticesSayWhatHappened.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/payoutNoticesSayWhatHappened.pglite.mjs # RED (the shipped bodies)
 *   MIGRATION_PATH=<planted copy> node ...                                          # RED on a planted defect
 *
 * World: cut-down prod-shaped tables. With NEW_MIGRATION=skip the three bodies are cut VERBATIM from their newest
 * shipped CREATE (20261106203016, 20261203162815, 20261101233256). money_ref_in_use is cut verbatim from
 * 20261019070737. Stubs: has_role (ADMIN), declutter_notify (records the call), declutter_order_items_named,
 * helpr_task_lock, helpr_task_source_require_feature, is_caller_banned, are_users_blocked.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = `${DIR}20261203231748_payout_notices_say_what_happened.sql`;
const SKIP = process.env.NEW_MIGRATION === "skip";

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), SELLER = U(2), BUYER = U(3), HELPR = U(4), SHOP = U(5), NEWBIE = U(6), HALFWAY = U(7);
const T_SHOP = U(10), T_DECL = U(11);
const ORDER = U(20), SHOP_ORDER = U(21);
const PAY_DECL = U(30), PAY_SHOP = U(31), PAY_TASK = U(32), REF_DECL = U(33);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
  CREATE TABLE public.notices (user_id uuid, type text, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title, p_message, p_link) $$;
  CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Oak chair'::text $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text, ban_status text, is_seed boolean DEFAULT false);
  CREATE TABLE public.payout_holds (helper_id uuid);
  CREATE TABLE public.error_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, message text,
    tags jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.payout_payee_reminders (payee_id uuid PRIMARY KEY, last_reminded_at timestamptz);
  CREATE TABLE public.payout_payee_waits (payout_kind text, payout_id uuid, payee_id uuid, category text, last_reason text,
    first_waiting_at timestamptz NOT NULL DEFAULT now(), last_checked_at timestamptz, last_reminded_at timestamptz,
    ops_paged_at timestamptz, paged_category text, PRIMARY KEY (payout_kind, payout_id));
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE TABLE public.payout_settlements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stripe_ref text UNIQUE, off_stripe_note text,
    row_kind text NOT NULL, row_id uuid NOT NULL, amount_cents int NOT NULL);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
  CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY, order_id uuid, amount_cents int, status text, stripe_transfer_id text,
    attempts int DEFAULT 0, settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text, executed_at timestamptz);
  CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text, attempts int DEFAULT 0);
  CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY, order_id uuid, seller_id uuid, amount_cents int, status text,
    stripe_transfer_id text, settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text, executed_at timestamptz);
  CREATE TABLE public.declutter_manager_payouts (LIKE public.declutter_payouts INCLUDING ALL);
  ALTER TABLE public.declutter_manager_payouts ADD COLUMN manager_id uuid;
  CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text, stripe_payment_intent_id text,
    stripe_refund_ref text, payment_livemode boolean, settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text,
    executed_at timestamptz);
  CREATE TABLE public.declutter_hand_refunds (stripe_refund_id text PRIMARY KEY, stripe_payment_intent_id text, order_id uuid,
    refund_row_id uuid, amount_cents int, livemode boolean, hand_outcome text, failed_at timestamptz);
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text, source_id uuid, helpr_id uuid, customer_id uuid,
    pickup_contact_id uuid, status text, accepted_at timestamptz, title text);
  CREATE TABLE public.helpr_task_payouts (id uuid PRIMARY KEY, task_id uuid, helpr_id uuid, amount_cents int, status text,
    stripe_transfer_id text, attempts int DEFAULT 0, settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text,
    executed_at timestamptz);
  CREATE TABLE public.helpr_task_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid, sender_id uuid,
    sender_side text, body text, created_at timestamptz NOT NULL DEFAULT now());
  CREATE FUNCTION public.helpr_task_lock(p uuid) RETURNS public.helpr_tasks LANGUAGE sql AS $$ SELECT * FROM public.helpr_tasks WHERE id = p FOR UPDATE $$;
  CREATE FUNCTION public.helpr_task_source_require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
// The money_ref_in_use body reads tables this world does not need; a stub that says "not in use" is enough here.
await db.exec(`CREATE FUNCTION public.money_ref_in_use(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;`);

if (SKIP) {
  await db.exec(cutFn("20261106203016_shops_helpr_delivery_reads.sql", "helpr_task_send_message"));
  await db.exec(cutFn("20261203162815_shops_gave_up_payouts_settle_by_hand.sql", "admin_payout_settle_by_hand"));
  await db.exec(cutFn("20261101233256_declutter_manager_payout_kind.sql", "payout_payee_wait_seen"));
} else {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? NEW, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

await db.exec(`
  INSERT INTO public.profiles (user_id) VALUES ('${SELLER}'), ('${BUYER}'), ('${HELPR}'), ('${SHOP}'), ('${NEWBIE}'), ('${HALFWAY}');
  INSERT INTO public.helpr_tasks VALUES
    ('${T_SHOP}', 'shop_delivery', NULL, '${HELPR}', '${BUYER}', '${SHOP}', 'accepted', now() - interval '1 hour', 'Fig jam'),
    ('${T_DECL}', 'declutter_delivery', NULL, '${HELPR}', '${BUYER}', '${SELLER}', 'accepted', now() - interval '1 hour', 'Oak chair');
  INSERT INTO public.shop_orders VALUES ('${SHOP_ORDER}', '${BUYER}', '${SHOP}');
  INSERT INTO public.declutter_payouts (id, order_id, seller_id, amount_cents, status) VALUES ('${PAY_DECL}', '${ORDER}', '${SELLER}', 4000, 'held_for_review');
  INSERT INTO public.shop_payouts (id, order_id, amount_cents, status) VALUES ('${PAY_SHOP}', '${SHOP_ORDER}', 1800, 'held_for_review');
  INSERT INTO public.helpr_task_payouts (id, task_id, helpr_id, amount_cents, status) VALUES ('${PAY_TASK}', '${T_DECL}', '${HELPR}', 1200, 'held_for_review');
  INSERT INTO public.declutter_refunds (id, order_id, refund_cents, status, stripe_payment_intent_id) VALUES ('${REF_DECL}', '${ORDER}', 500, 'held_for_review', 'pi_1');
`);

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) failures++; };
async function asUser(uid, fn) {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  try { return await fn(); } finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
}
const notices = async (user) => (await db.query(`SELECT type, title, message, link FROM public.notices WHERE user_id = $1`, [user])).rows;
const clear = () => db.exec(`DELETE FROM public.notices`);

// DEC-471: a shop delivery's chat.
await asUser(HELPR, () => db.query(`SELECT public.helpr_task_send_message($1, 'On my way')`, [T_SHOP]));
const toBuyer = await notices(BUYER), toShop = await notices(SHOP);
ok(toBuyer.length === 1 && toBuyer[0].type === "shops_messages" && toBuyer[0].link === "/shops/orders",
  `DEC-471: the Shops buyer's chat notice is shops_messages (${JSON.stringify(toBuyer)})`);
ok(toShop.length === 1 && toShop[0].type === "shops_messages" && toShop[0].link === "/shops/dashboard",
  `DEC-471: the shop's chat notice is shops_messages (${JSON.stringify(toShop)})`);
await clear();
await asUser(SHOP, () => db.query(`SELECT public.helpr_task_send_message($1, 'It is ready')`, [T_SHOP]));
const toHelpr = await notices(HELPR);
ok(toHelpr.length === 1 && toHelpr[0].type === "declutter_sales" && toHelpr[0].link === "/declutter?tab=deliver",
  `DEC-471: the Helpr's notice (their Declutter delivery work) keeps declutter_sales (${JSON.stringify(toHelpr)})`);
await clear();
await asUser(HELPR, () => db.query(`SELECT public.helpr_task_send_message($1, 'On my way')`, [T_DECL]));
const declTypes = (await db.query(`SELECT DISTINCT type FROM public.notices`)).rows.map((r) => r.type);
ok(declTypes.length === 1 && declTypes[0] === "declutter_sales", `DEC-471: a Declutter delivery's chat stays declutter_sales (${declTypes})`);
await clear();

// DEC-294: a payout settled by hand tells its payee.
await asUser(ADMIN, () => db.query(`SELECT public.admin_payout_settle_by_hand('declutter', $1, 'other: paid by check', 4000, 'Check mailed')`, [PAY_DECL]));
const s1 = await notices(SELLER);
ok(s1.length === 1 && s1[0].title === "Your payout was sent" && s1[0].message === "Louisiana Helpr paid you $40.00 for Oak chair."
  && s1[0].link === `/declutter?tab=selling&order=${ORDER}` && s1[0].type === "payment",
  `DEC-294: the seller is told, with the item and a link to the sale (${JSON.stringify(s1)})`);
await asUser(ADMIN, () => db.query(`SELECT public.admin_payout_settle_by_hand('shop', $1, 'tr_abc123', 1800, 'Sent in Stripe')`, [PAY_SHOP]));
const s2 = await notices(SHOP);
ok(s2.length === 1 && s2[0].message === "Louisiana Helpr paid you $18.00." && s2[0].link === "/profile?tab=earnings",
  `DEC-294: a shop payout tells the shop, naming no Declutter item (${JSON.stringify(s2)})`);
await asUser(ADMIN, () => db.query(`SELECT public.admin_payout_settle_by_hand('helpr_task', $1, 'other: cash', 1200, 'Paid in cash')`, [PAY_TASK]));
const s3 = await notices(HELPR);
ok(s3.length === 1 && s3[0].message === "Louisiana Helpr paid you $12.00 for Oak chair.", `DEC-294: a Helpr task payout names the task (${JSON.stringify(s3)})`);
await clear();
await asUser(ADMIN, () => db.query(`SELECT public.admin_payout_settle_by_hand('declutter_refund', $1, 'other: cash back', 500, 'Cash')`, [REF_DECL]));
ok((await notices(BUYER)).length === 0, "DEC-294: a refund settled by hand sends no payout notice");

// DEC-290: the payee reminder.
await db.query(`SELECT public.payout_payee_wait_seen('declutter', $1, $2, 4000, 'no_account', 'no account')`, [U(40), NEWBIE]);
const w1 = await notices(NEWBIE);
ok(w1.length === 1 && w1[0].title === "Add your bank to get your $40.00" && !/finish/i.test(w1[0].title + w1[0].message),
  `DEC-290: no_account is told to add a bank, never "Finish" (${JSON.stringify(w1)})`);
await db.query(`SELECT public.payout_payee_wait_seen('declutter', $1, $2, 2500, 'setup_unfinished', 'details due')`, [U(41), HALFWAY]);
const w2 = await notices(HALFWAY);
ok(w2.length === 1 && w2[0].title === "Finish payout setup to get paid", `DEC-290: setup_unfinished keeps "Finish payout setup" (${JSON.stringify(w2)})`);
ok(w1.length === 1 && /from your sale/.test(w1[0].message), `DEC-290: a seller's no_account reminder says it is from their sale (${JSON.stringify(w1)})`);
// DEC-290 review: unpayableNow skips helpr_task and declutter_manager rows as no_account too; neither is a sale.
const DRIVER = U(8), MANAGER = U(9);
await db.query(`SELECT public.payout_payee_wait_seen('helpr_task', $1, $2, 1200, 'no_account', 'no account')`, [U(42), DRIVER]);
const w3 = await notices(DRIVER);
ok(w3.length === 1 && !/sale/i.test(w3[0].message) && w3[0].message.startsWith("$12.00 is waiting for you. Add your bank"),
  `DEC-290: a delivery Helpr's no_account reminder never calls their pay a sale (${JSON.stringify(w3)})`);
await db.query(`SELECT public.payout_payee_wait_seen('declutter_manager', $1, $2, 900, 'no_account', 'no account')`, [U(43), MANAGER]);
const w4 = await notices(MANAGER);
ok(w4.length === 1 && !/sale/i.test(w4[0].message), `DEC-290: a manager's share no_account reminder never says sale (${JSON.stringify(w4)})`);
const all = [...w1, ...w2, ...w3, ...w4];
ok(all.every((n) => !/Earnings tab/.test(n.message) && !/right away/.test(n.message) && n.message.includes("You › Money")),
  `DEC-290: the reminders name You › Money, never an Earnings tab or "right away" (${all.map((n) => n.message).join(" | ")})`);
// DEC-290 review: the identity body promised "right away" too; the deferred run waits up to about an hour there as well.
const VERIFIER = U(12);
await db.query(`SELECT public.payout_payee_wait_seen('helpr_task', $1, $2, 3000, 'identity', 'id needed')`, [U(44), VERIFIER]);
const w5 = await notices(VERIFIER);
ok(w5.length === 1 && w5[0].title === "Verify your ID to get paid" && /within about an hour/.test(w5[0].message),
  `DEC-290: the identity reminder says "within about an hour" (${JSON.stringify(w5)})`);
const every = (await db.query(`SELECT message FROM public.notices`)).rows;
ok(every.length >= 5 && every.every((n) => !/right away/.test(n.message)),
  `DEC-290: no reminder body says "right away" (${every.map((n) => n.message).join(" | ")})`);
// DEC-290 review: an account cleared as unusable (stale-clear) leaves no_account; the payee hears why.
const CLEARED = U(13), FORGED = U(14);
await db.query(`INSERT INTO public.error_logs (user_id, message, tags) VALUES
  ($1, 'stripe-connect cleared unusable payout account acct_x', '{"source":"stripe-connect","kind":"stale-clear","origin":"server"}'),
  ($2, 'forged', '{"source":"stripe-connect","kind":"stale-clear","origin":"client"}')`, [CLEARED, FORGED]);
await db.query(`SELECT public.payout_payee_wait_seen('declutter', $1, $2, 4500, 'no_account', 'no account')`, [U(45), CLEARED]);
const w6 = await notices(CLEARED);
ok(w6.length === 1 && w6[0].title === "Set up payouts again to get paid"
  && w6[0].message === "Your old payout account stopped working. Set up payouts again in You › Money and we send your $45.00 within about an hour.",
  `DEC-290: a payee whose account was cleared is told it stopped working (${JSON.stringify(w6)})`);
await db.query(`SELECT public.payout_payee_wait_seen('declutter', $1, $2, 4500, 'no_account', 'no account')`, [U(46), FORGED]);
const w7 = await notices(FORGED);
ok(w7.length === 1 && w7[0].title === "Add your bank to get your $45.00", `DEC-290: a client-written stale-clear row changes nothing (${JSON.stringify(w7)})`);

if (failures > 0) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nALL OK");

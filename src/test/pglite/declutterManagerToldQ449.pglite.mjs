#!/usr/bin/env node
/**
 * PGlite proof for 20261209235900_declutter_manager_told_of_offers_questions (fix queue 12-03, Q4-49, DEC-533):
 * a seller's active manager is told about the offers, questions and paid orders they handle.
 *   - a new offer waiting on the seller tells a manager with Offers on (one notice, names the seller, item and amount);
 *   - an offer the seller's rules answered automatically in the same transaction tells nobody (deferred trigger);
 *   - a buyer's counter tells the manager again; the seller's own counter (waiting on the buyer) does not;
 *   - a manager with Offers off, an ended grant, a test (is_seed) offer, and a manager who is the buyer: nobody;
 *   - a new question tells a manager with Messages on; a blocked asker tells nobody;
 *   - an order turning 'paid' tells a manager with Pickups on; a test order tells nobody.
 *
 *   node src/test/pglite/declutterManagerToldQ449.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=old-only node src/test/pglite/declutterManagerToldQ449.pglite.mjs # RED: follow-up migration missing
 *   NEW_MIGRATION=skip node src/test/pglite/declutterManagerToldQ449.pglite.mjs # RED: without it
 *
 * Real, read from the migrations: declutter_manager_grants (table), member_display_name, declutter_manager_first_name,
 * declutter_price_text. Stubbed, and said so: declutter_notify (a bell-row insert), log_cron_defect (a row insert),
 * are_users_blocked (a table); declutter_items / declutter_offers / declutter_questions / declutter_orders carry only
 * the columns the triggers read. pglite is loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const OLD_FILE = "20261209235900_declutter_manager_told_of_offers_questions.sql";
const NEW_FILE = "20261211060000_q4_49_declutter_manager_told_only_when_new.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const OLD_ONLY = process.env.NEW_MIGRATION === "old-only"; // RED for the follow-up: only the 12-09 migration
if (SKIP) console.log("NEW_MIGRATION=skip: running without the migration (expect FAILs)");

/** The newest statement before NEW_FILE matching `re`, through the `;` after its dollar-quoted body (or its line). */
function before(re, dollar = true) {
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < OLD_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    if (!dollar) { found = sql.slice(m.index, sql.indexOf(";", m.index) + 1); continue; }
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  if (!found) throw new Error(`not found: ${re}`);
  return found;
}
const fnBefore = (name) => before(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"));
const grantsTable = () => {
  const sql = readFileSync(MIG + readdirSync(MIG).find((f) => f.endsWith("_declutter_manager_mode.sql")), "utf8");
  const at = sql.indexOf("CREATE TABLE IF NOT EXISTS public.declutter_manager_grants");
  const end = sql.indexOf("\n);", at);
  return sql.slice(at, end + 3);
};

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `71000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KACI = id(1), LEXI = id(2), BEN = id(3), NORA = id(4), OTHER_SELLER = id(5), OTHER_MGR = id(6);
const ITEM = id(11), ITEM_SEED = id(12), ITEM_OTHER = id(13);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ('${KACI}'), ('${LEXI}'), ('${BEN}'), ('${NORA}'), ('${OTHER_SELLER}'), ('${OTHER_MGR}');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
INSERT INTO public.profiles VALUES ('${KACI}', 'Kaci Lombas'), ('${LEXI}', 'Lexi Lombas'), ('${BEN}', 'Ben Buyer'),
  ('${NORA}', 'Nora Other'), ('${OTHER_SELLER}', 'Sam Seller'), ('${OTHER_MGR}', 'Mo Manager');
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid NOT NULL, title text, is_seed boolean NOT NULL DEFAULT false);
INSERT INTO public.declutter_items VALUES ('${ITEM}', '${KACI}', 'Lamp', false), ('${ITEM_SEED}', '${KACI}', 'Test lamp', true),
  ('${ITEM_OTHER}', '${OTHER_SELLER}', 'Chair', false);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL, buyer_id uuid NOT NULL,
  seller_id uuid NOT NULL, amount_cents integer NOT NULL, awaiting text NOT NULL, status text NOT NULL DEFAULT 'open',
  counter_count integer NOT NULL DEFAULT 0, is_seed boolean NOT NULL DEFAULT false,
  respond_by timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_questions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL, asker_id uuid NOT NULL,
  question text NOT NULL, removed_at timestamptz);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid NOT NULL, seller_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'awaiting_payment', is_seed boolean NOT NULL DEFAULT false, paid_with text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, swap_id uuid);
CREATE TABLE public.bell (user_id uuid, type text, title text, message text, link text, other uuid);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (p_user, p_type, p_title, p_message, p_link, p_other) $$;
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (a, b, c) $$;
CREATE TABLE public.t_blocks (a uuid, b uuid);
CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.t_blocks WHERE (a = x AND b = y) OR (a = y AND b = x)) $$;
`);
await db.exec(grantsTable());
await db.exec(fnBefore("member_display_name"));
await db.exec(fnBefore("declutter_manager_first_name"));
await db.exec(fnBefore("declutter_price_text"));
await db.exec(`
INSERT INTO public.declutter_manager_grants (seller_id, manager_id, status, share_type, share_pct, can_offers, can_messages, can_pickups)
VALUES ('${KACI}', '${LEXI}', 'active', 'percent', 10, true, true, true),
       ('${OTHER_SELLER}', '${OTHER_MGR}', 'active', 'percent', 10, false, false, true);
`);

if (!SKIP) {
  for (const file of OLD_ONLY ? [OLD_FILE] : [OLD_FILE, NEW_FILE]) {
    const sql = readFileSync(MIG + file, "utf8");
    for (let i = 0; i < 3; i++) await db.exec(sql);
  }
  console.log("migration applied 3x");
}

const bell = async (who) => (await db.query(`SELECT title, message, link, type FROM public.bell WHERE user_id = $1`, [who])).rows;
const reset = () => db.exec(`DELETE FROM public.bell`);

// 1. A new offer waiting on Kaci tells Lexi once.
await db.exec(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting)
  VALUES ('${ITEM}', '${BEN}', '${KACI}', 4000, 'seller')`);
let b = await bell(LEXI);
check("a new offer tells the manager (one notice)", b.length === 1, JSON.stringify(b));
check("the offer notice names the seller, item and amount, not the buyer",
  b[0]?.title === "New offer for Kaci" && /^\$40 offer on Kaci's "Lamp"\./.test(b[0]?.message ?? "") && !/Ben/.test(b[0]?.message ?? ""),
  b[0]?.message);
check("the offer notice opens Selling, as an offers notice", b[0]?.link === "/declutter?tab=selling" && b[0]?.type === "declutter_offers");
const offerId = (await db.query(`SELECT id FROM public.declutter_offers LIMIT 1`)).rows[0].id;
await reset();

// 2. Kaci's own counter: waiting on the buyer, nobody told. Ben counters back: told again.
await db.exec(`UPDATE public.declutter_offers SET amount_cents = 4500, awaiting = 'buyer', counter_count = 1 WHERE id = '${offerId}'`);
check("the seller's counter (waiting on the buyer) tells nobody", (await bell(LEXI)).length === 0);
await db.exec(`UPDATE public.declutter_offers SET amount_cents = 4200, awaiting = 'seller', counter_count = 2 WHERE id = '${offerId}'`);
b = await bell(LEXI);
check("a buyer's counter tells the manager", b.length === 1 && /^\$42 offer/.test(b[0]?.message ?? ""), JSON.stringify(b));
await reset();
// The listing re-check only moves respond_by/updated_at, in its own transaction: not new, tell nobody.
await db.exec(`BEGIN; UPDATE public.declutter_offers SET respond_by = respond_by + interval '3 seconds', updated_at = now() WHERE id = '${offerId}'; COMMIT;`);
check("a respond_by/updated_at-only update in its own transaction tells nobody", (await bell(LEXI)).length === 0, JSON.stringify(await bell(LEXI)));
// Reopened offer (status leaves and returns to open) waiting on the seller: told once.
await db.exec(`UPDATE public.declutter_offers SET status = 'declined' WHERE id = '${offerId}'`);
await db.exec(`UPDATE public.declutter_offers SET status = 'open' WHERE id = '${offerId}'`);
check("a reopened offer tells the manager once", (await bell(LEXI)).length === 1, JSON.stringify(await bell(LEXI)));
await reset();

// 3. Answered automatically in the same transaction: nobody told.
await db.exec(`BEGIN;
  INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting) VALUES ('${ITEM}', '${NORA}', '${KACI}', 3000, 'seller');
  UPDATE public.declutter_offers SET awaiting = 'buyer', amount_cents = 3500, counter_count = 1 WHERE buyer_id = '${NORA}';
COMMIT;`);
check("an offer answered automatically in its own transaction tells nobody", (await bell(LEXI)).length === 0);

// 4. Nobody: a test offer, a manager who is the buyer, Offers off, an ended grant.
await db.exec(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, is_seed)
  VALUES ('${ITEM_SEED}', '${NORA}', '${KACI}', 1000, 'seller', true)`);
check("a test offer tells nobody", (await bell(LEXI)).length === 0);
await db.exec(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting)
  VALUES ('${ITEM}', '${LEXI}', '${KACI}', 1000, 'seller')`);
check("the manager's own offer does not tell the manager", (await bell(LEXI)).length === 0);
await db.exec(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting)
  VALUES ('${ITEM_OTHER}', '${BEN}', '${OTHER_SELLER}', 1000, 'seller')`);
check("a manager with Offers off is not told", (await bell(OTHER_MGR)).length === 0);

// 5. Questions.
await db.exec(`INSERT INTO public.declutter_questions (item_id, asker_id, question) VALUES ('${ITEM}', '${BEN}', 'Is it still here?')`);
b = await bell(LEXI);
check("a new question tells a manager with Messages on",
  b.length === 1 && b[0].title === "New question for Kaci" && b[0].message === `Someone asked about Kaci's "Lamp": "Is it still here?"`,
  JSON.stringify(b));
await reset();
await db.exec(`INSERT INTO public.t_blocks VALUES ('${NORA}', '${KACI}');
  INSERT INTO public.declutter_questions (item_id, asker_id, question) VALUES ('${ITEM}', '${NORA}', 'Hello there')`);
check("a blocked asker's question tells nobody", (await bell(LEXI)).length === 0);

// 6. Paid orders.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id) VALUES ('${id(31)}', '${BEN}', '${KACI}'), ('${id(32)}', '${BEN}', '${KACI}');
  UPDATE public.declutter_orders SET is_seed = true WHERE id = '${id(32)}';
  UPDATE public.declutter_orders SET status = 'paid'`);
b = await bell(LEXI);
check("a paid order tells a manager with Pickups on, once (the test order tells nobody)",
  b.length === 1 && b[0].title === "New sale for Kaci" && b[0].type === "declutter_sales", JSON.stringify(b));
await reset();
// Inserted as 'paid' (the free-pick path): tells the manager; a test order and the manager's own booking tell nobody.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status) VALUES ('${id(33)}', '${BEN}', '${KACI}', 'paid')`);
b = await bell(LEXI);
check("an order inserted as 'paid' tells a manager with Pickups on", b.length === 1 && b[0].title === "New sale for Kaci", JSON.stringify(b));
await reset();
await reset();
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, paid_with) VALUES ('${id(36)}', '${BEN}', '${KACI}', 'paid', 'free')`);
b = await bell(LEXI);
check("a free item picked by the giver says free pickup, not sale or paid",
  b.length === 1 && b[0].title === "Free item pickup for Kaci" && !/sale|paid/i.test(b[0].title + b[0].message), JSON.stringify(b));
await reset();
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, paid_with) VALUES ('${id(37)}', '${BEN}', '${KACI}', 'awaiting_payment', 'free');
  INSERT INTO public.declutter_cart_items (order_id, swap_id) VALUES ('${id(37)}', '${id(38)}');
  UPDATE public.declutter_orders SET status = 'paid' WHERE id = '${id(37)}'`);
b = await bell(LEXI);
check("a $0 trade says trade pickup, not sale or paid",
  b.length === 1 && b[0].title === "Trade pickup for Kaci" && !/sale|paid/i.test(b[0].title + b[0].message), JSON.stringify(b));
await reset();
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, is_seed) VALUES ('${id(34)}', '${BEN}', '${KACI}', 'paid', true)`);
check("a test order inserted as 'paid' tells nobody", (await bell(LEXI)).length === 0);
await db.exec(`SELECT set_config('t.uid', '${LEXI}', false); INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status) VALUES ('${id(35)}', '${BEN}', '${KACI}', 'paid'); SELECT set_config('t.uid', '', false);`);
check("a booking the manager made themselves tells nobody", (await bell(LEXI)).length === 0);

// 7. An ended grant: nobody.
await db.exec(`UPDATE public.declutter_manager_grants SET status = 'ended' WHERE seller_id = '${KACI}';
  INSERT INTO public.declutter_questions (item_id, asker_id, question) VALUES ('${ITEM}', '${BEN}', 'One more?')`);
check("an ended grant tells nobody", (await bell(LEXI)).length === 0);

const defects = (await db.query(`SELECT count(*)::int AS n FROM public.defects`)).rows[0].n;
check("no trigger logged a defect", defects === 0, `${defects}`);

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

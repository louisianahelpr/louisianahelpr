#!/usr/bin/env node
/**
 * PGlite proof for *_ftu1761_free_pick_tells_the_manager.sql (FTU-1761 follow-up): a free pick that books a time is
 * INSERTed already 'paid' and only gets paid_at later, so the status-only trigger never told the seller's pickups
 * manager. Now the trigger also watches paid_at; one notice per paid order; free orders get their own words.
 *
 *   node src/test/pglite/freePickTellsManager.pglite.mjs                      # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/freePickTellsManager.pglite.mjs   # RED: the train's trigger only
 *
 * World: as declutterManagerToldQ449.pglite.mjs (real member_display_name, declutter_manager_first_name,
 * declutter_price_text, the grants table; declutter_notify / log_cron_defect stubbed to a row insert), then the
 * train's 20261209235900, then this migration.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE_FILE = "20261209235900_declutter_manager_told_of_offers_questions.sql";
const NEW_FILE = readdirSync(MIG).find((f) => f.endsWith("_ftu1761_free_pick_tells_the_manager.sql"));
if (!NEW_FILE) throw new Error("migration *_ftu1761_free_pick_tells_the_manager.sql not found");
const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: running without the migration (expect FAILs)");

/** The newest statement before NEW_FILE matching `re`, through the `;` after its dollar-quoted body (or its line). */
function before(re, dollar = true) {
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < BASE_FILE).sort()) {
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
const ITEM = id(11);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ('${KACI}'), ('${LEXI}'), ('${BEN}');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
INSERT INTO public.profiles VALUES ('${KACI}', 'Kaci Lombas'), ('${LEXI}', 'Lexi Lombas'), ('${BEN}', 'Ben Buyer');
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid NOT NULL, title text, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
  amount_cents integer, awaiting text, status text DEFAULT 'open', counter_count integer DEFAULT 0, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_questions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, asker_id uuid, question text, removed_at timestamptz);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid NOT NULL, seller_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'awaiting_payment', is_seed boolean NOT NULL DEFAULT false, paid_with text NOT NULL DEFAULT 'card',
  paid_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, swap_id uuid);
CREATE TABLE public.bell (user_id uuid, type text, title text, message text, link text, other uuid);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (p_user, p_type, p_title, p_message, p_link, p_other) $$;
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (a, b, c) $$;
CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
`);
await db.exec(grantsTable());
await db.exec(fnBefore("member_display_name"));
await db.exec(fnBefore("declutter_manager_first_name"));
await db.exec(fnBefore("declutter_price_text"));
await db.exec(`INSERT INTO public.declutter_manager_grants (seller_id, manager_id, status, share_type, share_pct, can_offers, can_messages, can_pickups)
  VALUES ('${KACI}', '${LEXI}', 'active', 'percent', 10, true, true, true);`);
// The train's trigger first (20261209235900, status only), then FTU-1761's, 3x.
await db.exec(readFileSync(MIG + BASE_FILE, "utf8"));
if (!SKIP) {
  const sql = readFileSync(MIG + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  console.log("migration applied 3x");
}
const bell = async () => (await db.query(`SELECT title, message, type FROM public.bell WHERE user_id = '${LEXI}'`)).rows;
const reset = () => db.exec(`DELETE FROM public.bell`);

// 1. The free pick, as declutter_pick_free_request makes it: INSERTed already 'paid', then only paid_at set. One notice, free words.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, paid_with, status) VALUES ('${id(31)}', '${BEN}', '${KACI}', 'free', 'paid');
  UPDATE public.declutter_orders SET paid_at = now() WHERE id = '${id(31)}' AND paid_at IS NULL`);
let b = await bell();
check("FTU-1761: a free pick booked with a time tells the pickups manager, exactly once", b.length === 1, JSON.stringify(b));
check("free words, not 'new paid order'", b[0]?.title === "Free item claimed for Kaci" && !/paid order/.test(b[0]?.message ?? "") && b[0]?.type === "declutter_sales", JSON.stringify(b));
// Touching paid_at again, or the same row, tells nobody more.
await db.exec(`UPDATE public.declutter_orders SET paid_at = now() WHERE id = '${id(31)}'`);
check("a later update of a paid order tells nobody again", (await bell()).length === 1);
await reset();
// 2. A normal checkout sets status and paid_at in one UPDATE: one notice, the sale words.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id) VALUES ('${id(32)}', '${BEN}', '${KACI}');
  UPDATE public.declutter_orders SET status = 'paid', paid_at = now() WHERE id = '${id(32)}'`);
b = await bell();
check("a card order that turns paid (status + paid_at together) tells once, with the sale words", b.length === 1 && b[0].title === "New sale for Kaci", JSON.stringify(b));
await reset();
// 3. declutter_checkout_free: status flips (paid_at too): once, free words.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, paid_with) VALUES ('${id(33)}', '${BEN}', '${KACI}', 'free');
  UPDATE public.declutter_orders SET status = 'paid', paid_at = now() WHERE id = '${id(33)}'`);
b = await bell();
check("a free order made through checkout_free tells once, with the free words", b.length === 1 && b[0].title === "Free item claimed for Kaci", JSON.stringify(b));
await reset();
// 3b. A trade (a free-paid order whose line carries a swap) says trade, never "free item" (trades #2). Lines are linked before it turns paid.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, paid_with) VALUES ('${id(35)}', '${BEN}', '${KACI}', 'free');
  INSERT INTO public.declutter_cart_items (order_id, swap_id) VALUES ('${id(35)}', '${id(90)}');
  UPDATE public.declutter_orders SET status = 'paid', paid_at = now() WHERE id = '${id(35)}'`);
b = await bell();
check("a trade pickup tells once with trade words, not 'free item'",
  b.length === 1 && b[0].title === "Trade pickup for Kaci" && !/free item/i.test(`${b[0].title} ${b[0].message}`), JSON.stringify(b));
await reset();
// 4. A test order tells nobody.
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, paid_with, status, is_seed) VALUES ('${id(34)}', '${BEN}', '${KACI}', 'free', 'paid', true);
  UPDATE public.declutter_orders SET paid_at = now() WHERE id = '${id(34)}'`);
check("a test (is_seed) order tells nobody", (await bell()).length === 0);
const defects = (await db.query(`SELECT count(*)::int AS n FROM public.defects`)).rows[0].n;
check("no trigger logged a defect", defects === 0, `${defects}`);
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for SHO-485 (Shops deep audit 12-03, lane sho-07 12-16):
 * 20261217025000_shops_captured_words_name_the_gift.sql. shop_order_captured's buyer notices say what the gift balance
 * paid and what the card paid: a $30 order with a $10 gift reads "$10.00 came from your gift balance and $20.00 was
 * charged to your card"; an order the gift paid in full never says a card was charged; an order with no gift reads
 * exactly as before. The digital receipt follows the same rule.
 *
 *   node src/test/pglite/shopsGiftCapturedWords.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsGiftCapturedWords.pglite.mjs  # RED: 20261206193851's words
 *
 * Real: shop_order_captured. Stubbed, and said so: shop_orders / shop_order_lines / shop_cottage_sales cut to the
 * columns read; declutter_notify records the notice; declutter_card_fee_estimate is 3% + 30c; the delivery helpers and
 * log_cron_defect are never reached (no helpr_delivers order here); shop_order_is_service is false (a pickup order:
 * SHO-244's next step, " Open Shops > Orders to see where to pick it up.", follows the paid words).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
const FILE = skip ? "20261206193851_shops_capture_falls_back_to_pickup.sql" : "20261217025000_shops_captured_words_name_the_gift.sql";
function fnFrom(file, head) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
const U = (n) => `5b485000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, captured_at timestamptz,
    capture_last_error text, card_fee_cents integer, setup_fee_state text, setup_fee_cents integer NOT NULL DEFAULT 0,
    payment_plan text, total_cents integer, balance_cents integer, gift_cents integer NOT NULL DEFAULT 0, is_seed boolean DEFAULT false,
    is_digital boolean NOT NULL DEFAULT false, ready_date date, fulfillment text, delivery_cents integer DEFAULT 0,
    stripe_payment_intent_id text, helpr_unfilled_at timestamptz);
  CREATE TABLE public.shop_order_lines (order_id uuid, kind text, line_cents integer);
  CREATE TABLE public.shop_cottage_sales (owner_id uuid, source_ref uuid UNIQUE, amount_cents integer, is_seed boolean);
  CREATE TABLE public.notes (user_id uuid, title text, message text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_user, p_title, p_message) $f$;
  CREATE FUNCTION public.declutter_card_fee_estimate(p integer) RETURNS integer LANGUAGE sql AS $f$ SELECT round(p * 0.03 + 30)::integer $f$;
  CREATE FUNCTION public.shop_order_is_service(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
`);
const fn = fnFrom(FILE, "CREATE OR REPLACE FUNCTION public.shop_order_captured(");
for (let i = 0; i < (skip ? 1 : 3); i++) await db.exec(fn);

let n = 10;
const order = async ({ total, gift = 0, fee = 0, digital = false }) => {
  const id = U(++n);
  await db.exec(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, status, setup_fee_state, setup_fee_cents, payment_plan,
      total_cents, gift_cents, is_digital, ready_date, fulfillment)
    VALUES ('${id}', '${BUYER}', '${SELLER}', 'accepted', ${fee > 0 ? "'claimed'" : "NULL"}, ${fee}, 'full', ${total}, ${gift}, ${digital},
      '2026-12-12', 'pickup')`);
  await db.query(`SELECT public.shop_order_captured('${id}', NULL)`);
  const r = (await db.query(`SELECT message FROM public.notes WHERE user_id = '${BUYER}' ORDER BY ctid DESC LIMIT 1`)).rows[0];
  return r?.message;
};

const plain = await order({ total: 3000 });
check(plain === "The shop accepted your order for December 12 and your card was charged $30.00. Open Shops > Orders to see where to pick it up.", "no gift: the words are as before", plain);
const plainFee = await order({ total: 3000, fee: 200 });
check(plainFee === "The shop accepted your order for December 12 and your card was charged $32.00, including the one-time $2.00 account setup fee (charged once per account). Open Shops > Orders to see where to pick it up.",
  "no gift, with the setup fee: as before", plainFee);
const part = await order({ total: 3000, gift: 1000 });
check(part === "The shop accepted your order for December 12. $10.00 came from your gift balance and $20.00 was charged to your card. Open Shops > Orders to see where to pick it up.",
  "SHO-485: a $30 order with a $10 gift says $10 from the gift balance and $20 on the card", part);
const all = await order({ total: 3000, gift: 3000 });
check(all === "The shop accepted your order for December 12. Your gift balance paid all $30.00. Open Shops > Orders to see where to pick it up.",
  "SHO-485: an order the gift paid in full never says a card was charged", all);
const dig = await order({ total: 1200, gift: 500, digital: true });
check(dig === "$5.00 came from your gift balance and $7.00 was charged to your card. Open Shops > Orders and tap Download. It stays there for as long as you have an account.",
  "SHO-485: the download receipt names the gift part and the card part", dig);
const digPlain = await order({ total: 1200, digital: true });
check(digPlain === "You paid $12.00. Open Shops > Orders and tap Download. It stays there for as long as you have an account.",
  "no gift: the download receipt is as before", digPlain);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

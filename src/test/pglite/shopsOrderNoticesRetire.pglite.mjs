#!/usr/bin/env node
/**
 * PGlite proof for SHO-492 (Shops deep audit 12-03, lane sho-07 12-16): 20261217023052_shops_order_notices_retire.sql.
 * A shop's "Answer the new order" / "Order drops soon" reminder carries the order as its declutter_ref, and once the
 * order leaves 'held' (accepted, declined, lapsed) trg_shop_orders_retire_notices marks it read. Another held order's
 * reminder stays unread; an order that stays held keeps its reminder unread.
 *
 *   node src/test/pglite/shopsOrderNoticesRetire.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsOrderNoticesRetire.pglite.mjs  # RED: 20261209171447's sweep, no trigger
 *
 * Real: sweep_needs_you_reminders (newest), needs_you_reminder_quiet, declutter_notify_strict, declutter_notice_ref,
 * declutter_notice_about, declutter_notice_order_link, declutter_retire_ref_notices, the new trigger. Stubbed, and said
 * so: tables cut to the columns read; declutter_notice_link / _type / price_words / names_item pass their input through;
 * is_test_subject false. The 'New order' line in shop_mark_order_held is guarded in src/test/auditMl1216Sho07.test.ts.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261217023052_shops_order_notices_retire.sql";
const OLD = "20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql";
const BASE = "20261102002011_needs_you_deadline_reminders.sql";
const RETIRE = "20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running 20261209171447's sweep, no shop_orders trigger (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, head) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const U = (n) => `5b490000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), BUYER2 = U(3), SHOP = U(10), HELD = U(100), OTHER = U(101), STAYS = U(102);
const base = readFileSync(DIR + BASE, "utf8");
const tblAt = base.indexOf("CREATE TABLE IF NOT EXISTS public.needs_you_reminder_sends");
const sendsTable = base.slice(tblAt, base.indexOf(");", tblAt) + 2);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);
  INSERT INTO auth.users SELECT ('5b490000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid FROM generate_series(1, 20) g;
  ${sendsTable}
  ALTER TABLE public.needs_you_reminder_sends DROP CONSTRAINT IF EXISTS needs_you_reminder_sends_step_check;
  CREATE TABLE public.profiles (user_id uuid, is_seed boolean DEFAULT false);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
    declutter_ref uuid, message text, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, seller_id uuid, status text,
    awaiting text, respond_by timestamptz, is_seed boolean DEFAULT false);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
    is_seed boolean DEFAULT false);
  CREATE TABLE public.declutter_cart_items (order_id uuid, item_id uuid, created_at timestamptz DEFAULT now(), id uuid DEFAULT gen_random_uuid());
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, answer_by timestamptz,
    offer_answer_by timestamptz, is_seed boolean DEFAULT false, return_way text, return_by timestamptz, return_day date,
    return_at timestamptz, return_address text, return_dropped_off_at timestamptz, returned_at timestamptz);
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, no_show_reported_at timestamptz, no_show_answer_by timestamptz);
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, name text);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text,
    accept_by timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.defects (what text);
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS
    $f$ INSERT INTO public.defects VALUES (c) $f$;
  CREATE FUNCTION public.declutter_notice_link(p_link text) RETURNS text LANGUAGE sql AS $f$ SELECT p_link $f$;
  CREATE FUNCTION public.declutter_notice_type(p_type text, p_title text, p_link text) RETURNS text LANGUAGE sql AS $f$ SELECT p_type $f$;
  CREATE FUNCTION public.declutter_price_words(p_text text) RETURNS text LANGUAGE sql AS $f$ SELECT p_text $f$;
  CREATE FUNCTION public.declutter_notice_names_item(p_user uuid, p_other uuid, p_link text, p_message text) RETURNS text
    LANGUAGE sql AS $f$ SELECT p_message $f$;
  CREATE FUNCTION public.is_test_subject(p_user_id uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
`);
for (const name of ["needs_you_reminder_quiet", "declutter_notice_ref", "declutter_notice_about", "declutter_notice_order_link",
  "declutter_notify_strict", "declutter_return_backstop_at"]) {
  await db.exec(newestFunction(name).stmt);
}
await db.exec(fnFrom(RETIRE, "CREATE OR REPLACE FUNCTION public.declutter_retire_ref_notices("));
if (skip) {
  await db.exec(fnFrom(OLD, "CREATE OR REPLACE FUNCTION public.sweep_needs_you_reminders("));
} else {
  // shop_mark_order_held's world (Stripe, shops, items) is not built here, so bodies are not checked at CREATE; the
  // sweep and the trigger run for real below.
  await db.exec("SET check_function_bodies = off");
  for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));
  await db.exec("RESET check_function_bodies");
}

// 3:00 PM Louisiana time on a Tuesday: outside quiet hours. Three held orders, each dropping in 6 hours.
const NOW = "2026-12-08 15:00:00-06";
const at = (h) => `('${NOW}'::timestamptz + interval '${h} hours')`;
await db.exec(`
  INSERT INTO public.shops VALUES ('${SHOP}', 'Mimi''s Kitchen');
  INSERT INTO public.shop_orders (id, shop_id, buyer_id, seller_id, status, accept_by) VALUES
    ('${HELD}', '${SHOP}', '${BUYER}', '${SELLER}', 'held', ${at(6)}),
    ('${OTHER}', '${SHOP}', '${BUYER2}', '${SELLER}', 'held', ${at(6)}),
    ('${STAYS}', '${SHOP}', '${BUYER}', '${SELLER}', 'held', ${at(6)});
`);
await db.query(`SELECT public.sweep_needs_you_reminders('${NOW}'::timestamptz) AS n`);
const rows = (await db.query(`SELECT title, declutter_ref, read FROM public.notifications WHERE user_id = '${SELLER}' ORDER BY title`)).rows;
const reminders = rows.filter((n) => n.title === "Answer the new order");
check(reminders.length === 3, "setup: the shop gets one 'Answer the new order' per held order", rows.map((n) => n.title));
check([HELD, OTHER, STAYS].every((id) => reminders.some((n) => n.declutter_ref === id)),
  "SHO-492 each shop order reminder carries its order as its ref", reminders.map((n) => n.declutter_ref));

const readOf = async (ref) => (await db.query(`SELECT read FROM public.notifications WHERE declutter_ref = $1 AND title = 'Answer the new order'`, [ref])).rows[0]?.read;
await db.exec(`UPDATE public.shop_orders SET status = 'accepted' WHERE id = '${HELD}'`);
check((await readOf(HELD)) === true, "SHO-492 the reminder turns read once the shop accepts the order");
await db.exec(`UPDATE public.shop_orders SET status = 'declined' WHERE id = '${OTHER}'`);
check((await readOf(OTHER)) === true, "SHO-492 the reminder turns read once the shop declines the order");
check((await readOf(STAYS)) === false, "control: an order still waiting keeps its reminder unread");
await db.exec(`UPDATE public.shop_orders SET accept_by = ${at(5)} WHERE id = '${STAYS}'`);
check((await readOf(STAYS)) === false, "control: a held order's other changes never retire its reminder");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-07, SHO-357 and SHO-356:
 * 20261206212945_shops_preorder_options_and_ended_preorders.sql, applied 3x.
 *   SHO-357  option lists on a preorder item are refused (shops_set_item_variants and any direct write, either order);
 *            taking options off a preorder item, and options on an ordinary item, still work.
 *   SHO-356  an item whose preorder has ended (ready-by day over, or goal missed) with no open preorder order can be
 *            on an ordinary order again; a running preorder, or one with an open preorder order, still can't. The sweep
 *            clears an ended preorder once and tells the shop once. A new campaign counts only its own orders.
 *
 *   node src/test/pglite/fixQueueQ207Preorders.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ207Preorders.pglite.mjs  # RED: the bodies on prod before it
 *
 * World: the bodies VERBATIM from their newest migrations (shops_set_item_variants 20261206180247, the guard and
 * shop_preorder_units 20261108184654, shop_preorder_sweep 20261109224952). Stubbed, and said so: tables cut to the
 * columns read; require_feature, is_caller_banned, shops_assert_owner_eligible, shops_lock_own_item (the row),
 * contact_leak_reason (null), shop_item_option_words (the option names), shops_stock_after_edit (the new count),
 * shop_item_text_flag (null), shop_lock_open_charged_order and shop_write_refund (never reached here),
 * declutter_notify and log_cron_defect record. pglite is loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261206212945_shops_preorder_options_and_ended_preorders.sql";
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${typeof got === "string" ? got : JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
/** The LAST definition of `name` in `file`, any dollar-quote tag. */
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s) + tag.length + 3;
  return t.slice(s, t.indexOf(tag, open) + tag.length) + ";";
}
const U = (n) => `5a0b5a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BUYER = U(2);
const ITEM = { plain: U(11), pre: U(12), ended: U(13), endedOpen: U(14), missed: U(15), today: U(16), again: U(17) };

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT '${OWNER}'::uuid $f$;
  CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, owner_id uuid, title text DEFAULT 'Pralines',
    kind text DEFAULT 'made', status text DEFAULT 'live', description text, stock_count integer, price_cents integer DEFAULT 1000,
    option_names text[] NOT NULL DEFAULT '{}', admin_approved_at timestamptz, submitted_at timestamptz, live_at timestamptz,
    updated_at timestamptz DEFAULT now(), preorder_ready_by date, preorder_set_on date, preorder_goal smallint,
    preorder_goal_by date, preorder_cap smallint, preorder_moved_at timestamptz, preorder_goal_met_at timestamptz,
    preorder_goal_missed_at timestamptz, preorder_late_warned_at timestamptz);
  CREATE TABLE public.shop_item_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, option_values text[],
    price_cents integer, stock_count integer, active boolean DEFAULT true, position integer, updated_at timestamptz,
    UNIQUE (item_id, option_values));
  CREATE TABLE public.shop_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text,
    text_flag_reason text, updated_at timestamptz);
  CREATE TABLE public.admin_audit_log (action text, details jsonb, created_at timestamptz DEFAULT now());
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid,
    status text NOT NULL, preorder_item_id uuid, captured_at timestamptz, ready_date date, close_reason text, closed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid,
    variant_id uuid, quantity smallint NOT NULL DEFAULT 1);
  CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, ready_at timestamptz, problem_at timestamptz);
  CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, refund_cents integer, card_fee_cents integer);
  CREATE TABLE public.notes (who uuid, title text, body text);
  CREATE TABLE public.defects (fn text, ref text, err text);
  -- Stubs.
  CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $f$ SELECT (now() AT TIME ZONE 'America/Chicago')::date $f$;
  CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS $f$ SELECT '${OWNER}'::uuid $f$;
  CREATE FUNCTION public.shops_lock_own_item(p uuid, u uuid) RETURNS public.shop_items LANGUAGE sql AS $f$ SELECT * FROM public.shop_items WHERE id = p $f$;
  CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS $f$ SELECT NULL::text $f$;
  CREATE FUNCTION public.shop_item_option_words(p uuid) RETURNS text LANGUAGE sql AS $f$ SELECT array_to_string(option_names, ' ') FROM public.shop_items WHERE id = p $f$;
  CREATE FUNCTION public.shops_stock_after_edit(a integer, b integer, c integer) RETURNS integer LANGUAGE sql AS $f$ SELECT b $f$;
  CREATE FUNCTION public.shop_item_text_flag(text, text, text) RETURNS text LANGUAGE sql AS $f$ SELECT NULL::text $f$;
  CREATE FUNCTION public.shop_lock_open_charged_order(uuid, boolean) RETURNS public.shop_orders LANGUAGE sql AS $f$ SELECT * FROM public.shop_orders WHERE id = $1 $f$;
  CREATE FUNCTION public.shop_write_refund(uuid, text, text) RETURNS public.shop_refunds LANGUAGE sql AS $f$ INSERT INTO public.shop_refunds (order_id) VALUES ($1) RETURNING * $f$;
  CREATE FUNCTION public.declutter_notify(p_to uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_to, p_title, p_body) $f$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb DEFAULT '{}'::jsonb) RETURNS void LANGUAGE sql AS
    $f$ INSERT INTO public.defects VALUES (a, b, c) $f$;
`);
// The bodies on prod before the fix.
await db.exec(fnFrom("20261206180247_shops_items_q2_01.sql", "shops_set_item_variants"));
await db.exec(fnFrom("20261108184654_shops_preorders.sql", "shop_order_lines_preorder_guard"));
await db.exec(`CREATE TRIGGER trg_shop_order_lines_preorder_guard BEFORE INSERT OR UPDATE OF item_id, order_id
  ON public.shop_order_lines FOR EACH ROW EXECUTE FUNCTION public.shop_order_lines_preorder_guard()`);
await db.exec(fnFrom("20261108184654_shops_preorders.sql", "shop_preorder_units"));
await db.exec(fnFrom("20261109224952_notices_card_fee_and_our_team.sql", "shop_preorder_sweep"));
if (!skip) {
  const fix = readFileSync(DIR + FIX, "utf8");
  for (let n = 0; n < 3; n++) await db.exec(fix);
}

const one = async (sql) => (await db.query(sql)).rows[0];
const refused = async (sql) => {
  try { await db.exec(sql); return null; } catch (e) { return `${e.message}${e.hint ? ` | ${e.hint}` : ""}`; }
};
const today = (await one("SELECT public.shop_local_today()::text AS d")).d;
const day = (n) => `(DATE '${today}' + ${n})`;
const items = [
  [ITEM.plain, "NULL", "NULL", "NULL"],
  [ITEM.pre, day(20), day(0), "NULL"],
  [ITEM.ended, day(-1), day(-30), "NULL"],
  [ITEM.endedOpen, day(-1), day(-30), "NULL"],
  [ITEM.missed, day(20), day(-30), "now()"],
  [ITEM.today, day(0), day(-30), "NULL"],
  [ITEM.again, day(30), day(0), "NULL"],
];
for (const [id, ready, set, missed] of items) {
  await db.exec(`INSERT INTO public.shop_items (id, shop_id, owner_id, preorder_ready_by, preorder_set_on, preorder_goal_missed_at)
    VALUES ('${id}', '${U(5)}', '${OWNER}', ${ready}, ${set}, ${missed})`);
}
// Open preorder order on endedOpen (accepted, not yet charged so the refund clock never touches it).
const openOrder = (await one(`INSERT INTO public.shop_orders (buyer_id, seller_id, status, preorder_item_id, ready_date)
  VALUES ('${BUYER}', '${OWNER}', 'accepted', '${ITEM.endedOpen}', ${day(-1)}) RETURNING id`)).id;
// An old campaign of `again`: 5 handed over 60 days ago. Its new campaign was set today.
const oldOrder = (await one(`INSERT INTO public.shop_orders (buyer_id, seller_id, status, preorder_item_id, captured_at, ready_date, created_at)
  VALUES ('${BUYER}', '${OWNER}', 'handed_over', '${ITEM.again}', now(), ${day(-30)}, now() - interval '60 days') RETURNING id`)).id;

const addLine = (orderId, itemId) => refused(`INSERT INTO public.shop_order_lines (order_id, item_id, quantity) VALUES ('${orderId}', '${itemId}', 5)`);
const ordinary = async () => (await one(`INSERT INTO public.shop_orders (buyer_id, seller_id, status) VALUES ('${BUYER}', '${OWNER}', 'awaiting_hold') RETURNING id`)).id;
const preorder = async (item) => (await one(`INSERT INTO public.shop_orders (buyer_id, seller_id, status, preorder_item_id, created_at) VALUES ('${BUYER}', '${OWNER}', 'cancelled', '${item}', now()) RETURNING id`)).id;

// ---------------------------------------------------------------- SHO-357
const setVariants = (item, names) => refused(`SELECT public.shops_set_item_variants('${item}', ARRAY[${names.map((n) => `'${n}'`).join(",")}]::text[],
  '[${names.length ? '{"values":["Small"],"price_cents":1000,"stock_count":null,"active":true}' : ""}]'::jsonb)`);
const r1 = await setVariants(ITEM.pre, ["Size"]);
check(!!r1 && /options_on_preorder/.test(r1) && /Turn off the preorder to add options/.test(r1), "SHO-357 options on a preorder item are refused, saying to turn it off", r1);
check((await one(`SELECT cardinality(option_names) AS n FROM public.shop_items WHERE id = '${ITEM.pre}'`)).n === 0, "SHO-357 nothing was written on the preorder item");
const r2 = await refused(`UPDATE public.shop_items SET option_names = ARRAY['Size'] WHERE id = '${ITEM.pre}'`);
check(!!r2 && /options_on_preorder/.test(r2), "SHO-357 a direct write of option lists on a preorder item is refused", r2);
await db.exec(`UPDATE public.shop_items SET option_names = ARRAY['Size'] WHERE id = '${ITEM.plain}'`);
const r3 = await refused(`UPDATE public.shop_items SET preorder_ready_by = ${day(10)}, preorder_set_on = ${day(0)} WHERE id = '${ITEM.plain}'`);
check(!!r3 && /options_on_preorder/.test(r3), "SHO-357 turning an item with options into a preorder is refused too", r3);
await db.exec(`UPDATE public.shop_items SET option_names = '{}' WHERE id = '${ITEM.plain}'`);
check((await setVariants(ITEM.pre, [])) === null, "SHO-357 taking options off a preorder item still works");
check((await setVariants(ITEM.plain, ["Size"])) === null, "SHO-357 options on an ordinary item still work");
await db.exec(`UPDATE public.shop_items SET option_names = '{}' WHERE id = '${ITEM.plain}'`);

// ---------------------------------------------------------------- SHO-356 guard
check((await addLine(await ordinary(), ITEM.pre)) !== null, "SHO-356 a running preorder still can't be on an ordinary order");
check((await addLine(await preorder(ITEM.pre), ITEM.pre)) === null, "SHO-356 a running preorder is ordered as a preorder");
check((await addLine(await ordinary(), ITEM.today)) !== null, "SHO-356 on its ready-by day a preorder still can't be on an ordinary order");
const ended = await addLine(await ordinary(), ITEM.ended);
check(ended === null, "SHO-356 an item whose preorder ended can be ordered normally", ended);
const missed = await addLine(await ordinary(), ITEM.missed);
check(missed === null, "SHO-356 an item whose preorder goal was missed can be ordered normally", missed);
check((await addLine(await ordinary(), ITEM.endedOpen)) !== null, "SHO-356 while a preorder order of it is open, an ended preorder is not ordered normally");
// Close the rows the guard cases made: an abandoned awaiting_hold order is what keeps a campaign open.
await db.exec(`DELETE FROM public.shop_order_lines; DELETE FROM public.shop_orders WHERE status IN ('awaiting_hold', 'cancelled')`);
await db.exec(`INSERT INTO public.shop_order_lines (order_id, item_id, quantity) VALUES ('${oldOrder}', '${ITEM.again}', 5)`).catch((e) => check(false, "setup: the old campaign's line", e.message));

// ---------------------------------------------------------------- SHO-356 sweep
const sweep = async () => (await one("SELECT public.shop_preorder_sweep() AS r")).r;
const ready = async (id) => (await one(`SELECT preorder_ready_by IS NOT NULL AS on FROM public.shop_items WHERE id = '${id}'`)).on;
const s1 = await sweep();
check(s1.ended === 2, "SHO-356 the sweep clears the two ended preorders with no open order", s1);
check(!(await ready(ITEM.ended)) && !(await ready(ITEM.missed)), "SHO-356 both are ordinary items again");
check((await ready(ITEM.today)) && (await ready(ITEM.pre)) && (await ready(ITEM.endedOpen)), "SHO-356 a running preorder, one ending today and one with an open order are left alone");
const told = (await db.query("SELECT who, title, body FROM public.notes WHERE title = 'Preorder ended'")).rows;
check(told.length === 2 && told.every((n) => n.who === OWNER && /It's a normal item again\. Start a new preorder any time\./.test(n.body)), "SHO-356 the shop is told, once per item", told);
await db.exec(`UPDATE public.shop_orders SET status = 'handed_over' WHERE id = '${openOrder}'`);
const s2 = await sweep();
check(s2.ended === 1 && !(await ready(ITEM.endedOpen)), "SHO-356 once its last preorder is handed over, the next sweep clears it", s2);
const s3 = await sweep();
check(s3.ended === 0 && (await db.query("SELECT 1 FROM public.notes WHERE title = 'Preorder ended'")).rows.length === 3, "SHO-356 a later sweep clears nothing more and tells nobody again", s3);
check((await db.query("SELECT * FROM public.defects")).rows.length === 0, "SHO-356 no cron defect was recorded", (await db.query("SELECT * FROM public.defects")).rows);

// ---------------------------------------------------------------- SHO-356 new campaign's count
const units = async (id, paid) => (await one(`SELECT public.shop_preorder_units('${id}', ${paid}) AS n`)).n;
check((await units(ITEM.again, true)) === 0 && (await units(ITEM.again, false)) === 0, "SHO-356 a new preorder of the same item starts at 0 ordered", await units(ITEM.again, false));
await db.exec(`UPDATE public.shop_orders SET created_at = now() WHERE id = '${oldOrder}'`);
check((await units(ITEM.again, true)) === 5, "SHO-356 orders of this campaign still count", await units(ITEM.again, true));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

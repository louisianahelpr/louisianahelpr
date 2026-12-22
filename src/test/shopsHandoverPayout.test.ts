/**
 * Shops M2 (20261018211820_shops_handover_payout; docs/specs/local-shops-prep.md
 * L23, L40; owner pop-up 2026-10-18: the shop picks "left out" (required photo)
 * or "in person", NO codes). The fast half of the proof, read from the NEWEST
 * definitions the migrations leave (effectiveDefs), so a later restatement that
 * drops a gate fails here:
 *
 *   1. The handover RPCs never need the 'shops' switch (L91: an accepted order
 *      finishes) and each names is_caller_banned() in its own body.
 *   2. The transition, the sweep and the payout queue are closed to members.
 *   3. The payout is the item price minus the shared card-fee debt, never the
 *      buyer's fee or the tax, and the debt is taken under the order's own ref.
 *   4. The automatic finish of a left-out order needs the shop's ready photo,
 *      and a reported problem stops the clock and the payout.
 *   5. No code anywhere in the handover (owner: "NO codes anywhere").
 *   7. Free cancel under 'until_handover' follows the order's frozen copy of the
 *      SHOP's ready-tap choice (owner 2026-10-19: "LET THE SHOPS DECIDE THIS.").
 *   8. That choice: set by the shop's owner for their own shop only, default
 *      'from_day_before', frozen on each order, read by the buyer before paying.
 *   6. THE BUYER MUST CONFIRM (owner pop-up via the lead, 2026-10-18 ~21:00Z):
 *      only the buyer's "I got it", the clock or an admin finishes an order;
 *      the shop's own "Picked up" never does (no such RPC, no 'shop' method).
 *
 * Behaviour (red/green, 3x replay): src/test/pglite/shopsHandoverPayout.pglite.mjs
 * (78 PASS; NEW_MIGRATION=skip and planted defects red; bbeb5d877's migration, which still had the shop's
 * "Picked up", fails 4, and a planted shop RPC finishing via 'auto' fails 4, measured 2026-10-18 ~21:40Z).
 */
// @mutate supabase/migrations/20261222200302_sho263_300_364_problem_windows.sql |          OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NOT NULL\n |          OR (o.handover_mode = 'porch'\n
// @mutate supabase/migrations/20261018211820_shops_handover_payout.sql | REVOKE ALL ON FUNCTION public.shop_payouts_due(integer) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.shop_payouts_due(integer) FROM PUBLIC, anon;
// @mutate supabase/migrations/20261106212437_shops_custom_deposit_split.sql |   v_due := public.shop_order_shop_cents(o); |   v_due := o.items_cents;
// @mutate supabase/migrations/20261106212437_shops_custom_deposit_split.sql |   VALUES (o.id, v_due, v_debt, |   VALUES (o.id, o.total_cents, v_debt,
// @mutate supabase/migrations/20261106212437_shops_custom_deposit_split.sql | o.id::text,\n                                              v_due); | o.id::text,\n                                              o.items_cents);
// @mutate supabase/migrations/20261106212437_shops_custom_deposit_split.sql |   RETURN v_due - v_debt; |   RETURN o.items_cents - v_debt;
// @mutate supabase/migrations/20261222200304_sho301_part_refunds.sql | d.reason = 'no_trip') THEN o.delivery_cents ELSE 0 END | d.reason = 'no_trip') THEN 0 ELSE 0 END
// @mutate supabase/migrations/20261222200304_sho301_part_refunds.sql |                      AND NOT EXISTS (SELECT 1 FROM public.shop_delivery_refunds d WHERE d.order_id = o.id AND d.reason = 'no_trip') THEN |  THEN
// @mutate supabase/migrations/20261222200304_sho301_part_refunds.sql |   IF p_how <> 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN |   IF false THEN
// @mutate supabase/migrations/20261222200304_sho301_part_refunds.sql |   IF p_how IS NULL OR p_how NOT IN ('buyer', 'auto', 'admin') THEN |   IF p_how IS NULL OR p_how NOT IN ('buyer', 'shop', 'auto', 'admin') THEN
// @mutate supabase/migrations/20261018211820_shops_handover_payout.sql | confirmed_how IN ('buyer', 'auto', 'admin')), | confirmed_how IN ('buyer', 'shop', 'auto', 'admin')),
// @mutate supabase/migrations/20261018211820_shops_handover_payout.sql | DROP FUNCTION IF EXISTS public.shops_mark_picked_up(uuid); | SELECT 1;
// @mutate supabase/migrations/20261018211820_shops_handover_payout.sql | REVOKE ALL ON FUNCTION public.shops_confirm_pickup(uuid) FROM PUBLIC, anon; | CREATE OR REPLACE FUNCTION public.shops_mark_picked_up(p uuid) RETURNS jsonb LANGUAGE sql AS $m$ SELECT public.shop_complete_handover(p, 'auto') $m$; REVOKE ALL ON FUNCTION public.shops_confirm_pickup(uuid) FROM PUBLIC, anon;
// @mutate supabase/migrations/20261203155644_shops_helpr_delivery_pays_the_helpr.sql |   IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN\n    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';\n  END IF;\n  IF o.status = 'handed_over' THEN\n    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);\n  END IF; |   IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN\n    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';\n  END IF;\n  IF o.status = 'handed_over' THEN\n    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);\n  END IF;
// @mutate supabase/migrations/20261203155644_shops_helpr_delivery_pays_the_helpr.sql | CREATE OR REPLACE FUNCTION public.shops_confirm_pickup(p_order_id uuid)\nRETURNS jsonb\nLANGUAGE plpgsql\nSECURITY DEFINER\nSET search_path TO 'public', 'pg_temp'\nAS $fn$\nDECLARE\n  v_uid uuid := (SELECT auth.uid());\n  o public.shop_orders;\n  v_task uuid;\nBEGIN\n  IF v_uid IS NULL THEN\n    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';\n  END IF;\n  IF public.is_caller_banned() THEN\n    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';\n  END IF; | CREATE OR REPLACE FUNCTION public.shops_confirm_pickup(p_order_id uuid)\nRETURNS jsonb\nLANGUAGE plpgsql\nSECURITY DEFINER\nSET search_path TO 'public', 'pg_temp'\nAS $fn$\nDECLARE\n  v_uid uuid := (SELECT auth.uid());\n  o public.shop_orders;\n  v_task uuid;\nBEGIN\n  IF v_uid IS NULL THEN\n    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';\n  END IF;
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql | greatest(COALESCE(h.ready_at, 'infinity'::timestamptz), | greatest(COALESCE(o.handed_over_at, 'infinity'::timestamptz),
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql | ((o.ready_date - 1)::timestamp AT TIME ZONE 'America/Chicago'))) | '-infinity'::timestamptz))
// @mutate src/lib/shops/orders.ts | label: "Cancel for a refund until your order is ready", | label: "Cancel for a refund any time before you pick it up",
// @mutate src/lib/shops/orders.ts | , but never before the day before your ready date. | .
// @mutate src/lib/shops/orders.ts | the refund ends then. A small card processing cost isn't refunded.", | the refund never ends early. A small card processing cost isn't refunded.",
// @mutate src/lib/shops/orders.ts |     detail: READY_TAP_CANCEL_TEXT[tap].buyer, |     detail: READY_TAP_CANCEL_TEXT.from_day_before.buyer,
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql |                                                   COALESCE(h.ready_at, 'infinity'::timestamptz)) |                                                   greatest(COALESCE(h.ready_at, 'infinity'::timestamptz), ((o.ready_date - 1)::timestamp AT TIME ZONE 'America/Chicago')))
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql |                     WHEN 'never_shortens' THEN (o.ready_date::timestamp AT TIME ZONE 'America/Chicago') |                     WHEN 'never_shortens' THEN least((o.ready_date::timestamp AT TIME ZONE 'America/Chicago'), COALESCE(h.ready_at, 'infinity'::timestamptz))
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql |                  WHEN 'until_handover' THEN CASE o.ready_tap_cancel |                  WHEN 'until_handover' THEN CASE (SELECT s.ready_tap_cancel FROM public.shops s WHERE s.id = o.shop_id)
// @mutate supabase/migrations/20261216191800_shops_settings_open_at_strike_limit.sql |   UPDATE public.shops SET ready_tap_cancel = p_choice, updated_at = now() WHERE owner_id = v_uid; |   UPDATE public.shops SET ready_tap_cancel = p_choice, updated_at = now();
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql | CREATE TRIGGER trg_shop_orders_ready_tap_cancel BEFORE INSERT OR UPDATE OF ready_tap_cancel ON public.shop_orders | CREATE TRIGGER trg_shop_orders_ready_tap_cancel BEFORE INSERT ON public.shop_orders
// @mutate supabase/migrations/20261206212944_shops_full_days_skip_preorders_downloads.sql | 'ready_tap_cancel', s.ready_tap_cancel, |
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql | REVOKE ALL ON FUNCTION public.shops_set_ready_tap_cancel(text) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.shops_set_ready_tap_cancel(text) FROM anon;
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql |            WHEN o.status IS DISTINCT FROM 'accepted' OR o.handed_over_at IS NOT NULL THEN '-infinity'::timestamptz |            WHEN o.status IS DISTINCT FROM 'accepted' THEN '-infinity'::timestamptz
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql | REVOKE ALL ON FUNCTION public.shop_order_free_cancel_until(uuid) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.shop_order_free_cancel_until(uuid) FROM PUBLIC, anon;
// @mutate supabase/migrations/20261019015018_shop_ready_tap_cancel_choice.sql | row lock (FOR UPDATE) before refunding, and record | before refunding, and record
// @mutate supabase/migrations/20261018211820_shops_handover_payout.sql | REVOKE ALL ON FUNCTION public.shop_order_free_cancel_until(uuid) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.shop_order_free_cancel_until(uuid) FROM PUBLIC, anon;\nGRANT EXECUTE ON FUNCTION public.shop_order_free_cancel_until(uuid) TO authenticated;
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = process.cwd();
const MIG_DIR = join(ROOT, "supabase/migrations");
const FILE = "20261018211820_shops_handover_payout.sql";
const MIG = blankSqlComments(readFileSync(join(MIG_DIR, FILE), "utf8"));
const DEFS = effectiveDefs(MIG_DIR);
const READY_TAP_FILE = "20261019015018_shop_ready_tap_cancel_choice.sql";
const READY_TAP_MIG = blankSqlComments(readFileSync(join(MIG_DIR, READY_TAP_FILE), "utf8"));
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "");
/** What the shop is owed, written as one token: items + its delivery fee only when the SHOP delivers (20261106194913). */
const owedOf = (b: string) =>
  b.replace(/\(o\.items_cents\s*\+\s*CASE\s+WHEN\s+o\.fulfillment\s*=\s*'shop_delivers'\s+THEN\s+o\.delivery_cents\s+ELSE\s+0\s+END(?:\s*-\s*public\.shop_refund_parts_items_cents\(o\.id\))?\)/gi, "OWED");

const MEMBER = ["shops_mark_ready", "shops_confirm_pickup", "shops_report_not_received"];
const SERVICE = ["shop_complete_handover", "shop_handover_sweep", "shop_payouts_due", "shop_payout_executed"];

/** Functions of this migration whose last REVOKE/GRANT leaves EXECUTE with authenticated (prod's default ACL grants it). */
function grantedToAuthenticated(): Set<string> {
  const out = new Set<string>();
  for (const m of MIG.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.(shops?_\w+)\s*\(/gi)) out.add(m[1]);
  for (const m of MIG.matchAll(/(GRANT\s+EXECUTE|REVOKE\s+ALL)\s+ON\s+FUNCTION\s+public\.(shops?_\w+)\s*\([^)]*\)\s+(?:TO|FROM)\s+([^;]+);/gi)) {
    const roles = m[3].toLowerCase();
    if (/^grant/i.test(m[1]) && /\bauthenticated\b/.test(roles)) out.add(m[2]);
    if (/^revoke/i.test(m[1]) && /\bauthenticated\b/.test(roles)) out.delete(m[2]);
  }
  return out;
}

describe("Shops M2: the handover and the shop's payout keep their gates (20261018211820)", () => {
  const granted = grantedToAuthenticated();

  it("reads a real inventory (floors)", () => {
    for (const fn of [...MEMBER, ...SERVICE, "shops_set_handover_mode", "shops_set_ready_tap_cancel", "shop_orders_ready_tap_cancel_frozen"]) expect(DEFS.has(fn), fn).toBe(true);
    expect(granted.size).toBeGreaterThan(3);
  });

  it("1. the handover RPCs never need the switch (L91) and each refuses a banned caller", () => {
    for (const fn of MEMBER) {
      expect(body(fn), fn).not.toMatch(/require_feature\('shops'\)/i);
      expect(body(fn), fn).toMatch(/public\.is_caller_banned\(\)/i);
    }
    expect(body("shops_set_handover_mode")).toMatch(/\bBEGIN\s+PERFORM\s+public\.require_feature\('shops'\);/i);
  });

  it("2. members can call exactly the handover RPCs and the setting; the money steps are closed to them", () => {
    expect([...granted].filter((f) => SERVICE.includes(f))).toEqual([]);
    expect([...granted].sort()).toEqual([...MEMBER, "shops_set_handover_mode", "shop_handover_photo_access"].sort());
  });

  it("3. the payout is the item price minus the shared card-fee debt, under the order's own ref", () => {
    const done = owedOf(body("shop_complete_handover"));
    // Delivery (20261106180902): the shop's own delivery fee is the shop's too (0 for a pickup order); a Helpr's
    // delivery price never is (20261106194913): OWED is items + the delivery fee only when the SHOP delivers.
    expect(done).toMatch(/v_debt\s*:=\s*public\.declutter_consume_fee_debt\(o\.seller_id,\s*'shop_order_'\s*\|\|\s*o\.id::text,\s*OWED\)/i);
    expect(done).toMatch(/VALUES\s*\(o\.id,\s*OWED,\s*v_debt,\s*OWED\s*-\s*v_debt,/i);
    // SHO-301: every amount in it is less the parts an admin already gave back, so none can leave them out.
    const spots = body("shop_complete_handover").match(/\(o\.items_cents\s*\+\s*CASE\s+WHEN\s+o\.fulfillment[^)]*?END[^)]{0,60}/gi) ?? [];
    expect(spots.length).toBeGreaterThan(3);
    for (const spot of spots) expect(spot).toMatch(/END\s*-\s*public\.shop_refund_parts_items_cents\(o\.id$/i);
    expect(done).not.toMatch(/total_cents|premium_cents|tax_cents/i);
    expect(MIG).toMatch(/CONSTRAINT\s+shop_payouts_amount\s+CHECK\s*\(\s*amount_cents\s*=\s*items_cents\s*-\s*debt_cents\s+AND\s+amount_cents\s*>=\s*0\s*\)/i);
    expect(MIG).toMatch(/order_id\s+uuid\s+NOT\s+NULL\s+UNIQUE\s+REFERENCES\s+public\.shop_orders\(id\)/i);
  });

  it("3b. a late cancel or a no-show pays the shop what a handover would: items AND its own delivery fee (money BLOCK on 33156ebb22)", () => {
    // Custom orders slice 2a (20261106212437): the amount is ONE value, v_due := shop_order_shop_cents(o), whose
    // whole-payment branch is exactly OWED (a deposit order with its rest unpaid is paid on the deposit only, never delivery).
    const raw = body("shop_owe_shop");
    expect(raw).toMatch(/v_due\s*:=\s*public\.shop_order_shop_cents\(o\);/i);
    const shopCents = owedOf(body("shop_order_shop_cents"));
    expect(shopCents).toMatch(/THEN\s+o\.items_cents\s*-\s*o\.items_cents\s*\/\s*2\s+ELSE\s+o\.items_cents\s*\+\s*CASE\s+WHEN\s+o\.fulfillment\s*=\s*'shop_delivers'\s+AND NOT EXISTS \(SELECT 1 FROM public\.shop_delivery_refunds d WHERE d\.order_id = o\.id AND d\.reason = 'no_trip'\)\s+THEN\s+o\.delivery_cents\s+ELSE\s+0\s+END\s*-\s*public\.shop_refund_parts_items_cents\(o\.id\)\s+END/i);
    expect(shopCents).toMatch(/WHEN\s+public\.shop_order_balance_open\(o\)/i);
    const owe = owedOf(raw).replace(/v_due\s*:=\s*public\.shop_order_shop_cents\(o\);/i, "").replace(/\bv_due\b/g, "OWED");
    expect(owe.length).toBeGreaterThan(200);
    expect(owe).toMatch(/v_debt\s*:=\s*public\.declutter_consume_fee_debt\(o\.seller_id,\s*'shop_order_'\s*\|\|\s*o\.id::text,\s*OWED\)/i);
    expect(owe).toMatch(/VALUES\s*\(o\.id,\s*OWED,\s*v_debt,\s*OWED\s*-\s*v_debt,/i);
    expect(owe).toMatch(/WHEN\s+OWED\s*-\s*v_debt\s*=\s*0\s+THEN\s+'nothing_due'/i);
    expect(owe).toMatch(/RETURN\s+OWED\s*-\s*v_debt;/i);
    // Every "items only" spot is gone (a bare o.items_cents never stands alone as the amount).
    expect(owe.replace(/OWED/g, "X")).not.toMatch(/o\.items_cents/i);
  });

  it("4. a left-out order finishes on its own only with the ready photo; a reported problem stops the clock and the payout", () => {
    const sweep = body("shop_handover_sweep");
    // H5 (20261105182903): left out pays only with the photo; in person only after the shop's "Handed over".
    expect(sweep).toMatch(/o\.handover_mode\s*=\s*'porch'\s+AND\s+h\.ready_photo_path\s+IS\s+NOT\s+NULL/i);
    expect(sweep).toMatch(/o\.handover_mode\s*=\s*'in_person'\s+AND\s+h\.shop_confirmed_at\s+IS\s+NOT\s+NULL/i);
    expect(sweep).toMatch(/h\.problem_at\s+IS\s+NULL/i);
    expect(body("shop_complete_handover")).toMatch(/IF\s+p_how\s*<>\s*'admin'\s+AND\s+EXISTS\s*\(SELECT\s+1\s+FROM\s+public\.shop_handovers\s+h\s+WHERE\s+h\.order_id\s*=\s*o\.id\s+AND\s+h\.problem_at\s+IS\s+NOT\s+NULL\)/i);
    expect(body("shop_payouts_due")).toMatch(/h\.problem_at\s+IS\s+NOT\s+NULL/i);
    expect(body("shops_mark_ready")).toMatch(/so\.bucket_id\s*=\s*'shop-handover'/i);
  });

  it("6. the BUYER must confirm: only \"I got it\", the clock or an admin finishes an order, never the shop (owner 2026-10-18 ~21:00Z)", () => {
    const done = body("shop_complete_handover");
    // The transition takes exactly these ways an order is finished, and the table records no other.
    expect(done).toMatch(/IF\s+p_how\s+IS\s+NULL\s+OR\s+p_how\s+NOT\s+IN\s*\(\s*'buyer',\s*'auto',\s*'admin'\s*\)\s+THEN\s+RAISE\s+EXCEPTION\s+'invalid_method'/i);
    expect(done).not.toMatch(/'shop'/);
    expect(MIG).toMatch(/confirmed_how\s+text\s+CHECK\s*\(\s*confirmed_how\s+IS\s+NULL\s+OR\s+confirmed_how\s+IN\s*\(\s*'buyer',\s*'auto',\s*'admin'\s*\)\s*\)/i);
    // Every function any migration leaves that calls the transition: the buyer's tap, the clock and
    // an admin's decision of a reported problem (Shops M4, 20261019071055), nothing else.
    const callers = [...DEFS.entries()]
      .filter(([name, d]) => name !== "shop_complete_handover" && /\bshop_complete_handover\s*\(/i.test(blankSqlComments(d.stmt)))
      .map(([name]) => name).sort();
    // Helpr delivery (20261106194913): the drop-off IS the handover; its 'confirmed' event is the buyer's "I got it",
    // the clock or an admin (p_by customer/code/auto/admin, never the shop).
    expect(callers).toEqual(["shop_delivery_on_task_event", "shop_handover_sweep", "shops_admin_pay_shop", "shops_admin_refund_part", "shops_confirm_pickup"]);
    expect(body("shop_delivery_on_task_event")).toMatch(/shop_complete_handover\(o\.id,\s*CASE\s+p_by\s+WHEN\s+'customer'\s+THEN\s+'buyer'\s+WHEN\s+'code'\s+THEN\s+'buyer'\s+WHEN\s+'admin'\s+THEN\s+'admin'\s+ELSE\s+'auto'\s+END\)/i);
    // The admin path is admin-only and finishes with 'admin', never as the shop.
    expect(body("shops_admin_pay_shop")).toMatch(/NOT\s+public\.has_role\(v_uid,\s*'admin'\)/i);
    expect(body("shops_admin_pay_shop")).toMatch(/shop_complete_handover\(o\.id,\s*'admin'\)/i);
    // SHO-301: an admin's part refund on a reported problem pays the shop the rest, the same admin-only way.
    expect(body("shops_admin_refund_part")).toMatch(/NOT\s+public\.has_role\(v_uid,\s*'admin'\)/i);
    expect(body("shops_admin_refund_part")).toMatch(/shop_complete_handover\(o\.id,\s*'admin'\)/i);
    expect(DEFS.has("shops_mark_picked_up")).toBe(false);
    // And the transition stays the ONLY writer of a finished handover: no other function marks the
    // order handed over, stamps confirmed_at or writes a payout row (authz review of 201265b4c).
    const writers = (re: RegExp) => [...DEFS.entries()].filter(([, d]) => re.test(blankSqlComments(d.stmt))).map(([n]) => n).sort();
    expect(writers(/UPDATE\s+public\.shop_orders\b[^;]*?\bSET\s+status\s*=\s*'handed_over'/i)).toEqual(["shop_complete_handover"]);
    expect(writers(/(UPDATE\s+public\.shop_handovers\b[^;]*?\bconfirmed_at\s*=\s*now\(\)|INSERT\s+INTO\s+public\.shop_handovers\s*\([^)]*\bconfirmed_at\b)/i)).toEqual(["shop_complete_handover"]);
    // The shop is also owed on a late cancel or a no-show (Shops M3, 20261019071055: shop_owe_shop),
    // reached ONLY from the buyer's late cancel and the shop's no-show report, never a handover.
    expect(writers(/INSERT\s+INTO\s+public\.shop_payouts\b/i)).toEqual(["shop_complete_handover", "shop_owe_shop"]);
    // Custom orders 2b (20261106215722, OWNER 11-06 ~3:40 PM): a 50% deposit order whose rest is still unpaid 7 days after
    // the ready date closes as the BUYER's late cancel (shop_balance_lapse_sweep), paid like one on the deposit only.
    expect(writers(/\bshop_owe_shop\s*\(/i).filter((n) => n !== "shop_owe_shop")).toEqual(["shop_balance_lapse_sweep", "shop_settle_no_show", "shops_buyer_cancel_order"].sort());
    expect(body("shop_balance_lapse_sweep")).toMatch(/close_reason\s*=\s*'buyer_cancelled_late'/i);
    expect(MIG).toMatch(/DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.shops_mark_picked_up\(uuid\)/i);
    // "I got it" acts only for the order's BUYER, and the clock passes 'auto'.
    const got = body("shops_confirm_pickup");
    expect(got).toMatch(/IF\s+NOT\s+FOUND\s+OR\s+o\.buyer_id\s+IS\s+DISTINCT\s+FROM\s+v_uid\s+THEN\s+RAISE\s+EXCEPTION\s+'order_not_found'/i);
    expect(got).not.toMatch(/seller_id/i);
    expect(got).toMatch(/public\.shop_complete_handover\(o\.id,\s*'buyer'\)/i);
    expect(body("shop_handover_sweep")).toMatch(/public\.shop_complete_handover\(r\.id,\s*'auto'\)/i);
    // No delayed payout for a shop tap any more: once finished, the shop is owed at once.
    // The one 24 hours left is the Helpr's drop-off clock (SHO-251 review, 20261203155644): the clock finishes a Helpr
    // delivery only 24 hours after the drop-off, never off a shop tap.
    // SHO-263 (owner, 2026-12-22): the buyer's own "I got it" pays 24 hours later, their window to say something is wrong.
    expect(done).toMatch(/p_how\s*=\s*'buyer'[^;]*interval\s+'24 hours'/i);
    expect(done.replace(/v_task\.delivered_at\s*\+\s*interval\s+'24 hours'/gi, "").replace(/p_how\s*=\s*'buyer'[^;]*?interval\s+'24 hours'/gi, "")).not.toMatch(/interval\s+'24 hours/i);
    expect(body("shops_report_not_received")).toMatch(/ur\.role\s*=\s*'admin'/i);
  });

  it("7. 'cancel until your order is ready' closes free cancel when the ready date begins, or at the shop's ready tap as the SHOP chose, never at the handover (owner 2026-10-18 ~22:30Z, 2026-10-19 ~01:30Z and \"LET THE SHOPS DECIDE THIS\", Q2155)", () => {
    const fn = body("shop_order_free_cancel_until");
    expect(fn.length).toBeGreaterThan(200);
    expect(DEFS.get("shop_order_free_cancel_until")?.file).toBe(READY_TAP_FILE);
    const start = /WHEN\s+'until_handover'\s+THEN\s+CASE\s+o\.ready_tap_cancel\b/i.exec(fn);
    expect(start).not.toBeNull();
    const branch = fn.slice(start?.index ?? 0, fn.search(/\bFROM\s+public\.shop_orders\b/i));
    const START = String.raw`\(o\.ready_date::timestamp\s+AT\s+TIME\s+ZONE\s+'America\/Chicago'\)`;
    const TAP = String.raw`COALESCE\s*\(\s*h\.ready_at\s*,\s*'infinity'::timestamptz\s*\)`;
    // (a) the tap ends it (never later than the ready date's start).
    expect(branch).toMatch(new RegExp(String.raw`WHEN\s+'ends_at_tap'\s+THEN\s+least\s*\(\s*${START}\s*,\s*${TAP}\s*\)\s+WHEN`, "i"));
    // (b) default: the tap counts only from the start of the day before (Louisiana time).
    expect(branch).toMatch(new RegExp(String.raw`WHEN\s+'from_day_before'\s+THEN\s+least\s*\(\s*${START}\s*,\s*greatest\s*\(\s*${TAP}\s*,\s*\(\(o\.ready_date\s*-\s*1\)::timestamp\s+AT\s+TIME\s+ZONE\s+'America\/Chicago'\)\s*\)\s*\)\s+WHEN`, "i"));
    // (c) the tap never shortens it.
    expect(branch).toMatch(new RegExp(String.raw`WHEN\s+'never_shortens'\s+THEN\s+${START}\s+END`, "i"));
    // The ORDER's frozen copy decides, never the shop's live setting (a shop cannot change terms after a buyer paid).
    expect(fn).not.toMatch(/public\.shops\b/i);
    // The old window ran until the handover, which only the buyer (or the clock) records now.
    expect(branch).not.toMatch(/handed_over|confirmed_at|confirmed_how|status/i);
    // Only an accepted order not yet handed over has a window (an early "I got it" closes it under every
    // preset; lh-money-escrow of 1edece85d #1).
    expect(fn).toMatch(/CASE\s+WHEN\s+o\.status\s+IS\s+DISTINCT\s+FROM\s+'accepted'\s+OR\s+o\.handed_over_at\s+IS\s+NOT\s+NULL\s+THEN\s+'-infinity'::timestamptz\s+ELSE\s+CASE\s+o\.cancel_policy\b/i);
    // Service only, and the ONE place a preset becomes a time: no other function reads 'until_handover'
    // except the preset's own validator (M3's cancel of an accepted order must call this one).
    const SQL = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.shop_order_free_cancel_until[\s\S]*?REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.shop_order_free_cancel_until\(uuid\)\s+FROM\s+([^;]+);/i.exec(MIG);
    expect(SQL?.[1] ?? "").toMatch(/\bauthenticated\b/);
    // The newest definition restates the grants (service_role only) and tells M3 to read it under the row lock.
    const NEWEST = blankSqlComments(readFileSync(join(MIG_DIR, DEFS.get("shop_order_free_cancel_until")?.file ?? FILE), "utf8"));
    expect(NEWEST).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.shop_order_free_cancel_until\(uuid\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;\s*GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.shop_order_free_cancel_until\(uuid\)\s+TO\s+service_role;/i);
    expect(NEWEST).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.shop_order_free_cancel_until\(uuid\)\s+TO\s+[^;]*\b(authenticated|anon|PUBLIC)\b/i);
    expect(NEWEST).toMatch(/COMMENT\s+ON\s+FUNCTION\s+public\.shop_order_free_cancel_until\(uuid\)\s+IS\s+'[^;]*row lock \(FOR UPDATE\) before refunding, and record free\/late on the order[^']*before that commit; call Stripe only after it/i);
    expect(MIG).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.shop_order_free_cancel_until\(uuid\)\s+TO\s+[^;]*\b(authenticated|anon|PUBLIC)\b/i);
    const readers = (re: RegExp) => [...DEFS.entries()].filter(([, d]) => re.test(blankSqlComments(d.stmt))).map(([n]) => n).sort();
    expect(readers(/'until_handover'/)).toEqual(["shop_order_free_cancel_until", "shops_set_cancel_policy"]);
    expect(readers(/'never_shortens'/)).toEqual(["shop_order_free_cancel_until", "shops_set_ready_tap_cancel"]);
  });

  it("8. the SHOP picks what an early ready tap does: its own shop only, default 'from the day before', frozen on each order, and the buyer reads it before paying (owner 2026-10-19, Q2155)", () => {
    const set = body("shops_set_ready_tap_cancel");
    expect(set).toMatch(/\bBEGIN\s+PERFORM\s+public\.require_feature\('shops'\);\s+IF\s+public\.is_caller_banned\(\)\s+THEN/i);
    // SHO-090 (20261216191800): the settings check is the owner check without the strike block (a setting starts nothing).
    expect(set).toMatch(/v_uid\s*:=\s*public\.shops_assert_owner_settings_eligible\(\);/i);
    expect(set).toMatch(/IF\s+p_choice\s+IS\s+NULL\s+OR\s+p_choice\s+NOT\s+IN\s*\(\s*'ends_at_tap',\s*'from_day_before',\s*'never_shortens'\s*\)\s+THEN\s+RAISE\s+EXCEPTION\s+'invalid_ready_tap_cancel'/i);
    // Its OWN shop: the only write names the caller, and nothing else.
    const writes = [...set.matchAll(/UPDATE\s+public\.shops\b[^;]*;/gi)].map((m) => m[0].replace(/\s+/g, " "));
    expect(writes).toEqual(["UPDATE public.shops SET ready_tap_cancel = p_choice, updated_at = now() WHERE owner_id = v_uid;"]);
    const R = READY_TAP_MIG;
    expect(R).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.shops_set_ready_tap_cancel\(text\)\s+FROM\s+PUBLIC,\s*anon;\s*GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.shops_set_ready_tap_cancel\(text\)\s+TO\s+authenticated,\s*service_role;/i);
    // The column on both tables: default (b), a validated CHECK (never NOT VALID); members only read it.
    for (const t of ["shops", "shop_orders"]) {
      expect(R).toMatch(new RegExp(String.raw`ALTER\s+TABLE\s+public\.${t}\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+ready_tap_cancel\s+text\s+NOT\s+NULL\s+DEFAULT\s+'from_day_before';`, "i"));
      expect(R).toMatch(new RegExp(String.raw`ALTER\s+TABLE\s+public\.${t}\s+ADD\s+CONSTRAINT\s+${t}_ready_tap_cancel_check\s+CHECK\s*\(\s*ready_tap_cancel\s+IN\s*\(\s*'ends_at_tap',\s*'from_day_before',\s*'never_shortens'\s*\)\s*\);`, "i"));
      expect(R).toMatch(new RegExp(String.raw`GRANT\s+SELECT\s+\(ready_tap_cancel\)\s+ON\s+TABLE\s+public\.${t}\s+TO\s+authenticated;`, "i"));
    }
    expect(R).not.toMatch(/NOT\s+VALID/i);
    expect(R).not.toMatch(/GRANT\s+(UPDATE|INSERT|ALL)\b[^;]*\bTO\s+[^;]*\b(authenticated|anon)\b/i);
    // Frozen at insert from the shop; never changed after.
    const frozen = body("shop_orders_ready_tap_cancel_frozen");
    expect(frozen).toMatch(/IF\s+TG_OP\s*=\s*'INSERT'\s+THEN\s+NEW\.ready_tap_cancel\s*:=\s*COALESCE\s*\(\s*\(SELECT\s+s\.ready_tap_cancel\s+FROM\s+public\.shops\s+s\s+WHERE\s+s\.id\s*=\s*NEW\.shop_id\)/i);
    expect(frozen).toMatch(/ELSIF\s+NEW\.ready_tap_cancel\s+IS\s+DISTINCT\s+FROM\s+OLD\.ready_tap_cancel\s+THEN\s+RAISE\s+EXCEPTION\s+'ready_tap_cancel_frozen'/i);
    expect(R).toMatch(/CREATE\s+TRIGGER\s+trg_shop_orders_ready_tap_cancel\s+BEFORE\s+INSERT\s+OR\s+UPDATE\s+OF\s+ready_tap_cancel\s+ON\s+public\.shop_orders\s+FOR\s+EACH\s+ROW\s+EXECUTE\s+FUNCTION\s+public\.shop_orders_ready_tap_cancel_frozen\(\);/i);
    // The buyer reads it before paying: the terms carry it, and the sheet and the order card word it.
    expect(body("shops_order_terms")).toMatch(/'cancel_policy',\s*s\.cancel_policy,\s*'ready_tap_cancel',\s*s\.ready_tap_cancel,/i);
    const ts = blankComments(readFileSync(join(ROOT, "src/lib/shops/orders.ts"), "utf8"));
    expect(ts).toMatch(/detail:\s*READY_TAP_CANCEL_TEXT\[tap\]\.buyer,/);
    expect(ts).toMatch(/ORDER_COLUMNS\s*=[^;]*\bready_tap_cancel\b/);
    const words = (k: string) => new RegExp(String.raw`${k}:\s*\{([\s\S]*?)\}`).exec(ts)?.[1] ?? "";
    expect(words("ends_at_tap")).toMatch(/buyer:\s*"[^"]*marks your order ready sooner, the refund ends then[^"]*"/i);
    expect(words("from_day_before")).toMatch(/buyer:\s*"[^"]*ready date begins[^"]*marks your order ready[^"]*never before the day before your ready date[^"]*"/i);
    expect(words("never_shortens")).toMatch(/buyer:\s*"[^"]*until your ready date begins, even if the shop marks your order ready sooner[^"]*"/i);
    for (const k of ["until_handover", "ends_at_tap", "from_day_before", "never_shortens"]) {
      expect(words(k), k).toMatch(/\bready\b/i);
      expect(words(k), k).not.toMatch(/pick\s*(it\s*)?up|pickup|handover|hand(ed)?\s+over/i);
    }
    const sheet = blankComments(readFileSync(join(ROOT, "src/components/shops/ShopOrderSheet.tsx"), "utf8"));
    expect(sheet).toMatch(/cancelPolicyText\(t\.cancel_policy,\s*t\.ready_tap_cancel\)/);
    // S2-044 (2026-11-12): the card reads orderCancelLine(order, now, readyAt) (SHO-308: the ready tap), which falls back to the order's frozen rule words.
    const card = blankComments(readFileSync(join(ROOT, "src/components/shops/ShopOrderCard.tsx"), "utf8"));
    // SHO-304: through cancelDateLine, which keeps orderCancelLine for preorders and until_accept (SHO-308: with readyAt).
    expect(card).toMatch(/orderCancelLine\(order, now, readyAt\)/);
    const orders = blankComments(readFileSync(join(ROOT, "src/lib/shops/orders.ts"), "utf8"));
    expect(orders).toMatch(/cancelPolicyText\(order\.cancel_policy,\s*order\.ready_tap_cancel\)/);
  });

  it("5. no code anywhere in the Shops handover (owner 2026-10-18)", () => {
    for (const fn of [...MEMBER, ...SERVICE]) expect(body(fn), fn).not.toMatch(/\bp_code\b|handover_code|wrong_attempts/i);
  });
});

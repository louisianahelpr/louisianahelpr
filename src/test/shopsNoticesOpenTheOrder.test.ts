/**
 * SHO-488 + SHO-489 (Shops notices): a notice about one Shops order opens that order and says what it is of.
 *
 * SHO-488: '/shops/orders' and '/shops/dashboard' alone open a list, so a shop with ten orders had to hunt. Every newest
 * function that writes about ONE order links '?order=<id>'; the ones below write about the whole shop, a custom request
 * (no order yet) or a preorder goal, and may keep the bare list. The page half (open the group, scroll, ring, drop the
 * param) is src/components/shops/shopOrderFromLink.test.tsx; the SQL runs in
 * src/test/pglite/shopsNoticesNameTheOrder.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |     '/shops/dashboard?order=' \|\| NEW.order_id::text, NULL); |     '/shops/dashboard', NULL);
 * @mutate supabase/functions/_shared/shopBalance.ts | `/shops/orders?order=${orderId}` | "/shops/orders"
 * @mutate supabase/functions/_shared/noticeEs.ts |   if (tok === "what") return v.replace(/ and (\d+) more$/, " y $1 más") |   if (tok === "what") return v.replace(/ and (\d+) more$/, " and $1 more")
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

/** Newest functions that may still link a bare list, with why. Keep it exact: a fixed one must leave the list. */
const NOT_ABOUT_ONE_ORDER: Record<string, string> = {
  shops_cottage_year_notice_sweep: "the whole shop, asked once a year to confirm home-kitchen sales",
  shop_custom_request_sweep: "a custom request, before any order",
  shop_give_strike: "the whole shop",
  shop_orders_custom_request_reopen: "a custom request that is open again",
  shop_preorder_sweep: "a preorder goal, about the item and all its orders",
  shop_ready_day_sweep: "several orders due the same day, in one notice (one order links itself; SMA-19)",
  shops_admin_remove_review: "a review",
  shops_admin_remove_strike: "the whole shop",
  shops_close_my_shop: "custom requests closed with the shop",
  shops_decline_custom_request: "a custom request, before any order",
  shops_quote_custom_request: "a custom request, before any order",
  shops_send_custom_request: "a custom request, before any order",
  shops_set_custom_orders: "custom requests closed with the switch",
  sms_claim_due: "the short link of a text message",
};

const defs = effectiveDefs("supabase/migrations");
const code = (stmt: string) => stmt.replace(/--[^\n]*/g, "");

describe("SHO-488: a notice about one Shops order opens that order", () => {
  it("only whole-shop, custom-request and goal notices link the bare list", () => {
    const bare = [...defs].filter(([, d]) => /'\/shops\/(?:orders|dashboard)'/.test(code(d.stmt))).map(([name]) => name).sort();
    expect(bare).toEqual(Object.keys(NOT_ABOUT_ONE_ORDER).sort());
  });

  it("the order notices carry the order (inventory floor)", () => {
    const linked = [...defs].filter(([, d]) => /'\/shops\/(?:orders|dashboard)\?order=' \|\| /.test(code(d.stmt)));
    expect(linked.length).toBeGreaterThanOrEqual(38);
  });

  it("the balance notice from the edge function does too", () => {
    expect(readFileSync("supabase/functions/_shared/shopBalance.ts", "utf8")).toContain("`/shops/orders?order=${orderId}`");
  });
});

describe("SHO-489: the notices that quote the item read in Spanish", () => {
  const cases: [string, string][] = [
    [`Ana ordered "Pralines" and 2 more for Thu, Dec 24 ($24.00 for you). Accept or decline by Tue 9:53 PM, or it's cancelled and the buyer isn't charged.`, '"Pralines" y 2 más'],
    [`Pie Shop accepted your order of "Pralines" for December 24. Your card was charged $25.00. Open Shops > Orders to see where to pick it up.`, 'Pie Shop aceptó su pedido de "Pralines" para el 24 de diciembre. Se cobró $25.00 a su tarjeta. Abra Tiendas > Pedidos para ver dónde recogerlo.'],
    [`Pie Shop: your order of "Pralines" for December 24 was cancelled by the shop. All $25.00 is on its way back to your card; card refunds usually show up in 5 to 10 business days. Their note: Oven broke`, "Su nota: Oven broke"],
    [`$23.00 for your order of "Pralines" (December 24) is on its way to your bank. Most banks show it in 2 to 5 business days.`, 'Los $23.00 de su pedido de "Pralines" (24 de diciembre) van en camino a su banco.'],
    [`The shop: your order of "Pralines" for December 24 was never marked ready, so all $25.00 is on its way back to your card.`, "a tienda: su pedido de"],
  ];
  it.each(cases)("%s", (en, part) => {
    const es = noticeInSpanish(en);
    expect(es).not.toBe(en);
    expect(es).toContain(part);
  });
});

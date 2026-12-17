/**
 * GUARD (Shops audit 2, 11-12, Builder 1 list S2-034..S2-044).
 *   S2-034 custom orders have one switch: the shop page reads only shops.custom_orders, and Edit my shop's "Custom
 *          orders" box shows and sets that switch (no "Quotes for work").
 *   S2-037 the shop's own order card reads "Waiting for your answer", never the buyer's "Waiting for the shop".
 *   S2-038 the public shop page's items carry has_options (20261112210500, proof
 *          src/test/pglite/shopsPublicItemsFromPrice.pglite.mjs: 3x, skip red, 3 planted defects red); render guard
 *          publicShopLayout.test.tsx.
 *   S2-041 each Edit my shop part that saves on its own reports unsaved edits (render guard: shopEditUnsaved.test.tsx).
 *   S2-044 an accepted order whose cancel window already closed no longer promises a free cancel.
 *
 * @mutate supabase/migrations/20261216020842_shops_public_page_reviews_preorders_custom.sql | 'has_options', cardinality(i.option_names) > 0, | 'has_options', true,
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { orderCancelLine, orderStatusLabel } from "@/lib/shops/orders";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const base = {
  status: "accepted" as const,
  handed_over_at: null,
  preorder_item_id: null,
  ready_tap_cancel: "from_day_before" as const,
  ready_date: "2026-11-20",
};

describe("Shops audit 2 (Builder 1)", () => {
  it("S2-044: accepted until_accept order says the free-cancel time ended", () => {
    const line = orderCancelLine({ ...base, cancel_policy: "until_accept" }, new Date(2026, 10, 12));
    expect(line).not.toMatch(/Free to cancel until the shop accepts/);
    expect(line).toBe("The free-cancel time ended when the shop accepted.");
  });
  it("S2-044: a waiting until_accept order still shows the rule", () => {
    expect(orderCancelLine({ ...base, status: "held", cancel_policy: "until_accept" })).toBe("Free to cancel until the shop accepts.");
  });
  // The cutoffs are Louisiana midnights (CST, -06:00 in November), so each instant is pinned there: a device-local
  // Date made the test pass in Chicago and fail on CI's UTC runners.
  it("S2-044: date rules show until the cutoff, then say it ended", () => {
    const o = { ...base, cancel_policy: "until_24h_before_ready" as const };
    expect(orderCancelLine(o, new Date("2026-11-18T12:00:00-06:00"))).toBe("Cancel for a refund until 24 hours before the ready date.");
    expect(orderCancelLine(o, new Date("2026-11-19T01:00:00-06:00"))).toBe("The cancel-for-a-refund time has ended.");
    const h = { ...base, cancel_policy: "until_handover" as const };
    expect(orderCancelLine(h, new Date("2026-11-19T23:00:00-06:00"))).toMatch(/^Cancel for a refund until/);
    expect(orderCancelLine(h, new Date("2026-11-20T00:01:00-06:00"))).toBe("The cancel-for-a-refund time has ended.");
  });
  it("S2-044: finished orders show nothing; the card uses the helper", async () => {
    expect(orderCancelLine({ ...base, status: "accepted", handed_over_at: "x", cancel_policy: "until_accept" })).toBeNull();
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/shops/ShopOrderCard.tsx", "utf8");
    // SHO-304: the card's dated line (cancelDateLine) falls back to orderCancelLine for preorders and until_accept;
    // SHO-308: with the shop's ready tap (readyAt).
    expect(src).toContain("cancelDateLine(order, new Date(), readyAt)");
    expect(src).toContain("return orderCancelLine(order, now, readyAt);");
    expect(src).not.toContain("cancelPolicyText(order.cancel_policy, order.ready_tap_cancel).label");
  });
  it("S2-034: one switch for custom orders", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/components/shops/ShopView.tsx", "utf8");
    // SHO-322 (12-03): the switch, and the server's takes_custom (a pickup address and an open day).
    expect(view).toContain('const takesCustom = !!customOrders.data && customOrders.data !== "off" && s.takes_custom !== false;');
    expect(view).not.toMatch(/takesCustom = s\.offers_quotes/);
    const edit = readFileSync("src/components/shops/ShopEditView.tsx", "utf8");
    expect(edit).not.toContain("Quotes for work");
    // Q2-06 (SHO-045): the box is "Ask you for something custom" in ShopOffersFields; SHO-048: the switch is sent in
    // the one save call (saveMyShopAll's third argument).
    expect(readFileSync("src/components/shops/ShopOffersFields.tsx", "utf8")).toContain('<span>{t("shb.edit.quotes")}</span>');
    expect(edit).toContain('offersQuotes: customMode.data ? customMode.data !== "off" : s.offers_quotes,');
    expect(edit).toContain('(form.offersQuotes ? "full_hold" : "off") : null;');
    expect(edit).toContain("}, hours, customOrders);");
  });
  it("S2-037: the shop side reads its own status words", () => {
    const held = { status: "held" as const, close_reason: null, captured_at: null };
    expect(orderStatusLabel(held, "shop")).toBe("Waiting for your answer (card held, not charged)");
    expect(orderStatusLabel(held, "buyer")).toBe("Waiting for the shop (card held, not charged)");
    const acc = { status: "accepted" as const, close_reason: null, captured_at: null };
    expect(orderStatusLabel(acc, "shop")).toBe("Accepted (charging the buyer's card)");
    expect(orderStatusLabel(acc, "buyer")).toBe("Accepted (charging your card)");
  });
  it("S2-041: the parts that save on their own report unsaved edits", async () => {
    const { readFileSync } = await import("node:fs");
    // SHO-049: each part's name is in the member's language (enShopEdit.ts / esShopEdit.ts).
    expect(readFileSync("src/components/shops/ShopFaqsEditor.tsx", "utf8")).toContain('useReportUnsaved(t("sed.faq.title"),');
    expect(readFileSync("src/components/shops/ShopPickupAddressSection.tsx", "utf8")).toContain('useReportUnsaved(t("sed.pk.title"),');
    expect(readFileSync("src/components/shops/ShopDailyCap.tsx", "utf8")).toContain('useReportUnsaved(t("sed.cap.unsaved"),');
    const words = readFileSync("src/lib/i18n/enShopEdit.ts", "utf8");
    for (const line of ['"sed.faq.title": "Questions buyers ask"', '"sed.pk.title": "Pickup address"', '"sed.cap.unsaved": "Daily order limit"']) expect(words).toContain(line);
  });
  it("S2-038: the effective public shop read says which items have options, and nothing more about them", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
    const b = blankSqlComments(defs.get("shops_public_shop")?.stmt ?? "").replace(/\s+/g, " ");
    expect(b).toContain("'stock_count', i.stock_count, 'has_options', cardinality(i.option_names) > 0, 'home_kitchen', i.kind = 'home_food',");
    expect(b).not.toContain("option_values");
    expect(b).not.toMatch(/'option_names'/);
  });
});

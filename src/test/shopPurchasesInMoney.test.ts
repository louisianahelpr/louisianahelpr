/**
 * SSH-07 (audit 2026-12-27): Shops orders and their refunds are in Money > Receipts and Money > Spent. The figures are
 * the order's own frozen columns, and a receipt's lines always add up to what the card paid.
 *
 * @mutate src/lib/shops/shopPurchases.ts |   return orders.filter((o) => o.captured_at).map( |   return orders.map(
 * @mutate src/lib/shops/shopPurchases.ts |     const chargedCents = (halfOnly ? o.deposit_cents ?? 0 : o.total_cents) + setup; |     const chargedCents = o.total_cents + setup;
 * @mutate src/lib/shops/shopPurchases.ts |  + (parts.get(o.id) ?? 0) + deliveryBack); | );
 * @mutate src/lib/shops/shopPurchases.ts | extras ? extra?.deliveryBackCents ?? 0 : | false ? 0 :
 * @mutate src/lib/shops/shopPurchases.ts | cardPartOf(chargedCents, backCents, gift) | cardPartOf(chargedCents, backCents, undefined)
 * @mutate src/pages/profile/Receipts.tsx |     amountCaption: p.gift && !p.refunded ? "On your card" : undefined,\n |
 * @mutate src/pages/profile/Receipts.tsx |   receipts.push(...shopReceipts(shopBuys.data ?? []));\n |
 * @mutate src/components/profile/earningsTab/SpentSection.tsx |  + fromShops.reduce((s, p) => s + p.cents, 0) + bought | + bought
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { shopPurchases, type PaidShopOrder } from "@/lib/shops/shopPurchases";
import { shopReceipts } from "@/pages/profile/Receipts";

const order = (over: Partial<PaidShopOrder> = {}): PaidShopOrder => ({
  id: "o1", status: "handed_over", captured_at: "2026-12-20T18:00:00Z", items_cents: 2000, premium_cents: 170, delivery_cents: 500,
  tax_cents: 190, total_cents: 2860, setup_fee_cents: 200, setup_fee_state: "claimed", shop_order_lines: [{ title: "Pralines" }, { title: "Fudge" }], ...over,
});

describe("SSH-07: what the card paid a shop", () => {
  it("counts the total and the setup fee it carried, with lines that add up to it", () => {
    const [p] = shopPurchases([order()]);
    expect(p.chargedCents).toBe(3060);
    expect(p.lines.reduce((s, l) => s + l.cents, 0)).toBe(3060);
    expect(p.lines.map((l) => l.label)).toEqual(["Items, with a small service fee", "Delivery", "Tax", "One-time account setup fee"]);
  });

  it("a held order was never paid, so it is not there", () => {
    expect(shopPurchases([order({ captured_at: null, status: "held" })])).toEqual([]);
  });

  it("half paid now counts as half until the rest is paid", () => {
    const half = { payment_plan: "deposit_50", deposit_cents: 1430, setup_fee_state: null };
    expect(shopPurchases([order(half)])[0]).toMatchObject({ chargedCents: 1430, lines: [] });
    expect(shopPurchases([order({ ...half, balance_captured_at: "2026-12-22T18:00:00Z" })])[0].chargedCents).toBe(2860);
  });

  it("a refund, a part given back later and an untaken Helpr delivery all come off, never more than was paid", () => {
    expect(shopPurchases([order({ shop_refunds: { refund_cents: 2600 } })])[0].refundedCents).toBe(2600);
    expect(shopPurchases([order()], new Map([["o1", 700]]))[0].refundedCents).toBe(700);
    expect(shopPurchases([order({ fulfillment: "helpr_delivers", helpr_unfilled_at: "2026-12-21T18:00:00Z" })])[0].refundedCents).toBe(500);
    expect(shopPurchases([order({ shop_refunds: [{ refund_cents: 9999 }] })])[0].refundedCents).toBe(3060);
  });

  it("a late cancel's delivery money comes off, once, though the order itself is not refunded", () => {
    const late = order({ status: "cancelled", fulfillment: "shop_delivers", handed_over_at: null });
    const back = new Map([["o1", { giftCents: 0, giftBackCents: 0, deliveryBackCents: 500 }]]);
    expect(shopPurchases([late], new Map(), back)[0]).toMatchObject({ chargedCents: 3060, refundedCents: 500, cents: 2560, refunded: false });
    const untaken = order({ fulfillment: "helpr_delivers", helpr_unfilled_at: "2026-12-21T18:00:00Z" });
    expect(shopPurchases([untaken], new Map(), back)[0].refundedCents).toBe(500);
    expect(shopReceipts(shopPurchases([late], new Map(), back))[0]).toMatchObject({ cents: 2560, note: " · $5.00 refunded" });
  });

  it("a gift card's part is not card money, going out or coming back", () => {
    const gift = (giftBackCents: number) => new Map([["o1", { giftCents: 1000, giftBackCents, deliveryBackCents: 0 }]]);
    const [open] = shopPurchases([order()], new Map(), gift(0));
    expect(open).toMatchObject({ chargedCents: 3060, refundedCents: 0, cents: 2060, gift: { giftCents: 1000, giftBackCents: 0 } });
    expect(shopReceipts([open])[0]).toMatchObject({ cents: 2060, chargedCents: 3060, amountCaption: "On your card", gift: { giftCents: 1000 } });
    const [cancelled] = shopPurchases([order({ shop_refunds: { refund_cents: 2700 } })], new Map(), gift(1000));
    expect(cancelled).toMatchObject({ refundedCents: 1700, cents: 360, refunded: false });
    const [whole] = shopPurchases([order({ shop_refunds: { refund_cents: 3060 } })], new Map(), gift(1000));
    expect(whole).toMatchObject({ refundedCents: 2060, cents: 0, refunded: true });
    expect(shopReceipts([whole])[0]).toMatchObject({ cents: null, note: " · Refunded" });
    const [all] = shopPurchases([order({ setup_fee_state: null, total_cents: 1000, items_cents: 1000, premium_cents: 0, tax_cents: 0, delivery_cents: 0 })], new Map(), gift(0));
    expect(all).toMatchObject({ cents: 0, refunded: false });
  });

  it("the receipt says what came back and opens its order", () => {
    const [part, all] = shopReceipts(shopPurchases([order(), order({ id: "o2", shop_refunds: { refund_cents: 3060 } })], new Map([["o1", 700]])));
    expect(part).toMatchObject({ title: "Pralines and 1 more", cents: 2360, note: " · $7.00 refunded", kind: "order", detailLink: { to: "/shops/orders?order=o1" } });
    expect(all).toMatchObject({ cents: null, note: " · Refunded" });
  });

  it("both Money screens read it, and fail with it rather than show a short figure", () => {
    for (const f of ["src/pages/profile/Receipts.tsx", "src/components/profile/earningsTab/SpentSection.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src.length).toBeGreaterThan(5000);
      expect(src, f).toContain("fetchMyShopPurchases(");
      expect(src, f).toMatch(/shopBuys\.isError/);
      expect(src, f).toMatch(/shopBuys\.isLoading/);
    }
    expect(readFileSync("src/pages/profile/Receipts.tsx", "utf8")).toContain("receipts.push(...shopReceipts(shopBuys.data ?? []));");
    expect(readFileSync("src/components/profile/earningsTab/SpentSection.tsx", "utf8")).toContain("fromShops.reduce((s, p) => s + p.cents, 0)");
  });
});

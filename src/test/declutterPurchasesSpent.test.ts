/**
 * A3-112 parity: Spent's Declutter purchases (purchaseSpend.purchaseRows) use Receipts' rule for a paid order
 * (orderReceipts): the same orders, the same charged amount, a refunded order at $0 in Spent where Receipts shows
 * "Refunded" with no total. If either rule moves, this goes red.
 *
 * A3-112 follow-up (B137): a PART refund (declutter_my_refunded_cents) is netted the same way on both screens, and said
 * "· $15.00 refunded"; a fully refunded order keeps "Refunded".
 *
 * MOQ-11 (audit 12-27): both screens also list listing bumps, raises on a delivery and delivery tips, and take the gift
 * card's part off an order (my_card_extras; proof in src/test/pglite/moneyDeep1227.pglite.mjs).
 * @mutate src/lib/declutter/purchaseSpend.ts | purchaseRows(orders, titles, paid, back, extras.gifts), | purchaseRows(orders, titles, paid),
 * @mutate src/lib/declutter/purchaseSpend.ts | cents: refunded ? 0 : net.cents, | cents: refunded ? 0 : paid?.get(o.id) ?? o.total_cents,
 * @mutate src/pages/profile/Receipts.tsx |         cents: o.status === "refunded" ? null : netOfRefund(cardPart.charged, cardPart.refunded).cents, |         cents: o.status === "refunded" ? null : charged,
 * @mutate src/pages/profile/Receipts.tsx | paid.data ?? null, back.data ?? null, extras.data?.gifts)); | paid.data ?? null));
 * @mutate src/pages/profile/Receipts.tsx |   receipts.push(...extraReceipts(extraPurchases(extras.data?.rows ?? []))); |
 * @mutate src/lib/declutter/cardExtras.ts | Math.max(0, charged - gift.giftCents) | charged
 * @mutate src/lib/declutter/cardExtras.ts | Math.max(0, (refunded ?? 0) - gift.giftBackCents) | (refunded ?? 0)
 * @mutate src/lib/declutter/refundedCents.ts |   return { cents: Math.max(0, charged - back), note: | return { cents: charged - back, note:
 * @mutate src/lib/declutter/purchaseSpend.ts | .filter((o) => o.paid_at && COUNTED.includes(o.status))\n    .map((o) => { | .filter((o) => COUNTED.includes(o.status))\n    .map((o) => {
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { purchaseRows } from "@/lib/declutter/purchaseSpend";
import { extraPurchases } from "@/lib/declutter/cardExtras";
import { extraReceipts, orderReceipts } from "@/pages/profile/Receipts";

const orders = [
  { id: "a", status: "paid", total_cents: 1200, paid_at: "2026-10-01T10:00:00Z" },
  { id: "b", status: "handed_over", total_cents: 3000, paid_at: "2026-10-02T10:00:00Z" },
  { id: "c", status: "refunded", total_cents: 900, paid_at: "2026-10-03T10:00:00Z" },
  { id: "d", status: "awaiting_payment", total_cents: 500, paid_at: null },
  { id: "e", status: "cancelled", total_cents: 700, paid_at: "2026-10-04T10:00:00Z" },
  { id: "f", status: "paid", total_cents: 800, paid_at: null },
];
const titles = new Map([["a", ["Mug"]], ["b", ["Chair", "Lamp"]]]);
const paid = new Map([["b", 3200]]);

describe("A3-112: Spent purchases follow Receipts' paid-order rule", () => {
  it("same orders, same amounts, same titles", () => {
    const spent = purchaseRows(orders, titles, paid);
    const receipts = orderReceipts(orders, titles, paid);
    expect(spent.length).toBeGreaterThan(2);
    expect(spent.map((r) => r.id)).toEqual(receipts.map((r) => r.key.replace("order-", "")));
    expect(spent.map((r) => r.title)).toEqual(receipts.map((r) => r.title));
    expect(spent.map((r) => (r.refunded ? null : r.cents))).toEqual(receipts.map((r) => r.cents));
    expect(spent.find((r) => r.id === "c")).toMatchObject({ cents: 0, refunded: true });
  });

  it("a part refund is netted and said the same way on both screens; never below $0; a full refund keeps Refunded", () => {
    const back = new Map([["a", 500], ["b", 99999], ["c", 900]]);
    const spent = purchaseRows(orders, titles, paid, back);
    const receipts = orderReceipts(orders, titles, paid, back);
    expect(spent.find((r) => r.id === "a")).toMatchObject({ cents: 700, note: " · $5.00 refunded" });
    expect(receipts.find((r) => r.key === "order-a")).toMatchObject({ cents: 700, note: " · $5.00 refunded" });
    expect(spent.find((r) => r.id === "b")?.cents).toBe(0);
    expect(receipts.find((r) => r.key === "order-b")?.cents).toBe(0);
    expect(spent.find((r) => r.id === "c")).toMatchObject({ cents: 0, refunded: true, note: " · Refunded" });
    expect(receipts.find((r) => r.key === "order-c")).toMatchObject({ cents: null, note: " · Refunded" });
    expect(spent.map((r) => (r.refunded ? null : r.cents))).toEqual(receipts.map((r) => r.cents));
    expect(spent.map((r) => r.note)).toEqual(receipts.map((r) => r.note));
  });

  it("MOQ-11: a gift card's part never counts as card money, on either screen, and the receipt says it", () => {
    // $32 order, $20 of it a gift card: the card paid $12. $25 came back, the gift's $20 to the gift balance, $5 to the card.
    const gifts = new Map([["b", { giftCents: 2000, giftBackCents: 2000 }]]);
    const back = new Map([["b", 2500]]);
    expect(purchaseRows(orders, titles, paid, null, gifts).find((r) => r.id === "b")).toMatchObject({ cents: 1200, note: "" });
    expect(purchaseRows(orders, titles, paid, back, gifts).find((r) => r.id === "b")).toMatchObject({ cents: 700, note: " · $5.00 refunded" });
    const receipt = orderReceipts(orders, titles, paid, back, gifts).find((r) => r.key === "order-b");
    expect(receipt).toMatchObject({ cents: 700, chargedCents: 3200, refundedCents: 500, amountCaption: "On your card", gift: { giftCents: 2000 } });
    // Total paid, less the gift, less what came back to the card, is what the card paid.
    expect(receipt!.chargedCents! - receipt!.gift!.giftCents - receipt!.refundedCents!).toBe(receipt!.cents);
  });

  it("MOQ-11: a bump, a raise and a delivery tip each have a receipt, less what came back", () => {
    const row = { order_id: null, title: "Oak chair", paid_at: "2026-10-05T10:00:00Z", refunded_cents: 0 };
    const extras = extraPurchases([
      { ...row, kind: "bump", id: "1", charged_cents: 500 },
      { ...row, kind: "delivery_raise", id: "2", order_id: "o9", charged_cents: 546, refunded_cents: 546 },
      { ...row, kind: "delivery_tip", id: "3", title: null, charged_cents: 340 },
      { ...row, kind: "something_new", id: "4", charged_cents: 1 },
    ]);
    expect(extraReceipts(extras).map((r) => [r.title, r.cents, r.note, r.kind])).toEqual([
      ["Bump for Oak chair", 500, "", "order"],
      ["Extra delivery pay for Oak chair", null, " · Refunded", "order"],
      ["Delivery tip for a Declutter item", 340, "", "tip"],
    ]);
    expect(extras[1].to).toBe("/declutter?tab=buying&order=o9");
  });

  it("the Spent read fetches what came back and both screens pass it on", async () => {
    const { readFileSync } = await import("node:fs");
    const { blankComments } = await import("@/test/helpers/blankNonCode");
    const spendSrc = blankComments(readFileSync("src/lib/declutter/purchaseSpend.ts", "utf8"));
    expect(spendSrc).toContain("fetchMyRefundedCents(");
    expect(spendSrc).toContain("return [...purchaseRows(orders, titles, paid, back, extras.gifts), ...extraRows(extras)];");
    expect(spendSrc).toContain("if (ids.length === 0) return extraRows(extras);");
    const rec = blankComments(readFileSync("src/pages/profile/Receipts.tsx", "utf8"));
    expect(rec).toContain("queryFn: () => fetchMyRefundedCents(paidIds)");
    expect(rec).toContain("paid.data ?? null, back.data ?? null, extras.data?.gifts));");
    expect(rec).toContain("receipts.push(...extraReceipts(extraPurchases(extras.data?.rows ?? [])));");
    expect(blankComments(readFileSync("src/components/profile/earningsTab/SpentSection.tsx", "utf8"))).toContain("{moneyNote(p.note, lang)}");
  });
});

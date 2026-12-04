/**
 * Fix queue 1203, packet Q4-10 (Declutter: Buy now, cart and checkout), client half. Each test names its finding.
 * The edge half (DEC-134, DEC-468) is q4-10.edge.test.ts; DEC-165's seller half is q4-10-seller.test.tsx; DEC-137's
 * server read is src/test/pglite/declutterRefundedCentsLatePay.pglite.mjs.
 *
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |       {onShop && redeemable && ( |       {false && onShop && redeemable && (
 * @mutate src/components/declutter/BuyingOrders.tsx |   const askRefund = !!onProblem && !open && | const askRefund = false && !!onProblem && !open &&
 * @mutate src/components/declutter/BuyingOrders.tsx |       sellerConfirmed: !!h?.seller_confirmed_at && !h?.confirmed_at, | sellerConfirmed: false,
 * @mutate src/components/declutter/OrderSteps.tsx | ((!!f.gotItOpen \|\| !!f.sellerConfirmed) && !f.pickedUp) | (!!f.gotItOpen && !f.pickedUp)
 * @mutate src/components/declutter/BuyingOrders.tsx | .sort((a, b) => a.r - b.r \|\| b.n - a.n \|\| a.i - b.i) | .sort((a, b) => a.r - b.r \|\| a.i - b.i)
 * @mutate src/components/declutter/BuyingOrders.tsx |   if (!closedAfterPaying && back != null && back > 0 && !trade && !free) { |   if (false) {
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { CreditCard } from "@/pages/profile/giftCards/CreditCard";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { BuyerOrderHead, EndedLine, buyerNextAction, buyerNextStep, buyerOrderFacts, byBucket, finishesByItself, type BuyerOrderView } from "@/components/declutter/BuyingOrders";
import { orderBucket, orderWaitsOnYou, type OrderFacts } from "@/components/declutter/OrderSteps";
import type { CartLine } from "@/lib/declutter/api";

const AI_TELLS = /—|seamless|effortless|elevate|unlock|empower|journey/i;

describe("DEC-138 FTU-0677 DEC-136 DEC-248 DEC-295: the new words, English and Spanish", () => {
  it("DEC-138 FTU-0677 DEC-136 DEC-248 DEC-295: each string says the fix and reads plain", () => {
    // DEC-138 / FTU-0677: a gift is good in Declutter too.
    expect(enAccount["gc.goodToward"]).toBe("Good toward a job or a Declutter buy on Louisiana Helpr.");
    expect(enAccount["gc.intro"]).toMatch(/^Send someone a gift card for a job or a Declutter buy on Louisiana Helpr\. /);
    expect(esAccount["gc.goodToward"]).toMatch(/Declutter/);
    expect(esAccount["gc.intro"]).toMatch(/Declutter/);
    expect(enAccount["gc.shopDeclutter"]).toBe("Shop Declutter");
    expect(esAccount["gc.shopDeclutter"]).toBe("Comprar en Declutter");
    // DEC-136: the bill's first line is the seller's price, never a second "Item" figure under the fee-in price.
    expect(enDeclBuy["dbuy.sum.item"]).toBe("Seller's price");
    expect(enDeclBuy["dbuy.sum.items"]).toBe("Seller's price ({n} items)");
    expect(esDeclPanels["dbuy.sum.item"]).toBe("Precio del vendedor");
    expect(esDeclPanels["dbuy.sum.items"]).toBe("Precio del vendedor ({n} artículos)");
    // DEC-248: the head names the control Details really has.
    expect(enDeclBuy["dbuy.nx.checkIt"]).toBe("You have it. Something wrong? Ask for a refund by {when}. After that the sale is final.");
    expect(enDeclBuy["dbuy.nx.checkIt"]).not.toMatch(/report a problem/);
    expect(esDeclPanels["dbuy.nx.checkIt"]).toMatch(/Pida un reembolso antes de \{when\}/);
    // DEC-295: a first payout to a new bank can take longer than 2 business days; "payout account" is gone.
    expect(enDeclPayout["dpo.st.succeeded"]).toBe("Sent to your bank through Stripe. A first payout can take 7 to 14 days. After that, it usually shows in about 2 business days.");
    expect(enDeclPayout["dpo.st.succeeded"]).not.toMatch(/payout account/);
    expect(esDeclPayout["dpo.st.succeeded"]).toMatch(/7 a 14 días/);
    const all = [enAccount["gc.goodToward"], enAccount["gc.intro"], enAccount["gc.atCheckout"], enDeclBuy["dbuy.sum.item"], enDeclBuy["dbuy.nx.checkIt"],
      enDeclBuy["dbuy.order.somethingWrong"], enDeclBuy["dbuy.nx.sellerSays"], enDeclBuy["dbuy.nx.sellerSaysTap"], enDeclBuy["dbuy.end.paidLate"],
      enDeclBuy["dbuy.end.paidCalledOff"], enDeclPayout["dpo.st.succeeded"]];
    for (const s of all) expect(s).not.toMatch(AI_TELLS);
  });
});

const ME = "user-me";
const gift = (over: Partial<GiftCardRow> = {}): GiftCardRow => ({
  id: "gc-1", donor_id: "donor-1", recipient_id: ME, recipient_email: "me@example.com", amount: 25, status: "sent",
  payment_status: "paid", message: null, category: null, parish: null, claim_token: "tok", job_id: null, expires_at: null,
  created_at: new Date().toISOString(), redeemed_at: null, ...over,
});

describe("DEC-138 FTU-0677: a spendable gift offers Declutter too", () => {
  it("DEC-138 FTU-0677: a gift ready to use shows Shop Declutter next to Use this gift, and says how to use it at checkout", () => {
    const onShop = vi.fn();
    render(<CreditCard credit={gift()} currentUserId={ME} onRedeem={vi.fn()} onShop={onShop} />);
    expect(screen.getByRole("button", { name: "Use this gift" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Shop Declutter" }));
    expect(onShop).toHaveBeenCalledTimes(1);
    expect(screen.getByText("At Declutter checkout, pick Use my gift card.")).toBeInTheDocument();
  });
  it("DEC-138: a gift that can't be spent offers neither", () => {
    render(<CreditCard credit={gift({ payment_status: "refunded" })} currentUserId={ME} onRedeem={vi.fn()} onShop={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Shop Declutter" })).toBeNull();
  });
});

const doneView = (over: Partial<OrderFacts> = {}): BuyerOrderView => ({
  orderId: "o1", bucket: "needs_you", action: null, money: null, next: { who: "info", text: "You have it." },
  facts: { handover: "pickup_home", side: "buyer", booked: true, done: true, checkOpen: true, ...over },
});

describe("DEC-248: the head gives a way to the refund ask it names", () => {
  it("DEC-248: inside the 24 hours, 'Something wrong?' sits on the head and opens Details at the refund ask", () => {
    const onProblem = vi.fn();
    render(<MemoryRouter><BuyerOrderHead view={doneView()} open={false} onOpen={vi.fn()} onClose={vi.fn()} onProblem={onProblem} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Something wrong?" }));
    expect(onProblem).toHaveBeenCalledTimes(1);
  });
  it("DEC-248: not once the 24 hours ended, while a refund is open, or with Details already open", () => {
    const { rerender } = render(<MemoryRouter><BuyerOrderHead view={doneView({ checkOpen: false })} open={false} onOpen={vi.fn()} onClose={vi.fn()} onProblem={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Something wrong?" })).toBeNull();
    rerender(<MemoryRouter><BuyerOrderHead view={doneView()} refundOpen open={false} onOpen={vi.fn()} onClose={vi.fn()} onProblem={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Something wrong?" })).toBeNull();
    rerender(<MemoryRouter><BuyerOrderHead view={doneView()} open onOpen={vi.fn()} onClose={vi.fn()} onProblem={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Something wrong?" })).toBeNull();
  });
});

describe("DEC-165: the buyer's card shows the seller's Picked up / Handed over and when it finishes by itself", () => {
  const order = (handover: string) => ({ handover, status: "paid", lines: [{ price_cents: 3500, source: "buy" as const }] });
  const SLOT = "2026-12-04T21:00:00.000Z";
  const TAPPED = "2026-12-04T21:20:00.000Z";
  const LATER = Date.parse("2026-12-04T21:30:00.000Z");

  it("DEC-165: door pickup, seller tapped Picked up with a photo: not 'Picked up.', I got it is the buyer's move", () => {
    const f = buyerOrderFacts(order("pickup_home"), { slotStart: SLOT,
      handover: { set_out_at: null, picked_up_at: TAPPED, confirmed_at: null, seller_confirmed_at: TAPPED } }, LATER);
    expect(f.pickedUp).toBe(false);
    expect(f.sellerConfirmed).toBe(true);
    expect(orderWaitsOnYou(f)).toBe(true);
    expect(orderBucket(f)).toBe("needs_you");
    expect(buyerNextAction(f)).toBe("I got it");
    const finishes = finishesByItself("pickup_home", SLOT, null, { seller_confirmed_at: TAPPED, confirmed_at: null });
    expect(finishes).toBe("2026-12-05T21:20:00.000Z");
    const step = buyerNextStep(f, null, null, null, null, { chosen: null, by: null }, null, null, finishes);
    expect(step.who).toBe("you");
    expect(step.text).toBe("Tap I got it, or report a problem");
    expect(step.body).toBe("The seller says you have it.");
    expect(step.by).toMatch(/^it finishes by itself Sat, Dec 5, 3:20/);
  });
  it("DEC-165: meetup with no photo (only seller_confirmed_at) and before the I got it hour still asks the buyer", () => {
    const f = buyerOrderFacts(order("meetup"), { slotStart: "2026-12-06T21:00:00.000Z",
      handover: { set_out_at: null, picked_up_at: null, confirmed_at: null, seller_confirmed_at: TAPPED } }, LATER);
    expect(f.gotItOpen).toBe(false);
    expect(buyerNextAction(f)).toBe("I got it");
  });
  it("DEC-165: porch at 'it's out' says when it finishes by itself: 24 hours after the later of the day's end and the photo", () => {
    const f = buyerOrderFacts(order("porch"), { slotStart: "2026-12-04T06:00:00.000Z",
      handover: { set_out_at: "2026-12-04T15:00:00.000Z", picked_up_at: null, confirmed_at: null } }, LATER);
    // Dec 4 ends at midnight Central (06:00Z Dec 5); the photo was earlier, so 06:00Z Dec 6.
    const finishes = finishesByItself("porch", "2026-12-04T06:00:00.000Z", "2026-12-04", { set_out_at: "2026-12-04T15:00:00.000Z" });
    expect(finishes).toBe("2026-12-06T06:00:00.000Z");
    expect(buyerNextStep(f, "today", null, null, null, { chosen: null, by: null }, null, null, finishes).by).toMatch(/^it finishes by itself /);
  });
  it("DEC-165: nothing tapped: no finish time", () => {
    expect(finishesByItself("pickup_home", SLOT, null, { seller_confirmed_at: null })).toBeNull();
    expect(finishesByItself("pickup_home", SLOT, null, { seller_confirmed_at: TAPPED, confirmed_at: TAPPED })).toBeNull();
  });
});

describe("FTU-1777: a new order is first in its group, not under a dozen older ones", () => {
  it("FTU-1777: inside a group the newest order comes first; groups keep their order", () => {
    const o = (orderId: string, checkoutBy: string) => ({ orderId, lines: [{ checkout_by: checkoutBy }] });
    const views = new Map<string, BuyerOrderView>([
      ["old", { ...doneView(), orderId: "old", bucket: "needs_you" }],
      ["new", { ...doneView(), orderId: "new", bucket: "needs_you" }],
      ["done", { ...doneView(), orderId: "done", bucket: "done" }],
    ]);
    const cartOrder = [o("old", "2026-11-20T10:00:00Z"), o("done", "2026-12-03T09:00:00Z"), o("new", "2026-12-03T10:00:00Z")];
    expect(byBucket(cartOrder, views).map((x) => x.orderId)).toEqual(["new", "old", "done"]);
  });
});

describe("DEC-137: an ended line never says 'Nothing was charged' over a charge being refunded", () => {
  const line = (over: Partial<CartLine> = {}): CartLine => ({
    line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s1", price_cents: 3500, status: "missed",
    checkout_by: "2026-12-01T10:00:00Z", order_id: "o1", order_status: "expired", handover: "pickup_home", premium_cents: null,
    total_cents: 3745, porch_ok: false, ...over,
  });
  it("DEC-137: paid after the hold ended: the amount is coming back to the card", () => {
    render(<EndedLine line={line()} back={3745} />);
    expect(screen.getByText(/Paid after the hold ended, so \$37\.45 is coming back to your card\. It shows in 5-10 business days\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Nothing was charged/);
  });
  it("DEC-137: paid after the seller called it off says so", () => {
    render(<EndedLine line={line({ status: "cancelled_by_seller" })} back={3745} />);
    expect(screen.getByText(/The seller called off the sale\. \$37\.45 is coming back to your card\./)).toBeInTheDocument();
  });
  it("DEC-137: never paid: still 'Nothing was charged'", () => {
    render(<EndedLine line={line()} back={null} />);
    expect(screen.getByText(/The time to check out ran out\. Nothing was charged\./)).toBeInTheDocument();
  });
});

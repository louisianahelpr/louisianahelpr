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
 * @mutate src/lib/i18n/enDeclBuy.ts |   "dbuy.cx.statement": " It goes back the way you paid: gift card money to your gift balance, card money to your card in 5-10 business days.", |   "dbuy.cx.statement": " It shows on your statement in 5-10 business days.",
 * @mutate src/lib/i18n/enDeclBuy.ts |   "dbuy.cx.refunded": "Cancelled. {amount} was refunded.", |   "dbuy.cx.refunded": "Cancelled. {amount} was refunded to your card.",
 * @mutate src/lib/i18n/enDeclBuy.ts | so {amount} is coming back to you the way you paid." | so {amount} is coming back to your card. It shows in 5-10 business days."
 * @mutate src/lib/i18n/enDeclDeliver.ts | you paid for delivery is coming back to you the way you paid. | you paid for delivery is coming back to your card.
 * @mutate src/lib/i18n/esDeclDeliver.ts | que pagó por la entrega le vuelven por donde pagó. | que pagó por la entrega vuelven a su tarjeta.
 * @mutate supabase/migrations/20261208001000_declutter_test_accounts_off_real_items.sql |      OR public.is_test_subject(p_buyer) IS DISTINCT FROM public.is_test_subject(o_seller_id) THEN |      THEN
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |                 AND public.is_test_subject(p_buyer) IS DISTINCT FROM public.is_test_subject(i.seller_id)) THEN |                 AND false) THEN
 * @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |   IF public.is_test_subject(v_uid) IS DISTINCT FROM public.is_test_subject(v_ok.o_seller_id) THEN |   IF false THEN
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql |         THEN 'A Helpr picks it up from you and brings it to them. Open Selling to see when.' |         THEN NULL
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | CASE WHEN v_payouts_on THEN '' ELSE ' Add your bank | CASE WHEN true THEN '' ELSE ' Add your bank
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | ELSE '/profile?tab=payment' END, o.buyer_id); | ELSE '/declutter?view=selling' END, o.buyer_id);
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql |   IF NOT public.declutter_names_hidden(o.buyer_id, o.seller_id) THEN |   IF true THEN
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | format('%s paid %s for %s. | format('The buyer paid %s for %s.%s
 * @mutate supabase/functions/_shared/noticeEs.ts | '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada | '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega. Add your bank with Stripe now (unos 5 minutos) para que nada
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | so nothing holds up your payout.' END), | so your money goes out right after the handover.' END),
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql |         THEN 'Once it''s out, post a photo of it from Selling. That photo is how you get paid.' |         THEN NULL
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { CreditCard } from "@/pages/profile/giftCards/CreditCard";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { BuyerOrderHead, EndedLine, buyerNextAction, buyerNextStep, buyerOrderFacts, byBucket, finishesByItself, type BuyerOrderView } from "@/components/declutter/BuyingOrders";
import { orderBucket, orderWaitsOnYou, type OrderFacts } from "@/components/declutter/OrderSteps";
import type { CartLine } from "@/lib/declutter/api";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { enRefundedInFull } from "@/lib/i18n/enDeclPanels";
import { REFUNDED_IN_FULL } from "@/lib/declutter/refundRequests";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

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
  it("DEC-137: paid after the hold ended: the amount is coming back the way they paid", () => {
    render(<EndedLine line={line()} back={3745} />);
    expect(screen.getByText("Paid after the hold ended, so $37.45 is coming back to you the way you paid.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Nothing was charged/);
  });
  it("DEC-137: paid after the seller called it off says so", () => {
    render(<EndedLine line={line({ status: "cancelled_by_seller" })} back={3745} />);
    expect(screen.getByText("The seller called off the sale. $37.45 is coming back to you the way you paid.")).toBeInTheDocument();
  });
  it("DEC-137: never paid: still 'Nothing was charged'", () => {
    render(<EndedLine line={line()} back={null} />);
    expect(screen.getByText(/The time to check out ran out\. Nothing was charged\./)).toBeInTheDocument();
  });
});

describe("FTU-1155: a refund that went back to a gift balance is never called a card refund on a statement", () => {
  const keys = ["dbuy.cx.refundedOn", "dbuy.cx.refunded", "dbuy.cx.paymentOn", "dbuy.cx.payment", "dbuy.rf.returnedOnWay", "dbuy.rf.partGot", "dbuy.rf.partOnWay"] as const;
  it("FTU-1155: the cancelled line and the refund lines say where each kind of money goes, English and Spanish", () => {
    for (const k of keys) {
      expect(enDeclBuy[k], k).not.toMatch(/your card|statement/);
      expect(esDeclPanels[k], k).not.toMatch(/su tarjeta|estado de cuenta/);
    }
    // Review of bd5557d: the full-refund line and the two DEC-137 ended lines were still "to your card".
    for (const k of ["dbuy.end.paidLate", "dbuy.end.paidCalledOff"] as const) {
      expect(enDeclBuy[k], k).not.toMatch(/card|statement|business days/);
      expect(esDeclPanels[k], k).not.toMatch(/tarjeta|estado de cuenta|días hábiles/);
    }
    expect(enDeclBuy["dbuy.end.paidLate"]).toBe("Paid after the hold ended, so {amount} is coming back to you the way you paid.");
    expect(enDeclBuy["dbuy.end.paidCalledOff"]).toBe("The seller called off the sale. {amount} is coming back to you the way you paid.");
    expect(enRefundedInFull["drf.inFull.buyer"]).toBe("Refunded in full. It goes back the way you paid.");
    expect(esDeclRefund["drf.inFull.buyer"]).toBe("Reembolsado completo. Vuelve por donde pagó.");
    expect(REFUNDED_IN_FULL.buyer).not.toMatch(/your card/);
    expect(enDeclBuy["dbuy.cx.statement"]).toBe(" It goes back the way you paid: gift card money to your gift balance, card money to your card in 5-10 business days.");
    expect(esDeclPanels["dbuy.cx.statement"]).toMatch(/saldo de regalo/);
    expect(enDeclRefund["drf.takeBody"]).toBe("{amount} comes back to you the way you paid, and you keep the item. This ends your refund request.");
    expect(esDeclRefund["drf.takeBody"]).not.toMatch(/a su tarjeta/);
    expect(enDeclSell["dpr.dec.refundAmt.buyer"]).toMatch(/goes back the way you paid; a card refund shows/);
    expect(esDeclSell["dpr.dec.refundAmt.buyer"]).toMatch(/Vuelve por donde pagó/);
    for (const k of [...keys, "dbuy.cx.statement"] as const) expect(enDeclBuy[k]).not.toMatch(AI_TELLS);
  });

  it("FTU-1155 (second review): the no-Helpr delivery panel says the delivery money comes back the way you paid", () => {
    expect(enDeclDeliver["dnh.body"]).toMatch(/^The \{delivery\} you paid for delivery is coming back to you the way you paid\. /);
    expect(esDeclDeliver["dnh.body"]).toMatch(/^Los \{delivery\} que pagó por la entrega le vuelven por donde pagó\. /);
    expect(enDeclDeliver["dnh.body"]).not.toMatch(/your card/);
    expect(esDeclDeliver["dnh.body"]).not.toMatch(/su tarjeta/);
  });

  it("FTU-1155: the order card's cancelled step reads the new words", () => {
    const step = buyerNextStep({ handover: "pickup_home", side: "buyer", cancelled: true } as OrderFacts, null);
    expect(step.text).toBe("Cancelled. Your payment was refunded. It goes back the way you paid: gift card money to your gift balance, card money to your card in 5-10 business days.");
  });
});

describe("DEC-127: a test account never holds, takes or trades for a real member's item", () => {
  const defs = effectiveDefs("supabase/migrations");
  const body = (n: string) => blankSqlComments(defs.get(n)?.stmt ?? "");
  it("DEC-127: the lock (Buy now, offers, bundle asks) refuses a test-vs-real pair as item_not_found", () => {
    expect(body("declutter_lock_buyable_item")).toMatch(/OR public\.is_test_subject\(p_buyer\) IS DISTINCT FROM public\.is_test_subject\(o_seller_id\) THEN\s+RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404'/);
  });
  it("DEC-127: declutter_take_item (accepted offers, free claims) refuses it before the item is reserved", () => {
    const b = body("declutter_take_item");
    const guard = b.search(/public\.is_test_subject\(p_buyer\) IS DISTINCT FROM public\.is_test_subject\(i\.seller_id\)\) THEN\s+RAISE EXCEPTION 'item_not_found'/);
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(b.indexOf("SET status = 'reserved'"));
  });
  it("DEC-127: declutter_offer_swap refuses it before any trade row is written", () => {
    const b = body("declutter_offer_swap");
    const guard = b.search(/IF public\.is_test_subject\(v_uid\) IS DISTINCT FROM public\.is_test_subject\(v_ok\.o_seller_id\) THEN\s+RAISE EXCEPTION 'item_not_found'/);
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(b.indexOf("INSERT INTO public.declutter_swap_offers"));
  });
});

describe("DEC-135: the seller's Buyer paid bell says what to do next for every handover", () => {
  const paid = blankSqlComments(effectiveDefs("supabase/migrations").get("declutter_mark_order_paid")?.stmt ?? "");
  const STEPS = [
    "Once it''s out, post a photo of it from Selling. That photo is how you get paid.",
    "They pick a time to meet next, and we''ll tell you when they do.",
    "They pick a pickup time next, and we''ll tell you when they do.",
    "A Helpr picks it up from you and brings it to them. Open Selling to see when.",
    "You deliver it. Open Selling to see the day and time.",
    "Ship it as shown in Selling.",
  ];
  it("DEC-135: the newest declutter_mark_order_paid has one next step per handover, before the Buyer paid notice", () => {
    for (const step of STEPS) {
      const at = paid.indexOf(`'${step}'`);
      expect(at, step).toBeGreaterThan(0);
      expect(at).toBeLessThan(paid.indexOf("'Buyer paid'"));
    }
  });
  it("DEC-135: each new bell reads in Spanish too, and the English reads plain", () => {
    const en = (step: string) => `The buyer paid $30 for "Lamp". ${step.replace(/''/g, "'")} You're paid 24 hours after the handover.`;
    for (const step of STEPS.slice(1)) {
      const es = noticeInSpanish(en(step));
      expect(es, step).toMatch(/^El comprador pagó \$30 por "Lamp"\. .+ Le pagamos 24 horas después de la entrega\.$/);
      expect(en(step)).not.toMatch(AI_TELLS);
    }
    expect(noticeInSpanish(en(`Pickup Thu 12/4, 3–5 PM. Have it ready on the porch. ${STEPS[0]}`))).toMatch(/Cuando lo deje afuera, suba una foto desde Vendiendo\. Esa foto es la que le permite cobrar\./);
  });

  // Review of bd5557d (two merged duplicates): the bell never told a no-bank seller to add a bank, and never named the buyer.
  const BANK = "Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.";
  it("DEC-135 review: a seller with no payouts set up is told to add a bank, and the bell opens the payment tab", () => {
    expect(paid).toMatch(/v_payouts_on := EXISTS \(SELECT 1 FROM public\.profiles sp WHERE sp\.user_id = o\.seller_id AND sp\.stripe_payouts_enabled IS TRUE\);/);
    expect(paid).toContain(`CASE WHEN v_payouts_on THEN '' ELSE ' ${BANK}' END`);
    expect(paid).toContain("CASE WHEN v_payouts_on THEN '/declutter?view=selling' ELSE '/profile?tab=payment' END, o.buyer_id);");
    expect(paid.indexOf("v_payouts_on :=")).toBeLessThan(paid.indexOf("'Buyer paid'"));
    expect(BANK).not.toMatch(AI_TELLS);
    // DEC-135 second review: "24 hours after the handover" then "right after the handover" contradicted itself, and a
    // first payout to a new bank can take 7 to 14 days (DEC-295), so the bank line makes no timing promise.
    expect(paid).not.toContain("right after the handover");
    expect(BANK).not.toMatch(/right after|right away|instantly|same day/i);
  });
  it("DEC-135 review: the bell names the buyer unless a block or a ban hides them, as declutter_take_item does", () => {
    expect(paid).toMatch(/IF NOT public\.declutter_names_hidden\(o\.buyer_id, o\.seller_id\) THEN\s+SELECT public\.member_display_name\(bp\.full_name, NULL\) INTO v_buyer_name FROM public\.profiles bp WHERE bp\.user_id = o\.buyer_id;/);
    expect(paid).toContain("format('%s paid %s for %s. %sYou''re paid 24 hours after the handover.%s', COALESCE(NULLIF(v_buyer_name, ''), 'The buyer'),");
    expect(paid).not.toContain("format('The buyer paid %s for %s.");
  });
  it("DEC-135 review: the named and the add-your-bank bells read whole in Spanish", () => {
    const en = (who: string, step: string, bank: boolean) =>
      `${who} paid $30 for "Lamp". ${step ? `${step.replace(/''/g, "'")} ` : ""}You're paid 24 hours after the handover.${bank ? ` ${BANK}` : ""}`;
    const ENGLISH = /paid|Selling|handover|bank|They pick|Helpr picks|You deliver|Ship it/;
    for (const step of ["", ...STEPS.slice(1)]) {
      for (const bank of [false, true]) {
        const es = noticeInSpanish(en("Nikki B.", step, bank));
        expect(es, `${step} ${bank}`).toMatch(/^Nikki B\. pagó \$30 por "Lamp"\. (.+ )?Le pagamos 24 horas después de la entrega\./);
        expect(es, `${step} ${bank}`).not.toMatch(ENGLISH);
        expect(es.endsWith("Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago."), `${step} ${bank}`).toBe(bank);
        // "The buyer" (a hidden name) still reads as El comprador.
        expect(noticeInSpanish(en("The buyer", step, bank)), `${step} ${bank}`).toMatch(/^El comprador pagó \$30 por "Lamp"\./);
      }
    }
    const porch = noticeInSpanish(en("Nikki B.", `Pickup: Sat, Dec 12 at 9:00 AM. ${STEPS[0]}`, true));
    expect(porch).toMatch(/Esa foto es la que le permite cobrar\. Le pagamos 24 horas después de la entrega\. Agregue su banco/);
  });
});

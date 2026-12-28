/**
 * Shops audit 12-03, lane sho-03 (handover, delivery, payout and cancel words on the order card), rendered.
 *   SHO-270 the 48-hour windows and the left-out photo deadline are dates and times.
 *   SHO-271 a shop that can't tap "Handed over" yet is told from when it can.
 *   SHO-272/280 a Helpr delivery's wait line; a delivery says "Delivered"; a service is "Done".
 *   SHO-276 the cards that mount together share one handover request.
 *   SHO-274 the buyer's pickup card says when the shop is open on the ready day.
 *   SHO-277 a left-out order can't be reported missing before the shop's photo.
 *   SHO-278 a new Shops notice re-reads the orders.
 *   SHO-282 a failed handover read shows Try again, never the wrong buttons.
 *   SHO-283/287 the ready photo picker is the shared HiddenFileInput; the shop sees its photo; the buyer's is uncropped.
 *   SHO-285 the step sits above Message and the review.
 *   SHO-289 the wait and safety lines are body text.
 *   SHO-290 "I got it" marks the review prompt.
 *   SHO-291 an unfilled Helpr delivery says its money is coming back.
 *   SHO-292 "Report it" says it needs a note; a left-out order's example fits it.
 *   SHO-299 the Shops no-show and cancel notices read in Spanish.
 *   SHO-302 the cancel dialog counts the setup fee the card paid.
 *   SHO-304 the refund deadline is a date on its own line.
 * @mutate src/lib/shops/handoverWords.ts | : `the end of ${day}`; | : day;
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const hv = vi.hoisted(() => ({ row: null as null | Record<string, unknown>, fail: false, calls: [] as string[][], confirmPickup: vi.fn() }));
vi.mock("@/lib/shops/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/handover")>()),
  fetchHandovers: async (ids: string[]) => {
    hv.calls.push(ids);
    if (hv.fail) throw new Error("boom");
    return new Map(hv.row ? ids.map((id) => [id, hv.row]) : []);
  },
  readyPhotoUrl: async () => "https://example.test/photo.jpg",
  confirmPickup: hv.confirmPickup,
}));
const orders = vi.hoisted(() => ({ fetchCancelQuote: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const hours = vi.hoisted(() => ({ rows: [] as Array<{ opens: string; closes: string }>, asked: [] as unknown[][] }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  fetchOrderPickupAddress: async () => ({ line1: "1 Oak St", line2: null, city: "Lafayette", state: "LA", postal_code: "70501" }),
  fetchShopHoursOn: async (...args: unknown[]) => { hours.asked.push(args); return hours.rows; },
}));
vi.mock("@/components/shops/ShopReviews", () => ({ ShopOrderReview: () => <button type="button">review</button> }));
vi.mock("@/components/shops/ShopTalk", () => ({ ShopOrderMessageButton: () => <button type="button">message</button> }));
vi.mock("@/components/shops/ShopOrderRefundLine", () => ({ default: () => null }));

import { ShopHandoverActions } from "@/components/shops/ShopHandoverActions";
import { cancelDateLine, ShopOrderCard } from "@/components/shops/ShopOrderCard";
import { BuyerCancelOrder } from "@/components/shops/ShopOrderCancel";
import { orderStatusLabel } from "@/lib/shops/orders";
import { buyerWindowEndsMs, handoverUntil } from "@/lib/shops/handoverWords";
import { fetchHandover } from "@/lib/shops/handoverBatch";
import { refreshShopOrdersOnNotice } from "@/lib/shops/useShopOrdersFollowNotices";
import { reviewPromptWaiting } from "@/lib/declutter/reviewPrompt";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const order = (over: Record<string, unknown> = {}, line: Record<string, unknown> = { kind: "made" }) => ({
  id: "o1", status: "accepted", ready_date: "2026-10-10", captured_at: "2026-10-09T10:00:00Z", handed_over_at: null, closed_at: null,
  preorder_item_id: null, handover_mode: "in_person", fulfillment: "pickup", helpr_unfilled_at: null, payment_plan: "full",
  items_cents: 4000, tax_cents: 0, total_cents: 4000, delivery_cents: 0, cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before",
  buyer_id: "b1", seller_id: "s1", shop_order_lines: [{ id: "l1", title: "Fig candle", quantity: 1, line_cents: 4000, ...line }], ...over,
}) as unknown as ShopOrder;
const row = (over: Record<string, unknown> = {}) => ({ ready_at: null, ready_photo_path: null, confirmed_at: null, confirmed_how: null, problem_at: null, shop_confirmed_at: null, ...over });
const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const show = (o: ShopOrder, side: "buyer" | "shop") => wrap(<ShopHandoverActions order={o} side={side} userId="u1" />);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Sat Oct 10 2026, 10:00 AM in Louisiana: the ready date.
  vi.setSystemTime(new Date("2026-10-10T15:00:00Z"));
  hv.row = null; hv.fail = false; hv.calls = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("SHO-270: the windows are dates", () => {
  it("in person: the buyer's 48 hours end 48 hours after the shop's tap, as a Louisiana date and time", async () => {
    hv.row = row({ ready_at: "2026-10-09T12:00:00Z", shop_confirmed_at: "2026-10-10T12:00:00Z" });
    show(order(), "buyer");
    await vi.waitFor(() => expect(screen.getByTestId("shop-handover-intro").textContent).toContain("If you don't, or something is wrong with it, tell us by Mon, Oct 12 at 7:00 AM. After that the shop is paid."));
    cleanup();
    show(order(), "shop");
    await vi.waitFor(() => expect(screen.getByTestId("shop-handover-wait").textContent)
      .toBe('You marked it handed over. You\'re paid Mon, Oct 12 at 7:00 AM unless the buyer reports a problem (sooner if they tap "I got it").'));
  });

  it("left out: from the later of the photo and the ready day's start; before the photo, the last photo day and the strike", async () => {
    const porch = order({ handover_mode: "porch" });
    // A photo the day before counts from the ready day's start (midnight Oct 10 CDT = 05:00Z).
    expect(buyerWindowEndsMs(porch, row({ ready_at: "2026-10-09T20:00:00Z", ready_photo_path: "p.jpg" }))).toBe(Date.parse("2026-10-12T05:00:00Z"));
    expect(buyerWindowEndsMs(porch, row({ ready_at: "2026-10-10T20:10:00Z", ready_photo_path: "p.jpg" }))).toBe(Date.parse("2026-10-12T20:10:00Z"));
    hv.row = row();
    show(porch, "shop");
    expect((await screen.findByTestId("shop-handover-wait")).textContent)
      .toBe("Leave it out and take the photo on the ready day. With no photo by the end of Tue, Oct 13, the buyer is refunded in full and it counts as a Shops strike.");
    cleanup();
    hv.row = row({ ready_at: "2026-10-10T20:10:00Z", ready_photo_path: "p.jpg" });
    show(porch, "shop");
    await vi.waitFor(() => expect(screen.getByTestId("shop-handover-wait").textContent).toContain("Your photo is in. You're paid Mon, Oct 12 at 3:10 PM"));
  });

  it("a deadline at midnight reads as the end of the day before", () => {
    expect(handoverUntil(Date.parse("2026-10-09T05:00:00Z"))).toBe("the end of Thu, Oct 8");
  });
});

describe("SHO-271 / SHO-272 / SHO-280: the wait line matches the buttons", () => {
  it("the day before the ready date: no Handed over yet, and the line says from when", async () => {
    hv.row = row({ ready_at: "2026-10-10T12:00:00Z" });
    show(order({ ready_date: "2026-10-11" }), "shop");
    expect((await screen.findByTestId("shop-handover-wait")).textContent).toBe('The buyer taps "I got it" when they have it. You can tap "Handed over" from Sun, Oct 11.');
    expect(screen.queryByTestId("shop-handed-over")).toBeNull();
  });

  it("a Helpr delivery: no shop tap, and the line says so", async () => {
    hv.row = row({ ready_at: "2026-10-10T12:00:00Z" });
    show(order({ fulfillment: "helpr_delivers" }), "shop");
    expect((await screen.findByTestId("shop-handover-wait")).textContent).toBe("A Helpr picks it up from you and delivers it. You're paid once the buyer has it.");
  });

  it("a shop delivery says Delivered, and its example is 'It never came'", async () => {
    hv.row = row({ ready_at: "2026-10-10T12:00:00Z" });
    show(order({ fulfillment: "shop_delivers" }), "shop");
    expect((await screen.findByTestId("shop-handed-over")).textContent).toBe("Delivered");
    cleanup();
    show(order({ fulfillment: "shop_delivers" }), "buyer");
    fireEvent.click(await screen.findByRole("button", { name: "I didn't get it" }));
    expect(await screen.findByPlaceholderText("It never came")).toBeTruthy();
  });

  it("the status pill: Done for a service, Delivered for a delivery, Picked up for a pickup", () => {
    const done = { status: "handed_over", close_reason: "handed_over", captured_at: "x" } as const;
    expect(orderStatusLabel({ ...done, shop_order_lines: [{ kind: "service" }] } as never)).toBe("Done");
    expect(orderStatusLabel({ ...done, fulfillment: "shop_delivers" } as never)).toBe("Delivered");
    expect(orderStatusLabel({ ...done, fulfillment: "helpr_delivers", helpr_unfilled_at: null } as never)).toBe("Delivered");
    expect(orderStatusLabel({ ...done, fulfillment: "helpr_delivers", helpr_unfilled_at: "x" } as never)).toBe("Picked up");
    expect(orderStatusLabel({ ...done, fulfillment: "pickup" } as never)).toBe("Picked up");
  });
});

describe("SHO-277 / SHO-292: the buyer's report", () => {
  it("left out: no 'I didn't get it' before the photo; after it, the example fits a left-out order and the note is asked for", async () => {
    hv.row = row();
    show(order({ handover_mode: "porch" }), "buyer");
    expect(await screen.findByRole("button", { name: "I got it" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I didn't get it" })).toBeNull();
    expect(screen.getByTestId("shop-handover-safety").textContent).toBe(
      "Not out yet? The shop has all of Sat, Oct 10 to leave it out and post a photo. If there's no photo by the end of Tue, Oct 13, your card is refunded in full.",
    );
    cleanup();
    hv.row = row({ ready_at: "2026-10-10T14:00:00Z", ready_photo_path: "p.jpg" });
    show(order({ handover_mode: "porch" }), "buyer");
    fireEvent.click(await screen.findByRole("button", { name: "I didn't get it" }));
    expect(await screen.findByPlaceholderText("It wasn't where the shop's photo shows")).toBeTruthy();
    expect(screen.getByTestId("shop-problem-note-hint").textContent).toBe("Tell us what happened so we can send this.");
  });
});

describe("SHO-282 / SHO-276: the handover read", () => {
  it("a failed read shows Try again and no buttons", async () => {
    hv.fail = true;
    show(order(), "shop");
    expect((await screen.findByTestId("shop-handover-failed")).textContent).toContain("We couldn't load this order's handover.");
    expect(screen.queryByTestId("shop-mark-ready")).toBeNull();
  });

  it("cards asking together share one request", async () => {
    hv.row = row();
    const rows = await Promise.all(["a", "b", "c"].map((id) => fetchHandover(id)));
    expect(rows.every((r) => r !== null)).toBe(true);
    expect(hv.calls).toEqual([["a", "b", "c"]]);
  });
});

describe("SHO-283 / SHO-287 / SHO-289: the ready photo and the line sizes", () => {
  it("the shop's picker is the shared sr-only input; its own photo shows; the lines are body text", async () => {
    hv.row = row({ ready_at: "2026-10-10T14:00:00Z", ready_photo_path: "p.jpg" });
    show(order(), "shop");
    expect(await screen.findByTestId("shop-own-ready-photo")).toBeTruthy();
    const input = document.querySelector('input[type="file"]');
    expect(input?.className).toBe("sr-only");
    expect(screen.getByTestId("shop-handover-wait").className).toContain("text-ds-13");
    fireEvent.click(screen.getByTestId("shop-own-ready-photo"));
    expect((await screen.findByTestId("shop-ready-photo")).className).toContain("object-contain");
  });
});

describe("SHO-290: the review prompt", () => {
  it("'I got it' marks the review sheet to open and tells the screen", async () => {
    hv.row = row({ ready_at: "2026-10-10T14:00:00Z" });
    hv.confirmPickup.mockResolvedValue(undefined);
    const onFinished = vi.fn();
    wrap(<ShopHandoverActions order={order({ id: "o-review" })} side="buyer" userId="u1" onFinished={onFinished} />);
    fireEvent.click(await screen.findByRole("button", { name: "I got it" }));
    fireEvent.click(screen.getAllByRole("button", { name: "I got it" }).slice(-1)[0]);
    await vi.waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect(reviewPromptWaiting("shop:o-review")).toBe(true);
  });
});

describe("SHO-278: a Shops notice re-reads the orders", () => {
  it("only a notice that links into Shops", () => {
    const qc = { invalidateQueries: vi.fn() };
    refreshShopOrdersOnNotice(qc as never, { new: { link: "/jobs/1" } } as never);
    expect(qc.invalidateQueries).not.toHaveBeenCalled();
    refreshShopOrdersOnNotice(qc as never, { new: { link: "/shops/orders" } } as never);
    expect(qc.invalidateQueries.mock.calls.map((c) => c[0].queryKey)).toEqual([
      ["shops", "my-orders"], ["shops", "shop-orders"], ["shops", "handover"], ["shops", "payouts"],
    ]);
  });
});

describe("SHO-285 / SHO-291 / SHO-304: the card", () => {
  it("the step sits above Message and the review; the refund deadline is its own dated line", async () => {
    wrap(<ShopOrderCard order={order({ ready_date: "2026-10-20" })} heading="Mae's" side="buyer"><p data-testid="step">step</p></ShopOrderCard>);
    const card = await screen.findByTestId("shop-order-card");
    const html = card.innerHTML;
    expect(html.indexOf('data-testid="step"')).toBeLessThan(html.indexOf("message"));
    expect(screen.getByTestId("shop-order-cancel-line").textContent).toBe("Cancel for a refund until the end of Sun, Oct 18.");
  });

  it("cancelDateLine: each rule, and an ended window", () => {
    const o = order({ ready_date: "2026-10-20" });
    expect(cancelDateLine({ ...o, cancel_policy: "until_handover", ready_tap_cancel: "never_shortens" })).toBe("Cancel for a refund until the end of Mon, Oct 19.");
    expect(cancelDateLine({ ...o, cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" }))
      .toBe("Cancel for a refund until the end of Mon, Oct 19, or until the shop marks it ready if that's sooner.");
    expect(cancelDateLine({ ...o, cancel_policy: "until_handover", ready_tap_cancel: "from_day_before" }))
      .toBe("Cancel for a refund until the end of Mon, Oct 19. If the shop marks it ready on Mon, Oct 19, the refund time ends then.");
    expect(cancelDateLine(order())).toBe("The cancel-for-a-refund time is over. It ran until the end of Thu, Oct 8.");
    expect(cancelDateLine({ ...o, handed_over_at: "x" })).toBeNull();
  });

  it("an unfilled Helpr delivery says its delivery money is coming back", async () => {
    wrap(<ShopOrderCard order={order({ status: "declined", fulfillment: "helpr_delivers", helpr_unfilled_at: "2026-10-09T00:00:00Z", delivery_cents: 800 })} heading="Mae's" side="buyer" />);
    expect((await screen.findByTestId("shop-order-card")).textContent).toContain("+ Helpr delivery $8.00 (coming back to your card: no Helpr took it)");
  });
});

describe("SHO-274: the shop's hours on the pickup card", () => {
  it("the ready day's hours, or a line to message the shop", async () => {
    hours.rows = [{ opens: "09:00", closes: "17:00" }];
    wrap(<ShopOrderCard order={order({ shop_id: "shop1", ready_date: "2026-10-16" })} heading="Mae's" side="buyer" />);
    expect((await screen.findByTestId("shop-order-pickup-hours")).textContent).toBe("Open Fri, October 16: 9 AM to 5 PM.");
    expect(hours.asked).toContainEqual(["shop1", 5, "o1"]); // SELL-05: with the order, for a shop the buyer can't see any more
    cleanup();
    hours.rows = [];
    wrap(<ShopOrderCard order={order({ shop_id: "shop1", ready_date: "2026-10-16" })} heading="Mae's" side="buyer" />);
    expect((await screen.findByTestId("shop-order-pickup-hours")).textContent).toBe("No hours listed. Message the shop to pick a time.");
  });
});

describe("SHO-302: the cancel dialog counts the setup fee", () => {
  it("paid = the order total plus the setup fee the card carried, and the fee is named", async () => {
    orders.fetchCancelQuote.mockResolvedValue({ can_cancel: true, free: true, paid_cents: 2570, refund_cents: 2462, free_until: "2026-10-19T05:00:00Z" });
    hv.row = row();
    wrap(<BuyerCancelOrder order={order({ total_cents: 2570, setup_fee_cents: 200, setup_fee_state: "claimed", ready_date: "2026-10-20" })} />);
    fireEvent.click(await screen.findByTestId("shop-buyer-cancel"));
    expect(await screen.findByText(
      "You can still cancel for a refund. You paid $27.70 and get $24.62 back. A small card processing cost and the one-time account setup fee ($2.00, charged once per account) aren't refunded. The shop is told not to make it. This refund is open until the end of Sun, Oct 18.",
    )).toBeTruthy();
  });
});

describe("SHO-299 / SHO-286 / SHO-292: server notices in Spanish", () => {
  it("the no-show, cancel, payout and admin alert words have their Spanish", () => {
    expect(noticeInSpanish("Missed pickup")).toBe("No vino a recoger");
    expect(noticeInSpanish("The buyer cancelled the order for December 10 after your refund time, so you are paid for it ($20.00)."))
      .toBe("El comprador canceló el pedido del 10 de diciembre después de su tiempo de devolución, así que se le paga ($20.00).");
    expect(noticeInSpanish('$18.00 for your Shops order for December 10 ("Fig candle") is on its way to your bank. Most banks show it in 2 to 5 business days.'))
      .toMatch(/^Los \$18\.00 de su pedido de Tiendas del 10 de diciembre \("Fig candle"\)/);
    expect(noticeInSpanish("Shops service problem reported")).toBe("Problema de servicio reportado en Tiendas");
  });
});

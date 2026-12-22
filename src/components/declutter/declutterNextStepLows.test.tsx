/**
 * Auditor 3's next-step Lows (audit 11-01, ~/.lh-shots/audit-1101-a3.md), each on the shared NextStep line:
 * - A3-24: the seller's sale waiting for payment says "Waiting on the buyer to pay · by <hold end>".
 * - A3-25: the free giver's "Next: pick who gets it · <n> asked".
 * - A3-27: the order chat shows the order card's step and its one button, which opens that card (?order=).
 * - A3-28: each bank payout in Payout history says its next step (payoutNextStep, PayoutHistory.tsx).
 * (A3-26, the Wanted poster's step, is 0d275553a6 on the follow train: declutterWantedForm.test.tsx.)
 *
 * @mutate src/components/declutter/DeclutterSalesWaiting.tsx | t("dsl.sw.paid.line", { by: orderWhen(l.checkout_by) }) | t("dsl.sw.paid.line", { by: "soon" })
 * @mutate src/lib/i18n/enDeclSellTabs.ts |   "dsl.sw.paid.line": "If they don't pay by {by}, it | "dsl.sw.paid.line": "If they don't pay by later, it
 * @mutate src/lib/declutter/timeLeft.ts |   return t("dp.byTime", { time: sameDay | return ((o: { time: string }) => o.time)({ time: sameDay
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | text: t("free.pickWho"), by: t("free.nAsked", { n: rows.length }) | text: t("free.pickWho")
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | {(t.side === "buyer" \|\| t.side === "seller") && <Suspense | {false && <Suspense
 * @mutate src/components/declutter/OrderTalkStep.tsx |   return `/declutter?tab=${side === "buyer" ? "buying" : "selling"}&order=${orderId}`; |   return `/declutter?tab=${side === "buyer" ? "buying" : "selling"}`;
 * @mutate src/components/declutter/OrderTalkStep.tsx | step={step} action={null} />; | step={step} action={step.who === "you" ? "See the order" : null} />;
 * @mutate src/components/declutter/OrderTalkStep.tsx |       { ...chatTimeWords(times.data?.[0], kind, b), buyer: other.first, photoDay: |       { chosen: null, by: null, photoDay:
 * @mutate src/pages/profile/PayoutHistory.tsx | action: { label: "Payout settings", to: "/profile?tab=payment" } | action: null
 * @mutate src/pages/profile/PayoutHistory.tsx |       return { step: { who: "them", text: "Waiting on the bank", by: `arrives about ${payoutDay(p.arrival_date)}` }, action: null }; |       return null;
 */
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";

const state = vi.hoisted(() => ({
  cart: [] as unknown[],
  asks: [] as unknown[],
  bookings: [] as unknown[],
  handover: { order_id: "o1", status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null } as unknown,
  talk: null as unknown,
  times: [] as unknown[],
}));

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, loading: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("./DeclutterHandoverTalk", () => ({ NoWayWorks: () => null }));
vi.mock("./SellerTalks", () => ({ SellerTalks: () => null }));
// VD2 #17 (12-12): the seller's order chat reads the buyer's town (declutter_order_buyer_town RPC). Unmocked, that read
// hit the prod-network guard, whose afterEach throw skipped cleanup, so later tests read the last chat's line (shard 9).
vi.mock("./OrderTalkBuyerTown", () => ({ OrderTalkBuyerTown: () => null }));
vi.mock("./useOpenProblems", () => ({ useOpenProblems: () => new Map() }));
vi.mock("./useMarkTalkRead", () => ({ useMarkTalkRead: () => {} }));
vi.mock("./useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: "u2", name: "Dana R", avatarUrl: null, first: "Dana", who: "Dana" }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyCart: () => Promise.resolve(state.cart),
  fetchFreeRequestsForItem: () => Promise.resolve(state.asks),
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyBookings: () => Promise.resolve(state.bookings),
  fetchMyHandover: () => Promise.resolve(state.handover),
}));
vi.mock("@/lib/declutter/orderTalk", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/orderTalk")>()),
  fetchOrderTalk: () => Promise.resolve(state.talk),
  fetchMyOrderTalks: () => Promise.resolve([]),
}));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()),
  fetchOrderPickupTimes: () => Promise.resolve(state.times),
}));
vi.mock("./BuyingOrders", () => ({
  useBuyingTracker: () => ({
    views: new Map([["33333333-3333-4333-8333-333333333333", { orderId: "33333333-3333-4333-8333-333333333333", next: { who: "you", text: "Pick a pickup time" }, action: "Pick a pickup time" }]]),
  }),
}));

import { SalesWaiting } from "./DeclutterSalesWaiting";
import { FreeRequestsForGiver } from "./DeclutterFreeClaim";
import { OrderTalkFromLink } from "./DeclutterOrderTalk";
import { pickupWhenWords } from "@/lib/declutter/orderPickupTimes";
import { byClock, orderWhen } from "@/lib/declutter/timeLeft";
import { payoutNextStep } from "@/pages/profile/PayoutHistory";
import { nextStepWords } from "@/components/ui/NextStep";
import type { DeclutterItem } from "@/lib/declutter/api";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

let where = "";
function Where() {
  const l = useLocation();
  where = l.pathname + l.search;
  return null;
}
function show(ui: React.ReactNode, at = "/declutter") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>{ui}<Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const LINE = { line_id: "l1", item_id: "i1", item_title: "Oak chair", price_cents: 2500, my_side: "seller", status: "in_cart", seller_id: "u1" };

beforeEach(() => {
  state.cart = [];
  state.asks = [];
  state.bookings = [];
  state.times = [];
  state.talk = null;
  where = "";
});

describe("A3-24: the seller's sale waiting for payment", () => {
  it("says who it waits on and the hold's end as a clock time", async () => {
    // The clock is local noon: from 23:35 local a hold 25 min out ends tomorrow and reads as a day, not "by <time>"
    // (red on CI, which runs in UTC, from 23:35Z: run 41547173551 shard 5). Only Date is faked; timers stay real.
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(noon);
    onTestFinished(() => { vi.useRealTimers(); });
    const end = new Date(Date.now() + 25 * 60_000).toISOString();
    state.cart = [{ ...LINE, checkout_by: end }];
    show(<SalesWaiting />);
    const region = await screen.findByRole("region", { name: "Waiting for the buyer to pay" });
    const line = region.querySelector("[data-next-step]");
    expect(line?.getAttribute("data-next-step")).toBe("them");
    // DEC-151: one sentence, the end in the buyer's own format (orderWhen, Central).
    // FTUD-121: it leads with "by itself", and Cancel is a quiet link (cancelling costs a strike and the photos).
    expect(line?.textContent).toBe(`If they don't pay by ${orderWhen(end)}, it goes back on sale by itself. You don't need to do anything.`);
    expect(within(region).getByRole("button", { name: "Cancel sale" })).toBeInTheDocument();
  });

  it("byClock names the day when the hold ends on another day, and says when it is up", () => {
    const now = new Date(2026, 10, 1, 23, 50).getTime();
    expect(byClock(new Date(2026, 10, 2, 9, 5).toISOString(), now)).toBe("by Mon 9:05 AM");
    expect(byClock(new Date(2026, 10, 1, 23, 55).toISOString(), now)).toBe("by 11:55 PM");
    expect(byClock(new Date(2026, 10, 1, 23, 0).toISOString(), now)).toBe("time is up");
  });
});

describe("A3-25: the free giver's Pick who gets it", () => {
  it("counts who asked", async () => {
    state.asks = [
      { request_id: "r1", display_name: "Ann G.", pickup_at: null, review_count: 0, avg_rating: null },
      { request_id: "r2", display_name: "Bo T.", pickup_at: null, review_count: 0, avg_rating: null },
    ];
    show(<FreeRequestsForGiver item={{ id: "i9" } as DeclutterItem} />);
    await screen.findByText("Ann G.");
    const line = document.querySelector('[data-free-requests] [data-next-step="you"]');
    expect(line?.textContent).toBe("Next: pick who gets it · 2 asked");
  });
});

/**
 * A pickup booked for today. The card and this line take the slot's LOUISIANA day (FTU-0832): the old device-local
 * "today at 00:30" was the previous Central evening on CI (UTC), so from 00:00 Central the line said "Your pickup day
 * has passed." (run 48939656658, 2026-12-12). The clock is pinned to a fixed Central morning, Wed 2026-03-04 9 AM CST,
 * and the slot is that same Central day, so the test reads the same at every hour. Only Date is faked.
 */
const pinTodaysPickup = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-04T15:00:00Z"));
  onTestFinished(() => { vi.useRealTimers(); });
  return { start: "2026-03-04T18:30:00.000Z", end: "2026-03-04T20:30:00.000Z" }; // 12:30-2:30 PM CST, the same day
};

describe("A3-27: the order chat shows the order card's step", () => {
  const talk = (side: "buyer" | "seller") => ({ side, open: true, open_until: null, messages: [] });

  // Area 08 H4: "See the order" is said once (the chat's link under the line), never also as a button on the line.
  it("seller: put it out and take one photo (the card's words), See the order is said once and opens the card at the order", async () => {
    const id = "22222222-2222-4222-8222-222222222222";
    state.talk = talk("seller");
    state.cart = [{ ...LINE, status: "paid", order_id: id, order_status: "paid", handover: "porch", porch_ok: true }];
    // Booked for today (Q2626: before the slot's day, both the card and this line say the day instead).
    const { start: today } = pinTodaysPickup();
    state.bookings = [{ order_id: id, slot_start: today, slot_end: null, porch_mode: null, porch_until: null, pickup_day: null }];
    state.handover = { order_id: id, status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null };
    show(<OrderTalkFromLink />, `/declutter?tab=selling&order_talk=${id}`);
    const step = await screen.findByText("Next: put it out and take one photo where the buyer will find it");
    const box = step.closest("[data-order-talk-step]") as HTMLElement;
    expect(box.getAttribute("data-order-talk-step")).toBe("you");
    expect(within(box).queryByRole("button", { name: "See the order" })).toBeNull();
    expect(screen.getAllByText("See the order")).toHaveLength(1);
    fireEvent.click(screen.getByRole("link", { name: "See the order" }));
    expect(where).toBe(`/declutter?tab=selling&order=${id}`);
  });

  // Q2626: booked for a time tomorrow, the chat line says the day, as the card does, never "put it out" tonight.
  // @mutate src/components/declutter/OrderTalkStep.tsx | photoDay: kind === "porch" && b ? porchPhotoDay(b) : null | photoDay: null
  it("Q2626: a porch time tomorrow: the seller's chat line names the day", async () => {
    const id = "55555555-5555-4555-8555-555555555555";
    // 6:11 AM on Louisiana's tomorrow (12:11Z: CST; 7:11 in CDT, the same day): porchPhotoDay takes the Louisiana date
    // of slot_start (FTU-0832), so a device-local tomorrow was red on CI (UTC) every evening from 6 PM Central.
    const slotStart = new Date(`${jobLocalDateISO(1)}T12:11:00Z`).toISOString();
    state.talk = talk("seller");
    state.cart = [{ ...LINE, status: "paid", order_id: id, order_status: "paid", handover: "porch", porch_ok: true }];
    state.bookings = [{ order_id: id, slot_start: slotStart, slot_end: null, porch_mode: null, porch_until: null, pickup_day: null }];
    state.handover = { order_id: id, status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null };
    show(<OrderTalkFromLink />, `/declutter?tab=selling&order_talk=${id}`);
    expect(await screen.findByText("Next: put it out tomorrow, then take one photo where the buyer will find it")).toBeInTheDocument();
  });

  it("lead 11-01: the seller's chat line carries the card's chosen pickup time, never a line the card disagrees with", async () => {
    const id = "44444444-4444-4444-8444-444444444444";
    const { start, end } = pinTodaysPickup();
    state.talk = talk("seller");
    state.cart = [{ ...LINE, status: "paid", order_id: id, order_status: "paid", handover: "porch", porch_ok: true }];
    state.bookings = [{ order_id: id, slot_start: start, slot_end: end, porch_mode: null, porch_until: null, pickup_day: null }];
    state.times = [{ id, book_by: null, pickup_slot_start: start, pickup_slot_end: end }];
    state.handover = { order_id: id, status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null };
    show(<OrderTalkFromLink />, `/declutter?tab=selling&order_talk=${id}`);
    const words = pickupWhenWords(start, end, true);
    const box = await waitFor(() => {
      const el = document.querySelector("[data-order-talk-step]") as HTMLElement | null;
      expect(el?.textContent).toContain(`Pickup ${words}`);
      return el!;
    });
    expect(box.textContent).toContain("Next: put it out and post the porch photo");
  });

  // Audit 1110 F405: the seller's chat said "Next: have it ready at the pickup time below" with no pickup time in the
  // sheet (the order times read nothing), while the buyer's chat named the time. The line names the booking's own time.
  it("F405: the seller's door-pickup chat line names the booked time even with no order times read", async () => {
    const id = "55555555-5555-4555-8555-555555555555";
    // An upcoming booking: once its time has passed the line is the late-pickup one (DEC-180), on the card and here.
    const start = new Date(Date.now() + 2 * 3600_000).toISOString();
    state.talk = talk("seller");
    state.cart = [{ ...LINE, status: "paid", order_id: id, order_status: "paid", handover: "pickup_home", porch_ok: false }];
    state.bookings = [{ order_id: id, slot_start: start, slot_end: new Date(Date.parse(start) + 30 * 60_000).toISOString(), porch_mode: null, porch_until: null, pickup_day: null }];
    state.times = [];
    state.handover = { order_id: id, status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null };
    show(<OrderTalkFromLink />, `/declutter?tab=selling&order_talk=${id}`);
    const box = await waitFor(() => {
      const el = document.querySelector("[data-order-talk-step]") as HTMLElement | null;
      expect(el?.textContent).toContain(`Pickup ${pickupWhenWords(start, null, false)}`);
      return el!;
    });
    expect(box.textContent).toContain("Next: have it ready at the door");
    expect(box.textContent).not.toContain("below");
  });

  // FTU-0812 (12-03): the buyer's line had a button with the rule's raw English action name that only opened the card,
  // the same as the chat's "See the order" link under it. Now the line has no button; the link opens the card.
  it("buyer: the Buying card's step, with no second control beside See the order (FTU-0812)", async () => {
    state.talk = talk("buyer");
    const id = "33333333-3333-4333-8333-333333333333";
    show(<OrderTalkFromLink />, `/declutter?tab=buying&order_talk=${id}`);
    const step = await screen.findByText("Next: pick a pickup time");
    const box = step.closest("[data-order-talk-step]") as HTMLElement;
    expect(within(box).queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "See the order" }));
    expect(where).toBe(`/declutter?tab=buying&order=${id}`);
  });
});

describe("A3-28: Payout history says each payout's next step", () => {
  const day = 1792800000;
  it.each([
    ["failed", "Next: check your payout account · we try again once it's right", "Payout settings", "/profile?tab=payment"],
    ["canceled", "This payout was cancelled. We'll help you get it sent.", "Message support", "/support?topic=message"], // Area 04 #36 (2026-11-18): one casing; Q5-145: info step text
  ] as const)("%s: %s, button %s", (status, words, label, to) => {
    const n = payoutNextStep({ status, arrival_date: day });
    expect(n && nextStepWords(n.step)).toBe(words);
    expect(n?.action).toEqual({ label, to });
  });
  it.each(["pending", "in_transit"])("%s: waiting on the bank with the expected day, no button", (status) => {
    const n = payoutNextStep({ status, arrival_date: day });
    expect(n && nextStepWords(n.step)).toMatch(/^Waiting on the bank · arrives about \w{3}, \w{3} \d{1,2}$/);
    expect(n?.action).toBeNull();
  });
  it("paid: nothing to do", () => {
    expect(payoutNextStep({ status: "paid", arrival_date: day })).toBeNull();
  });
});

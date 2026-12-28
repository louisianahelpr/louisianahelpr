/**
 * Buying as an order tracker (owner 2026-10-28: "buyers and sellers need a very organized way to keep track of all
 * their purchases"; BuyingOrders.tsx). The chips and their counts are declutterTabs.test.tsx's; this file checks the
 * order CARD for every handover kind x state the rows can show:
 *   - its facts come from the real rows (booking, handover row, seller-delivery booking, Helpr task), never guessed;
 *   - it shows the shared tracker (<OrderSteps>) at the step those rows say;
 *   - collapsed, it shows at most ONE primary button, and that button is the buyer's next action (none when the order
 *     waits on someone else or the clock); pressing it opens the card at that action;
 *   - a free order never reads like a paid one ("You paid $0", #6).
 *   - A1-B2: "You paid" is the card charge (declutter_my_paid_cents), never the line's total_cents.
 * @mutate src/components/declutter/BuyingOrders.tsx |     const total = paidCents?.get(o.orderId) ?? null; |     const total = o.lines[0]?.total_cents ?? null;
 *
 * @mutate src/components/declutter/BuyingOrders.tsx | booked: !!rows.slotStart, out: !!h?.set_out_at, pickedUp: tookIt, | booked: !!rows.slotStart, out: !!rows.slotStart, pickedUp: tookIt,
 * @mutate src/components/declutter/BuyingOrders.tsx |       return { ...base, booked: !!t?.accepted_at, pickedUp: !!t?.picked_up_at, delivered: !!t?.delivered_at, |       return { ...base, booked: !!t, pickedUp: !!t?.picked_up_at, delivered: !!t?.delivered_at,
 * LEAD-GOTIT30H: a Helpr delivery held 24 hours undelivered puts "I got it" on the card (Needs you), as its line says.
 * @mutate src/components/declutter/OrderSteps.tsx |      return buyer && (!!f.delivered \|\| !!f.inHandLong); |      return buyer && !!f.delivered;
 * @mutate src/components/declutter/BuyingOrders.tsx |         inHandLong: !t?.delivered_at && heldPastADay(t?.picked_up_at, now) }; |         inHandLong: false };
 * @mutate src/lib/declutter/stillInHand.ts |   return !!pickedUpAt && now - new Date(pickedUpAt).getTime() >= STILL_IN_HAND_MS; |   return !!pickedUpAt && now - new Date(pickedUpAt).getTime() >= 0;
 * @mutate src/components/declutter/BuyingOrders.tsx |   if (!orderWaitsOnYou(f)) return null; |   if (f.done) return null;
 * AUD31-3: a seller delivery with no time set, or a move the seller asked, is the buyer's move (Needs you).
 * @mutate src/components/declutter/OrderSteps.tsx |      return buyer && (!!f.delivered \|\| (!f.delivered && (!!f.needsTime \|\| !!f.moveAsked \|\| !!f.late))); |      return buyer && (!!f.delivered \|\| (!f.delivered && !!f.late));
 * @mutate src/components/declutter/BuyingOrders.tsx |         needsTime: sd?.status === "needs_time", moveAsked: | needsTime: false, moveAsked:
 * @mutate src/components/declutter/BuyingOrders.tsx | moveAsked: !!sd?.proposed_start && sd.proposed_by === "seller", | moveAsked: !!sd?.proposed_start,
 * AUD31-2: a seller delivery past its time and never marked delivered is late, under Needs you.
 * @mutate src/components/declutter/OrderSteps.tsx | !!f.needsTime \|\| !!f.moveAsked \|\| !!f.late))); | !!f.needsTime \|\| !!f.moveAsked)));
 * @mutate src/components/declutter/BuyingOrders.tsx |       if (at === 1 && f.late) return | if (at === 1 && false) return
 * BUY-7 (buying audit 10-30 #7): from an hour before a door pickup or meetup, "I got it" is the card's action (Needs you).
 * @mutate src/components/declutter/OrderSteps.tsx |      return buyer && (!f.booked \|\| ((!!f.gotItOpen \|\| !!f.sellerConfirmed) && !f.pickedUp)); |      return buyer && !f.booked;
 * @mutate src/components/declutter/BuyingOrders.tsx |   if (f.handover === "meetup") return f.booked ? "I got it" : "Book a time to meet"; |   if (f.handover === "meetup") return "Book a time to meet";
 * @mutate src/components/declutter/OrderSteps.tsx |   return Number.isFinite(t) && now >= t - GOT_IT_OPENS_MINUTES_BEFORE * 60_000; |   return Number.isFinite(t) && now >= t;
 * @mutate src/components/declutter/BuyingOrders.tsx |       money: facts.free ? t("dbuy.order.free") : null, |       money: null,
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const body = !view \|\| open; |   const body = true;
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {!view && !cancelled && (order.handover === "porch" \|\| order.handover === "pickup_home" \|\| order.handover === "meetup") && ( |       {!cancelled && (order.handover === "porch" \|\| order.handover === "pickup_home" \|\| order.handover === "meetup") && (
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";

const NOW = Date.now();
const iso = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();

const state = {
  cart: [] as Record<string, unknown>[],
  /** A1-B2: declutter_my_paid_cents, the card charge per order (sale + a setup fee that stood); absent = no answer. */
  paid: {} as Record<string, number>,
  bookings: [] as Record<string, unknown>[],
  handovers: {} as Record<string, Record<string, unknown>>,
  sd: {} as Record<string, Record<string, unknown>>,
  tasks: {} as Record<string, Record<string, unknown>>,
  raiseReads: [] as string[],
  /** Audit 1b D2-2: open problems (declutter_problems, status open). */
  problems: [] as Record<string, unknown>[],
  /** NIGHT-BUYINGopenpr-2: declutter_order_problem per order (the other side's words included). */
  problem: {} as Record<string, Record<string, unknown>>,
  /** declutter_orders.book_by / pickup_slot_start / pickup_slot_end per order (fetchOrderPickupTimes); absent = no row. */
  times: {} as Record<string, { book_by?: string | null; pickup_slot_start?: string | null; pickup_slot_end?: string | null }>,
  /** Q2630: declutter_my_refunded_cents per order; absent = nothing came back. */
  refunded: {} as Record<string, number>,
};

vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/lib/declutter/api", () => ({ fetchMyCart: async () => state.cart, fetchMyOffers: async () => [] }));
vi.mock("@/lib/declutter/refundedCents", () => ({
  fetchMyRefundedCents: async (ids: string[]) => new Map(ids.filter((id) => id in state.refunded).map((id) => [id, state.refunded[id]])),
}));
vi.mock("@/lib/declutter/paidCents", () => ({
  fetchMyPaidCents: async (ids: string[]) => new Map(ids.filter((id) => id in state.paid).map((id) => [id, state.paid[id]])),
}));
// A3-18/19 (lead 11-01: ONE source): the order row's book_by and checkout window, from state.times; the real word
// helpers. The client never computes a deadline from paid_at.
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()),
  fetchOrderPickupTimes: async (ids: string[]) => ids.filter((id) => id in state.times).map((id) => ({ id, book_by: null, pickup_slot_start: null, pickup_slot_end: null, ...state.times[id] })),
}));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyBookings: async () => state.bookings,
  fetchMyPayouts: async () => [],
  fetchOpenProblems: async () => state.problems,
  fetchOrderProblem: async (orderId: string) => state.problem[orderId] ?? null,
  fetchOrderPickupWindows: async () => null,
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "paid", side: "buyer", confirmed_at: null, set_out_at: null,
    set_out_photo_path: null, picked_up_at: null, ...state.handovers[orderId] }),
  handoverPhotoUrl: async (path: string) => `https://signed.test/${path}`,
  fetchItemAddress: async () => ({ pickup_address: "1234 Example St, Baton Rouge", pickup_lat: 30.45, pickup_lng: -91.15 }),
  bookPickup: async () => ({ result: "booked" }),
  confirmHandover: async () => ({ result: "handed_over" }),
  sellerPickedUp: async () => ({ result: "handed_over" }),
  setPorchTime: async () => undefined,
  porchPhoto: async () => ({ result: "set_out" }),
  porchNote: async () => null,
  uploadHandoverPhoto: async () => "x.jpg",
  reportNoShow: async () => ({ result: "rebook_offered" }),
  reportProblem: async () => "p1",
}));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDelivery")>()),
  fetchSellerDeliveryBooking: async (orderId: string) => ({ order_id: orderId, side: "buyer", order_status: "paid", status: "held", slot_start: null,
    slot_end: null, delivered_at: null, ...state.sd[orderId] }),
}));
vi.mock("@/lib/helprTasks/api", () => ({
  // FTU-1262 (fix queue 12-03 Q1-07): the Helpr's own delivery strike count (helpr_my_delivery_strikes).
  fetchMyDeliveryStrikes: async () => 0,
  fetchTaskView: async (taskId: string) => ({ task_id: taskId, accepted_at: null, picked_up_at: null, delivered_at: null, ...state.tasks[taskId] }),
}));
// A2-7: the list starts each Helpr delivery's raise read (the panel itself is OrderDeliveryPanel's, stubbed here).
vi.mock("@/lib/declutter/deliveryRaise", () => ({
  fetchDeliveryRaiseStatus: async (orderId: string) => { state.raiseReads.push(orderId); return null; },
  startDeliveryRaise: vi.fn(),
}));
vi.mock("@/lib/declutter/meetup", () => ({ fetchOrderMeetup: async () => null, meetupHere: async () => "here", meetupMapUrl: () => "", chooseMeetupSpot: async () => undefined }));
vi.mock("./useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: "u2", name: "Dana R", avatarUrl: null, first: "Dana", who: "Dana" }) }));
vi.mock("./DeclutterReviewForm", () => ({ DeclutterReviewForm: () => <p>Review form</p> }));
vi.mock("./DeclutterDeliveryViews", () => ({
  OrderDeliveryPanel: ({ taskId, tipOnly, askGot }: { taskId: string; tipOnly?: boolean; askGot?: boolean }) =>
    <p>{tipOnly ? "Tip panel" : "Delivery card"} {taskId}{askGot ? " (asking: Do you have it?)" : ""}</p>,
}));
vi.mock("./SellerDeliveryOrder", () => ({ SellerDeliveryOrderPanel: ({ orderId, askFor }: { orderId: string; askFor?: { what: string } | null }) =>
  <p>Seller delivery {orderId}{askFor ? ` (asking: ${askFor.what})` : ""}</p> }));
// #15: a porch card's Details reads its pickup place (OrderPorchPlace).
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchOrderPorchPlace: async () => null }));
vi.mock("./DeclutterAddHelpr", () => ({ AddHelprPanel: () => null }));
vi.mock("./DeclutterRefundRequest", () => ({ DeclutterRefundPanel: () => null }));

import { fetchMyCart, type CartLine } from "@/lib/declutter/api";
import { MemoryRouter } from "react-router-dom";
import { PaidOrdersSection } from "./DeclutterHandoverViews";
import { buyerNextAction, buyerOrderFacts, useBuyingTracker } from "./BuyingOrders";
import { orderBucket, orderStepAt } from "./OrderSteps";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

/** BuyingDash's own wiring: the tracker's views on the buyer's paid orders. */
function Harness() {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const t = useBuyingTracker();
  if (!cart.data) return null;
  return <PaidOrdersSection cart={cart.data.filter((l) => l.my_side === "buyer")} views={t.views} />;
}
function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><Harness /></QueryClientProvider></MemoryRouter>);
}

const line = (id: string, over: Record<string, unknown> = {}) => ({
  line_id: `l-${id}`, item_id: `i-${id}`, item_title: `Item ${id}`, my_side: "buyer", seller_id: "s1", price_cents: 4000, status: "paid",
  checkout_by: iso(-30), order_id: id, order_status: "paid", handover: "pickup_home", premium_cents: 230, total_cents: 4230, porch_ok: true, ...over,
});

type Case = { id: string; line: Record<string, unknown>; slot?: string; handover?: Record<string, unknown>; sd?: Record<string, unknown>; task?: Record<string, unknown>;
  step: number; bucket: string; action: string | null };

/** Every handover kind through its states, as the rows fill in. */
const CASES: Case[] = [
  { id: "porch0", line: { handover: "porch" }, step: 0, bucket: "needs_you", action: "Pick a pickup time" },
  { id: "porch1", line: { handover: "porch" }, slot: iso(24), step: 1, bucket: "upcoming", action: null },
  { id: "porch2", line: { handover: "porch" }, slot: iso(2), handover: { set_out_at: iso(-1) }, step: 2, bucket: "needs_you", action: "I got it" },
  { id: "porch3", line: { handover: "porch" }, slot: iso(-1), handover: { set_out_at: iso(-3), picked_up_at: iso(-1) }, step: 3, bucket: "waiting", action: null },
  { id: "home0", line: {}, step: 0, bucket: "needs_you", action: "Book a pickup time" },
  { id: "home1", line: {}, slot: iso(5), step: 1, bucket: "upcoming", action: null },
  { id: "home2", line: {}, slot: iso(-1), handover: { confirmed_at: iso(-0.5) }, step: 2, bucket: "waiting", action: null },
  { id: "meet0", line: { handover: "meetup" }, step: 0, bucket: "needs_you", action: "Book a time to meet" },
  { id: "meet1", line: { handover: "meetup" }, slot: iso(5), step: 1, bucket: "upcoming", action: null },
  // BUY-7: within the hour before (and after) the booked time, "I got it" is on the card.
  { id: "home1near", line: {}, slot: iso(0.5), step: 1, bucket: "needs_you", action: "I got it" },
  { id: "meet1near", line: { handover: "meetup" }, slot: iso(0.75), step: 1, bucket: "needs_you", action: "I got it" },
  { id: "meet1late", line: { handover: "meetup" }, slot: iso(-0.5), step: 1, bucket: "needs_you", action: "I got it" },
  { id: "home1early", line: {}, slot: iso(1.25), step: 1, bucket: "upcoming", action: null },
  // AUD31-3: no time set yet: only the buyer can pick one (Needs you); a move the seller asked: only the buyer accepts.
  { id: "sd0", line: { handover: "seller_delivery" }, sd: { status: "needs_time" }, step: 0, bucket: "needs_you", action: "Pick a time" },
  { id: "sd1move", line: { handover: "seller_delivery" }, sd: { status: "booked", slot_start: iso(26), proposed_start: iso(30), proposed_by: "seller" }, step: 1, bucket: "needs_you", action: "Accept the new time" },
  // AUD31-2: past the window and never marked delivered: late, Needs you, "It wasn't delivered" first.
  { id: "sd1late", line: { handover: "seller_delivery" }, sd: { status: "booked", slot_start: iso(-3), not_delivered_from: iso(-1) }, step: 1, bucket: "needs_you", action: "It wasn't delivered" },
  { id: "sd1soon", line: { handover: "seller_delivery" }, sd: { status: "booked", slot_start: iso(-0.5), not_delivered_from: iso(1) }, step: 1, bucket: "upcoming", action: null },
  { id: "sd1mine", line: { handover: "seller_delivery" }, sd: { status: "booked", slot_start: iso(26), proposed_start: iso(30), proposed_by: "buyer" }, step: 1, bucket: "upcoming", action: null },
  { id: "sd1", line: { handover: "seller_delivery" }, sd: { status: "booked", slot_start: iso(26) }, step: 1, bucket: "upcoming", action: null },
  { id: "sd2", line: { handover: "seller_delivery" }, sd: { status: "booked", slot_start: iso(-2), delivered_at: iso(-1) }, step: 2, bucket: "needs_you", action: "I got it" },
  { id: "hd0", line: { handover: "delivery", delivery_task_id: "t-hd0" }, step: 0, bucket: "waiting", action: null },
  { id: "hd1", line: { handover: "delivery", delivery_task_id: "t-hd1" }, task: { accepted_at: iso(-2) }, step: 1, bucket: "upcoming", action: null },
  { id: "hd2", line: { handover: "delivery", delivery_task_id: "t-hd2" }, task: { accepted_at: iso(-2), picked_up_at: iso(-1) }, step: 2, bucket: "waiting", action: null },
  // LEAD-GOTIT30H: 24 hours after pickup with no drop-off, the card's line says tap "I got it"; the button is on the card.
  { id: "hd2held", line: { handover: "delivery", delivery_task_id: "t-hd2held" }, task: { accepted_at: iso(-26), picked_up_at: iso(-25) }, step: 2, bucket: "needs_you", action: "I got it" },
  { id: "hd2day", line: { handover: "delivery", delivery_task_id: "t-hd2day" }, task: { accepted_at: iso(-24), picked_up_at: iso(-23.5) }, step: 2, bucket: "waiting", action: null },
  { id: "hd3", line: { handover: "delivery", delivery_task_id: "t-hd3" }, task: { accepted_at: iso(-3), picked_up_at: iso(-2), delivered_at: iso(-1) }, step: 3, bucket: "needs_you", action: "I got it" },
  { id: "done", line: { order_status: "handed_over", handover: "porch" }, step: 3, bucket: "done", action: null },
  { id: "refunded", line: { order_status: "refunded" }, step: 0, bucket: "cancelled", action: null },
  { id: "free", line: { handover: "porch", price_cents: 0, premium_cents: 0, total_cents: 0 }, step: 0, bucket: "needs_you", action: "Pick a pickup time" },
];

function load(cases: Case[]) {
  state.cart = cases.map((c) => line(c.id, c.line));
  state.paid = Object.fromEntries(state.cart.map((l) => [l.order_id as string, l.total_cents as number]));
  state.bookings = cases.filter((c) => c.slot).map((c) => ({ order_id: c.id, slot_start: c.slot, slot_end: c.slot, porch_mode: null, porch_until: null }));
  state.handovers = Object.fromEntries(cases.filter((c) => c.handover).map((c) => [c.id, c.handover!]));
  state.sd = Object.fromEntries(cases.filter((c) => c.sd).map((c) => [c.id, c.sd!]));
  state.tasks = Object.fromEntries(cases.filter((c) => c.task).map((c) => [`t-${c.id}`, c.task!]));
  state.times = {};
  state.refunded = {};
}

const card = (id: string) => screen.getByText(`Item ${id}`).closest("article") as HTMLElement;

/**
 * Owner 11-11 (F363, option b): the tracker files an order under Needs you exactly when the Home To-do list has a
 * Buying row for it (a paid order waiting on its handover; a Helpr delivery is the Helpr's); what the facts rule calls
 * Needs you otherwise goes to Done (handed over, no problem) or Waiting.
 */
function shownBucket(c: Case): string {
  const l = line(c.id, c.line) as unknown as CartLine;
  if (l.status === "paid" && l.order_status === "paid" && l.handover !== "delivery") return "needs_you";
  if (c.bucket !== "needs_you") return c.bucket;
  return l.order_status === "handed_over" && !state.problems.some((p) => p.order_id === c.id) ? "done" : "waiting";
}

describe("Buying tracker: every order card shows its steps and its ONE next action", () => {
  beforeEach(() => load([]));

  it("the facts come from the rows, so every handover x state lands on its step, its chip and its action", () => {
    let n = 0;
    for (const c of CASES) {
      const l = line(c.id, c.line) as unknown as CartLine;
      const f = buyerOrderFacts({ handover: l.handover, status: l.order_status, lines: [l] }, {
        slotStart: c.slot ?? null,
        handover: c.handover ? { set_out_at: null, picked_up_at: null, confirmed_at: null, ...c.handover } as never : null,
        sellerDelivery: c.sd ? { slot_start: null, delivered_at: null, ...c.sd } as never : null,
        task: c.task ? { accepted_at: null, picked_up_at: null, delivered_at: null, ...c.task } as never : null,
      });
      expect([c.id, orderStepAt(f), orderBucket(f), buyerNextAction(f)]).toEqual([c.id, c.step, c.bucket, c.action]);
      n++;
    }
    expect(n).toBeGreaterThan(15);
  });

  // Audit DB-6 (2026-10-30): Buying showed history above action (cart order). Needs you first, Done and Cancelled last.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const shown = views ? byBucket(chosen, views) : liveSalesFirst(chosen); |   const shown = liveSalesFirst(chosen);
  // @mutate src/components/declutter/BuyingOrders.tsx |   return orders.map((o, i) => ({ o, i, r: rank(o), n: newest(o) })).sort((a, b) => a.r - b.r \|\| b.n - a.n \|\| a.i - b.i).map((x) => x.o); |   return orders.map((o, i) => ({ o, i, r: rank(o), n: newest(o) })).sort((a, b) => a.i - b.i).map((x) => x.o);
  it("DB-6: orders run Needs you, Waiting, Upcoming, Done, Cancelled, whatever the cart order", async () => {
    const pick = (ids: string[]) => ids.map((id) => CASES.find((c) => c.id === id)!);
    load(pick(["refunded", "done", "home1", "porch3", "porch0"]));
    show();
    const order = () => Array.from(document.querySelectorAll("article")).map((a) => /Item ([a-z0-9]+)/.exec(a.textContent ?? "")?.[1]);
    // Owner 11-11 (option b): the three paid pickups are all Home To-do rows, so all Needs you, in cart order.
    await waitFor(() => expect(order()).toEqual(["home1", "porch3", "porch0", "done", "refunded"]));
    expect(order().length).toBeGreaterThan(4);
  });

  // Since 11-11 every order above that is still open is a "Needs you", so the seller's own order (open, then handed over,
  // then refunded) gave the same list and the buckets proved nothing. Here an open order that only waits comes first.
  it("DB-6: an open order that needs the buyer stands above one that only waits", async () => {
    load([
      { id: "driving", line: { handover: "delivery", delivery_task_id: "t-driving" }, task: { accepted_at: iso(-2), picked_up_at: iso(-1), helpr_first_name: "Hank" }, step: 2, bucket: "waiting", action: null },
      CASES.find((c) => c.id === "porch0")!,
    ]);
    show();
    const order = () => Array.from(document.querySelectorAll("article")).map((a) => /Item ([a-z0-9]+)/.exec(a.textContent ?? "")?.[1]);
    await waitFor(() => expect(order()).toEqual(["porch0", "driving"]));
  });

  // Q2630 (audit 1102c R5): a refunded order read as one still in progress: the step bar stopped at "Paid" and the line
  // gave no amount. It now has no step bar and says what came back and when.
  // @mutate src/components/declutter/BuyingOrders.tsx |       {!view.facts.cancelled && <OrderSteps facts={view.facts} refundOpen={refundOpen} refundOffered={refundOffered} />} |       {<OrderSteps facts={view.facts} refundOpen={refundOpen} refundOffered={refundOffered} />}
  // @mutate src/components/declutter/BuyingOrders.tsx |       next: facts.cancelled ? cancelledStep(back, o.lines[0]?.closed_at ?? null) : noShow ?? buyerNextStep( |       next: noShow ?? buyerNextStep(
  // @mutate src/components/declutter/BuyingOrders.tsx | return { who: "info", text: `${day ? t("dbuy.cx.paymentOn", { day }) : t("dbuy.cx.payment")}${when}` }; | return { who: "info", text: "Cancelled and refunded to your card." };
  it("Q2630: a refunded order has no step bar and says the amount refunded and the day", async () => {
    const closed = new Date(NOW - 5 * 3_600_000);
    load([{ id: "refunded", line: { order_status: "refunded", closed_at: closed.toISOString() }, step: 0, bucket: "cancelled", action: null },
      { id: "home1", line: {}, slot: iso(5), step: 1, bucket: "upcoming", action: null }]);
    state.refunded = { refunded: 4270 };
    show();
    const day = closed.toLocaleDateString([], { month: "short", day: "numeric" });
    await waitFor(() => expect(card("refunded")).toHaveTextContent(`Cancelled. $42.70 was refunded on ${day}. It goes back the way you paid: gift card money to your gift balance, card money to your card in 5-10 business days.`));
    expect(within(card("refunded")).queryAllByRole("list", { name: /^Step/ })).toHaveLength(0);
    expect(within(card("home1")).getAllByRole("list", { name: /^Step/ }).length).toBeGreaterThan(0);
  });

  // Audit 11-10 F370: with no refund figure the row read "Cancelled and refunded to your card." (no date, no timing).
  it("F370: a cancelled order with no refund figure still names the day and when the money shows up", async () => {
    const closed = new Date(NOW - 5 * 3_600_000);
    load([{ id: "refunded", line: { order_status: "refunded", closed_at: closed.toISOString() }, step: 0, bucket: "cancelled", action: null }]);
    state.refunded = {};
    show();
    const day = closed.toLocaleDateString([], { month: "short", day: "numeric" });
    await waitFor(() => expect(card("refunded")).toHaveTextContent(`Cancelled on ${day}. Your payment was refunded. It goes back the way you paid: gift card money to your gift balance, card money to your card in 5-10 business days.`));
    expect(card("refunded")).not.toHaveTextContent("Cancelled and refunded to your card.");
  });

  // T13, BUY-37: past 24 hours the closed card's head stopped being true; the new line was only inside Details.
  it("BUY-37: the closed card says on its way until 24 hours after pickup, then the still-in-hand line", async () => {
    const hd = (id: string, hours: number): Case => ({ id, line: { handover: "delivery", delivery_task_id: `t-${id}` }, task: { accepted_at: iso(-hours - 1), picked_up_at: iso(-hours), helpr_first_name: "Hank" }, step: 2, bucket: "waiting", action: null });
    load([hd("fresh", 23), hd("late", 25)]);
    show();
    await waitFor(() => expect(card("fresh")).toHaveTextContent("Picked up. On its way to you."));
    await waitFor(() => expect(card("late")).toHaveTextContent(/Hank picked it up .* and hasn't marked it delivered\./));
    expect(card("late")).not.toHaveTextContent("On its way");
  });

  // AUD31-7: the headline comes from the task once it ended without a delivery; a live one keeps its step line.
  // @mutate src/components/declutter/BuyingOrders.tsx |       if (taskStatus === "unfilled") return info(t("dbuy.nx.dUnfilled")); |
  // @mutate src/components/declutter/BuyingOrders.tsx |       if (taskStatus && !LIVE_TASK.has(taskStatus)) return info(t("dbuy.nx.dClosed")); |
  // @mutate src/components/declutter/BuyingOrders.tsx |         o.handover === "delivery" ? task?.status ?? null : null, |         null,
  it("AUD31-2: a seller delivery past its time says it is late, not booked", async () => {
    load([CASES.find((c) => c.id === "sd1late")!]);
    show();
    await waitFor(() => expect(card("sd1late")).toHaveTextContent(/Late: it was due .* and the seller hasn't marked it delivered\./));
    expect(card("sd1late")).not.toHaveTextContent("Delivery booked");
  });

  it("AUD31-7: a delivery nobody took, or one closed, never says Finding a Helpr; an open one still does", async () => {
    const hd = (id: string, status: string): Case => ({ id, line: { handover: "delivery", delivery_task_id: `t-${id}` }, task: { status }, step: 0, bucket: "waiting", action: null });
    load([hd("unfilled", "unfilled"), hd("closed", "cancelled"), hd("open", "open")]);
    show();
    await waitFor(() => expect(card("unfilled")).toHaveTextContent("No Helpr took this delivery. What you paid for delivery was refunded."));
    await waitFor(() => expect(card("closed")).toHaveTextContent("This delivery was closed."));
    await waitFor(() => expect(card("open")).toHaveTextContent("Finding a Helpr to bring it."));
    expect(card("unfilled")).not.toHaveTextContent("Finding a Helpr");
    expect(card("closed")).not.toHaveTextContent("Finding a Helpr");
  });

  it("collapsed, each card has the tracker at its step and at most one primary button: its next action", async () => {
    load(CASES);
    show();
    // Wait until every row has answered: the last fact-bearing card reaches its step.
    await waitFor(() => expect(card("hd3").querySelector("[data-order-step]")?.getAttribute("data-order-step")).toBe("3"), { timeout: 8000 });
    await waitFor(() => expect(card("porch2").querySelector("[data-order-step]")?.getAttribute("data-order-step")).toBe("2"), { timeout: 8000 });
    await waitFor(() => expect(card("sd2").querySelector("[data-order-step]")?.getAttribute("data-order-step")).toBe("2"), { timeout: 8000 });
    let checked = 0;
    for (const c of CASES) {
      const el = card(c.id);
      // Q2630: a refunded (cancelled) order has no step bar; every other card shows its step.
      expect(el.querySelector("[data-order-step]")?.getAttribute("data-order-step") ?? null, c.id).toBe(c.bucket === "cancelled" ? null : String(c.step));
      expect(el.querySelector("[data-buyer-order]")?.getAttribute("data-buyer-order"), c.id).toBe(shownBucket(c));
      const primaries = Array.from(el.querySelectorAll(".btn-grad-primary")).map((b) => b.textContent);
      expect(primaries, c.id).toEqual(c.action ? [c.action] : []);
      // The rest of the card waits under Details.
      expect(el.querySelector("[data-order-body]"), c.id).toBeNull();
      expect(within(el).getByRole("button", { name: /^(Pickup|Order) details$/ })).toHaveAttribute("aria-expanded", "false");
      checked++;
    }
    expect(checked).toBe(CASES.length);
  });

  // @mutate src/components/declutter/BuyingOrders.tsx |   useQueries({ queries: helpr.map((o) => deliveryRaiseQuery(o.orderId)) });\n |
  it("A2-7: with the list (Details still closed), each Helpr delivery's raise read is already out; no other order's", async () => {
    state.raiseReads = [];
    load(CASES);
    show();
    await waitFor(() => expect([...state.raiseReads].sort()).toEqual(CASES.filter((c) => c.line.handover === "delivery").map((c) => c.id).sort()));
    expect(card("hd0").querySelector("[data-order-body]")).toBeNull();
  });

  it("#6: a free order says Free, never You paid $0; a paid one says what was paid", async () => {
    load(CASES.filter((c) => c.id === "free" || c.id === "home0"));
    show();
    await screen.findByText("Item free");
    expect(card("free")).toHaveTextContent("Free.");
    expect(card("free").textContent).not.toMatch(/You paid|\$0/);
    expect(card("free").querySelector('[aria-label^="Step 1 of 4: Spoken for"]')).not.toBeNull();
    // Audit 12-1 #151: the paid figure is in the head once, never repeated as "You paid $X." under the status.
    // @mutate src/components/declutter/BuyingOrders.tsx |       money: facts.free ? t("dbuy.order.free") : null, |       money: facts.free ? t("dbuy.order.free") : total != null ? t("dbuy.order.paid", { amount: formatPrice(total) }) : null,
    await waitFor(() => expect(card("home0").textContent).toContain("$42.30"));
    expect(card("home0").textContent?.match(/\$42\.30/g)).toHaveLength(1);
    expect(card("home0").textContent).not.toMatch(/You paid/);
  });

  // A1-B2 (Declutter audit, prod 2026-10-29): Stripe charged $34.20 (sale + the $2 setup fee) and the card said
  // "You paid $32.20", the line's total_cents. The figure is the card charge, declutter_my_paid_cents.
  it("A1-B2: You paid is the card charge, setup fee included, never the sale total; no answer, no figure", async () => {
    load(CASES.filter((c) => c.id === "home0" || c.id === "home1"));
    state.paid = { home0: 4430 };
    show();
    await screen.findByText("Item home0");
    await waitFor(() => expect(card("home0").textContent).toContain("$44.30"));
    expect(card("home0").textContent).not.toContain("$42.30");
    expect(card("home1").textContent).not.toMatch(/You paid/);
  });

  // Audit 2026-10-28 A3-1: after "I got it" the Helpr can still be tipped, without opening Details.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {done && order.side === "buyer" && order.handover === "delivery" |       {body && done && order.side === "buyer" && order.handover === "delivery"
  it("a handed-over Helpr delivery shows the tip on the collapsed card (A3-1)", async () => {
    load([{ id: "hd4", line: { handover: "delivery", delivery_task_id: "t-hd4", order_status: "handed_over" }, step: 3, bucket: "done", action: null }]);
    show();
    expect(await screen.findByText("Tip panel t-hd4")).toBeInTheDocument();
    const el = card("hd4");
    expect(el.querySelector("[data-order-body]")).toBeNull();
    expect(within(el).queryByText(/Delivery card/)).toBeNull();
  });

  // Next-step line (owner 11-01 12:02 PM: "there isn't clear instructions for them on what next"). Every buyer card
  // whose order waits on the buyer says "Next: <step>" in the shared NextStep line, above its one button; every
  // other card says who it waits on or where it stands, never "Next:". The late seller delivery is the one Needs-you
  // card whose line says why (its button, "It wasn't delivered", is the step).
  // @mutate src/components/declutter/BuyingOrders.tsx |       return at === 0 ? you(t("dbuy.act.pickPorch"), by) |       return at === 0 ? info(t("dbuy.act.pickPorch"))
  // @mutate src/components/declutter/BuyingOrders.tsx |       if (at === 0) return you(t("dbuy.act.bookPickup"), by); |       if (at === 0) return info(t("dbuy.act.bookPickup"));
  // @mutate src/components/declutter/BuyingOrders.tsx |       return you(t("dbuy.nx.tapGotIt"));\n    case "ship": { |       return info(t("dbuy.nx.delivered"));\n    case "ship": {
  // @mutate src/components/declutter/BuyingOrders.tsx | value={standing ? { who: "info", text: standing } : view.next} | value={{ who: "info", text: view.next.text }}
  it("Next-step line: every card that waits on the buyer says 'Next: …'; the rest never do", async () => {
    load(CASES);
    show();
    await waitFor(() => expect(card("hd3").querySelector("[data-next-step]")).not.toBeNull());
    await waitFor(() => expect(card("hd2held").querySelector("[data-next-step]")?.getAttribute("data-next-step")).toBe("you"));
    let yours = 0;
    for (const c of CASES) {
      const line = card(c.id).querySelector("[data-next-step]");
      expect(line, c.id).not.toBeNull();
      const mine = c.bucket === "needs_you" && c.id !== "sd1late";
      if (mine) expect(line!.getAttribute("data-next-step"), c.id).toBe("you");
      else expect(line!.getAttribute("data-next-step"), c.id).not.toBe("you");
      if (mine) { yours++; expect(line!.textContent, c.id).toMatch(/^Next: [a-z]/); }
      else expect(line!.textContent, c.id).not.toMatch(/^Next:/);
    }
    expect(yours).toBeGreaterThan(10);
    expect(card("home0").querySelector("[data-next-step]")!.textContent).toBe("Next: book a pickup time");
    expect(card("porch0").querySelector("[data-next-step]")!.textContent).toBe("Next: pick a pickup time");
    expect(card("hd3").querySelector("[data-next-step]")!.textContent).toBe("Next: tap I got it once you have it");
    expect(card("hd0").querySelector("[data-next-step]")!.textContent).toBe("Finding a Helpr to bring it.");
  });

  // The book-by deadline (owner 11-01: the next-step line carries the deadline when there is one). A porch, door or
  // meetup pickup with no booked time is closed and refunded at the order's book_by (the server's paid + 7 days, pinned
  // to declutter_handover_sweep), so its "Next:" line ends "· by <book_by>". A booked order never says "by".
  // @mutate src/components/declutter/BuyingOrders.tsx |       if (at === 0) return you(t("dbuy.act.bookPickup"), by); |       if (at === 0) return you(t("dbuy.act.bookPickup"));
  // @mutate src/components/declutter/BuyingOrders.tsx |       return at === 0 ? you(t("dbuy.act.pickPorch"), by) |       return at === 0 ? you(t("dbuy.act.pickPorch"), null)
  // @mutate src/components/declutter/BuyingOrders.tsx |       if (at === 0) return you(t("dbuy.nx.bookMeet"), by); |       if (at === 0) return you(t("dbuy.nx.bookMeet"));
  // @mutate src/lib/declutter/orderPickupTimes.ts |   return { chosen, by: !booked && t.book_by ? bookByWords(t.book_by) : null }; |   return { chosen, by: null };
  // DEC-164 (Q4-18): the line under it says what missing the deadline means.
  it("book-by deadline: an unbooked pickup says 'Next: book a pickup time · by <book_by>'; booked ones never do", async () => {
    const unbooked = CASES.filter((c) => c.id === "home0" || c.id === "porch0" || c.id === "meet0");
    expect(unbooked.length).toBe(3);
    const booked = CASES.filter((c) => c.slot && (c.line?.handover ?? "pickup_home") !== "delivery" && c.line?.handover !== "seller_delivery");
    expect(booked.length).toBeGreaterThan(0);
    load([...unbooked, ...booked]);
    // The server's value (Sun Nov 8 2026, 3:00 PM Chicago = 21:00Z), said as it is: no client arithmetic.
    for (const c of [...unbooked, ...booked]) state.times[c.id] = { book_by: "2026-11-08T21:00:00.000Z" };
    show();
    await waitFor(() => expect(card("home0").querySelector("[data-next-step]")!.textContent).toBe("Next: book a pickup time · by Sun 11/8, 3:00 PMIf no time is booked by then, the order is cancelled, you get the item price back, and it counts as a strike."));
    expect(card("porch0").querySelector("[data-next-step]")!.textContent).toBe("Next: pick a pickup time · by Sun 11/8, 3:00 PMIf no time is booked by then, the order is cancelled, you get the item price back, and it counts as a strike.");
    expect(card("meet0").querySelector("[data-next-step]")!.textContent).toBe("Next: book a time to meet at the safe spot · by Sun 11/8, 3:00 PMIf no time is booked by then, the order is cancelled, you get the item price back, and it counts as a strike.");
    for (const c of booked) expect(card(c.id).querySelector("[data-next-step]")!.textContent, c.id).not.toMatch(/ · by /);
  });

  // A1-C2: a porch pickup is a DAY; its booking's slot_start is only that day's start, so the card never shows a time.
  // @mutate src/components/declutter/BuyingOrders.tsx |     const when = o.handover === "porch" && bookingRow?.pickup_day ? porchDayLower(bookingRow.pickup_day) |     const when = false ? "" 
  // B112 (B110 leftover 1) / A3-19: a porch order paid with a window picked at checkout says the WINDOW, never the
  // 30-minute booking made from its start (declutter_mark_order_paid books slot_start + 30 min).
  // @mutate src/components/declutter/BuyingOrders.tsx |         : at === 1 && chosen ? info(t("dbuy.nx.porchChosen", { chosen })) |         : false ? info("")
  // @mutate src/lib/declutter/orderPickupTimes.ts |     ? `${clock(a)}–${clock(b)} ${ampm(b)}` |     ? `${clock(a)}–${clock(new Date(a.getTime() + 1_800_000))} ${ampm(b)}`
  it("porch window: a porch order booked at checkout reads 'Pickup Mon 11/2, 3–5 PM · porch', never the 30-minute booking", async () => {
    // 3 PM to 5 PM Chicago (CST, UTC-6) on Mon Nov 2 2037: still to come, since a window that is over says so (DBU-02).
    const start = "2037-11-02T21:00:00.000Z", end = "2037-11-02T23:00:00.000Z";
    load([{ id: "pw1", line: { handover: "porch" }, slot: start, step: 1, bucket: "upcoming", action: null }]);
    state.times = { pw1: { pickup_slot_start: start, pickup_slot_end: end } };
    show();
    expect(await screen.findByText("Pickup Mon 11/2, 3–5 PM · porch. Wait for the porch photo before you go.")).toBeInTheDocument();
    expect(card("pw1").textContent).not.toMatch(/3:00 PM|3:30/);
  });

  it("a porch pickup day reads as the day ('for tomorrow'), never a clock time", async () => {
    load([{ id: "pd1", line: { handover: "porch" }, slot: iso(24), step: 1, bucket: "upcoming", action: null }]);
    // Louisiana's tomorrow: porchDayWords says "tomorrow" by Louisiana's calendar whatever the device's zone (FTU-0832);
    // a device-local fixture day was red on CI (UTC) every evening from 6 PM Central.
    const tomorrow = jobLocalDateISO(1, new Date(NOW));
    state.bookings = state.bookings.map((b) => ({ ...b, pickup_day: tomorrow }));
    show();
    expect(await screen.findByText("The seller puts it out for tomorrow and posts a photo.")).toBeInTheDocument();
    expect(card("pd1").textContent).not.toMatch(/\d:\d\d/);
  });

  it("the next action opens the card at that action, and the head button gives way to the real control", async () => {
    load(CASES.filter((c) => c.id === "home0"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Book a pickup time" }));
    const el = card("home0");
    expect(el.querySelector("[data-order-body]")).not.toBeNull();
    expect(within(el).queryByRole("button", { name: "Book a pickup time" })).toBeNull();
    // The fixture's pickup-times read answers null (reads not deployed), so the free time picker is the way to book.
    // Deep audit 11-22 #48: Book rides with the picker and shows once that read has answered (never under "No pickup
    // times are open"), so it is awaited, not read on the same tick as the click.
    expect(await within(el).findByRole("button", { name: "Book" })).toBeInTheDocument();
    expect(within(el).getByRole("button", { name: "Hide details" })).toHaveAttribute("aria-expanded", "true");
    // One tracker on the card: the head's, never the old pickup bar beside it.
    expect(el.querySelectorAll('ol[aria-label^="Step "]').length).toBe(1);
  });

  // Audit 1b D2-2 (1b-problem-after-375): after "Report a problem" the collapsed porch card still said "Pick the day
  // you'll come for it" with "Pick a pickup time" as its next action. Now it says the problem is open and asks nothing.
  // @mutate src/components/declutter/BuyingOrders.tsx |       problem: problems.has(o.orderId), |       problem: false,
  // @mutate src/components/declutter/BuyingOrders.tsx |   if (f.problem) return f.problemAwaitsYou ? you(t("dbuy.nx.addSide")) : info(t("dbuy.nx.onHold")); |
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {problem && view && <ProblemOpenNote problem={problem} side={order.side} answered={!!handoverRow.data?.no_show_reported_at} delivery={order.handover === "seller_delivery"} otherSideAdded={otherSideAdded} />} |
  it("an open problem: the collapsed card says so, with no next action and no booking (D2-2)", async () => {
    load(CASES.filter((c) => c.id === "porch0" || c.id === "home0"));
    state.problems = [{ id: "p1", order_id: "porch0", reporter_side: "buyer", reason: "not_as_described" }];
    show();
    await waitFor(() => expect(within(card("porch0")).getByText("Problem reported. We're looking at it.")).toBeInTheDocument());
    const el = card("porch0");
    expect(within(el).getByText("On hold until the problem is decided.")).toBeInTheDocument();
    expect(within(el).getByText(/Not as described, reported by you\./)).toBeInTheDocument();
    expect(within(el).queryByRole("button", { name: "Pick a pickup time" })).toBeNull();
    expect(el.textContent).not.toContain("Pick the day you'll come for it");
    // The other order is untouched.
    expect(within(card("home0")).getByRole("button", { name: "Book a pickup time" })).toBeInTheDocument();
    state.problems = [];
  });

  // NIGHT-BUYINGopenpr-2: a handed-over order the seller reported was filed under Done with nothing asked; the
  // buyer's "Add your side" waited unseen under Details. Answered, it waits on Louisiana Helpr.
  // @mutate src/components/declutter/BuyingOrders.tsx |       problemAwaitsYou: problemAwaitsBuyer( |       problemAwaitsYou: false && problemAwaitsBuyer(
  // @mutate src/components/declutter/BuyingOrders.tsx |   return !!p && p.status === "open" && p.reporter_side !== "buyer" && !p.other_side_note; |   return !!p && p.status === "open" && !p.other_side_note;
  // @mutate src/components/declutter/BuyingOrders.tsx |   if (f.problem && f.problemAwaitsYou && !f.cancelled) return "Add your side"; |
  // Owner 11-11 (F363, option b): Needs you is exactly the Home To-do list's Buying rows, and that list has no row for a
  // handed-over order's report, so "rep" is filed under Waiting; its card still leads with "Add your side".
  // Owner 11-11 (F363 side effect b): the seller's open report, the buyer's side still missing, puts the order under
  // Needs you (it was Waiting under option b); once answered, or when the buyer reported it, it is Waiting.
  it("openpr-2: a handed-over order with the seller's open report shows Add your side under Needs you, then Waiting once answered", async () => {
    load([
      { id: "rep", line: { order_status: "handed_over", handover: "porch" }, step: 3, bucket: "needs_you", action: "Add your side" },
      { id: "mine", line: { order_status: "handed_over", handover: "porch" }, step: 3, bucket: "waiting", action: null },
      { id: "ans", line: { order_status: "handed_over" }, step: 3, bucket: "waiting", action: null },
    ]);
    state.problems = ["rep", "mine", "ans"].map((id) => ({ id: `p-${id}`, order_id: id, reporter_side: id === "mine" ? "buyer" : "seller", reason: "no_show" }));
    const base = { reason: "no_show", note: "They never came.", photo_paths: [], status: "open", created_at: iso(-1) };
    state.problem = {
      rep: { ...base, id: "p-rep", reporter_side: "seller", other_side_note: null },
      mine: { ...base, id: "p-mine", reporter_side: "buyer", other_side_note: null },
      ans: { ...base, id: "p-ans", reporter_side: "seller", other_side_note: "I was there at 3." },
    };
    show();
    await waitFor(() => expect(within(card("rep")).getByRole("button", { name: "Add your side" })).toBeInTheDocument());
    expect(card("rep").querySelector("[data-buyer-order]")?.getAttribute("data-buyer-order")).toBe("needs_you");
    for (const id of ["mine", "ans"]) {
      expect(card(id).querySelector("[data-buyer-order]")?.getAttribute("data-buyer-order")).toBe("waiting");
      expect(within(card(id)).queryByRole("button", { name: "Add your side" })).toBeNull();
    }
    state.problems = [];
    state.problem = {};
  });

  // Audit 1c D3-3 (1c-b3-buying-p1-375): two days before the booked pickup the buyer's card said "A Helpr is on the way
  // to pick it up". It now names the Helpr and the booked pickup time, as the seller's card already did.
  // @mutate src/components/declutter/BuyingOrders.tsx |       if (at === 1) return them(when ? t("dbuy.nx.dPicksAt", { name: helprName ?? t("dbuy.nx.yourHelpr"), when }) : t("dbuy.nx.dPicks", { name: helprName ?? t("dbuy.nx.yourHelpr") })); |       if (at === 1) return them("A Helpr is on the way to pick it up.");
  // @mutate src/components/declutter/BuyingOrders.tsx |       : o.handover === "delivery" ? task?.pickup_slot_start ?? null : slot; |       : slot;
  it("D3-3: a taken Helpr delivery names the Helpr and the booked pickup time, never 'on the way'", async () => {
    const pickup = iso(48);
    load([{ id: "hd1", line: { handover: "delivery", delivery_task_id: "t-hd1" }, task: { accepted_at: iso(-2), pickup_slot_start: pickup, helpr_first_name: "Hallie" }, step: 1, bucket: "upcoming", action: null }]);
    show();
    const words = new Date(pickup).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); // order times read in Louisiana time (orderWhen)
    expect(await screen.findByText(`Hallie picks it up from the seller ${words}.`)).toBeInTheDocument();
    expect(card("hd1").textContent).not.toMatch(/on the way/i);
  });

  // Audit 1c D3-7 (1c-b4-gotit-press1-1440): the first tap on a delivered card's "I got it" only opened Details; a
  // second "I got it" inside opened "Do you have it?". One tap now opens Details AND the confirm sheet.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |           setAskFor(what ? (a) => ({ what, n: (a?.n ?? 0) + 1 }) : null); |           setAskFor(null);
  // @mutate src/components/declutter/BuyingOrders.tsx | onClick={action === SEE_OFFER ? onOpen : onAction} data-next-action=""> | onClick={onOpen} data-next-action="">
  it("D3-7: one tap on a delivered Helpr order's 'I got it' asks 'Do you have it?' at once; Details alone does not", async () => {
    load(CASES.filter((c) => c.id === "hd3" || c.id === "hd1"));
    show();
    await waitFor(() => expect(card("hd3").querySelector("[data-order-step]")?.getAttribute("data-order-step")).toBe("3"));
    fireEvent.click(within(card("hd3")).getByRole("button", { name: "I got it" }));
    expect(await within(card("hd3")).findByText("Delivery card t-hd3 (asking: Do you have it?)")).toBeInTheDocument();
    fireEvent.click(within(card("hd1")).getByRole("button", { name: /^(Pickup|Order) details$/ }));
    expect(await within(card("hd1")).findByText("Delivery card t-hd1")).toBeInTheDocument();
  });

  // Deep audit 11-22 #15: a paid pickup's "I got it" took three taps (card, Details' own button, the sheet's). Every
  // case whose card button is "I got it" or "It wasn't delivered" now opens that sheet on the first tap.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   useEffect(() => { if (mayAskGot) setAsking(true); }, [mayAskGot, askGot]); |   useEffect(() => {}, [mayAskGot, askGot]);
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | slotStart={booking.slot_start} askGot={askGot ? askFor?.n ?? 0 : 0} | slotStart={booking.slot_start} askGot={0}
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | trade={trade} askFor={askFor?.what === "notPutOut" ? null : askFor} | trade={trade}
  it("#15: every card 'I got it' / 'It wasn't delivered' opens its sheet on the first tap", async () => {
    const asking = CASES.filter((c) => c.action === "I got it" || c.action === "It wasn't delivered");
    expect(asking.length).toBeGreaterThan(6);
    const kinds = new Set<string>();
    for (const c of asking) {
      load([c]);
      const r = show();
      const button = await within(await waitFor(() => card(c.id))).findByRole("button", { name: c.action! });
      fireEvent.click(button);
      const handover = String(c.line.handover ?? "pickup_home");
      kinds.add(handover);
      if (handover === "delivery") expect(await within(card(c.id)).findByText(/\(asking: Do you have it\?\)/)).toBeInTheDocument();
      else if (handover === "seller_delivery") expect(await within(card(c.id)).findByText(`Seller delivery ${c.id} (asking: ${c.action === "I got it" ? "gotIt" : "notDelivered"})`)).toBeInTheDocument();
      else expect(await screen.findByRole("heading", { name: "Do you have it?" }), c.id).toBeInTheDocument();
      r.unmount();
    }
    expect([...kinds].sort()).toEqual(["delivery", "meetup", "pickup_home", "porch", "seller_delivery"]);
  });
});

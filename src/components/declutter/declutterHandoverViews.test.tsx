/**
 * The screens of Declutter slice 4 (docs/specs/declutter-auctions.md rows 25-28, 45,
 * 93-99; B49-B58): what each paid-order STATE renders, in plain words, and
 * which call each button makes. The API module is stubbed; the backend proof
 * is src/test/pglite/declutterSlice4.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {order.side === "seller" && !problem && buyerOnWayToday(booking) && ( |           {false && (
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {order.side === "seller" && !problem && buyerOnWayToday(booking) && ( |           {!problem && buyerOnWayToday(booking) && (
 * @mutate src/lib/declutter/pickupDay.ts |   return !!booking?.buyer_on_way_at && ymd(new Date(booking.buyer_on_way_at)) === ymd(now); |   return !!booking?.buyer_on_way_at;
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (Date.now() < new Date(slotStart).getTime() + 15 * 60_000) { | if (false) {
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {booking?.slot_start && <HandoverPanel order={order} userId={userId} slotStart={booking.slot_start} askGot={askGot ? askFor?.n ?? 0 : 0} anyProblem={!!problem} who={who} problemOpen={!!problem && problem.reporter_side !== "system"} onProblem={() => { setAtHandover(true); setProblemOpen(true); }} />} |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |     if (order.handover !== "pickup_home" && order.handover !== "meetup") { |     if (true) {
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |     if (Date.now() < new Date(slotStart).getTime()) { |     if (false) {
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {order.handover === "pickup_home" && !problem && !noShowWaiting && <DoorPickupTips side={order.side} />} |
 * @mutate src/components/declutter/DeclutterBookingPanel.tsx |   if (!booked && order.side === "seller") return frozen ? null : <SellerNoOpenTimes |   if (false) return frozen ? null : <SellerNoOpenTimes
 * @mutate src/components/declutter/paidOrders.ts |     if (l.status !== "paid" \|\| !l.order_id) continue; |     if (!l.order_id) continue;
 * @mutate src/components/declutter/DeclutterOrderBits.tsx |     queries: lines.map((l) => ({ |     queries: lines.slice(0, 1).map((l) => ({
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       ) : order.handover === "delivery" ? ( |       ) : false ? (
 * B134: a shipped order is its own card (never "Pickup at the seller's home" with a pickup booking).
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       ) : order.handover === "ship" ? ( |       ) : false ? (
 * @mutate src/components/declutter/OrderCardHead.tsx |     case "ship": return order.side === "buyer" ? t("dbuy.how.shippedToYou") : t("dbuy.how.youShip"); |     case "ship": return t("ho.title.porch");
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {order.side === "buyer" && order.handover !== "ship" && <Suspense fallback={null}><AddHelprPanel |       {order.side === "buyer" && <Suspense fallback={null}><AddHelprPanel
 */
// @mutate src/components/declutter/DeclutterFoldedTime.tsx |       <DateTimeField id={id} label={fieldLabel} value={value} onChange={setValue} /> |       <input type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} />
// @mutate src/components/declutter/DeclutterPorchHandover.tsx |     out: !!h.data?.set_out_at, |     out: false,
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | day={booking?.pickup_day ?? null}\n          itemsCents={items} | day={booking?.pickup_day ?? null}\n          itemsCents={order.lines[0]?.total_cents ?? 0}
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { describe, expect, it, vi, beforeEach, afterEach, onTestFinished } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = {
  /** A3-78: the refund request on a handed-over card (null: none). */
  refundRequest: null as Record<string, unknown> | null,
  /** F393: the seller's own listings (myItemsQuery), by id and status. */
  mine: [] as { id: string; status: string }[],
  bookings: [] as unknown[],
  payouts: [] as unknown[],
  calls: [] as unknown[][],
  handover: null as Record<string, unknown> | null,
  /** Deep audit #2: the seller's windows for the order (declutter_order_pickup_windows); null = not deployed. */
  windows: null as { windows: { weekday: number; starts: string; ends: string }[]; latestPickupAt: string | null } | null,
  /** Q2425: the spot frozen on a meetup order (declutter_order_meetups). */
  meetup: null as Record<string, unknown> | null,
  /** Hidden switches on for this test (none by default, as before this mock). */
  features: [] as string[],
  /** Porch DAYS the buyer may pick (declutter_porch_days); null = the migration is not live (the time picker). */
  porchDays: null as string[] | null,
  /** A1-B2: declutter_my_paid_cents per order (the card charge); absent = no answer yet. */
  paid: {} as Record<string, number>,
  /** Audit 1b D2-2: the open problems both sides read (declutter_problems, status open). */
  problems: [] as unknown[],
  /** D2-7: whether the server takes problem photos (problemPhotos.ts; off until it does). */
  problemPhotos: false,
  /** DC-16: the seller-delivery booking the card's tracker reads (declutter_seller_delivery_booking); null = none yet. */
  sd: null as Record<string, unknown> | null,
  /** DB-12: the order's newest problem as declutter_order_problem returns it (decision once decided). */
  orderProblem: null as Record<string, unknown> | null,
  /** A3-63: the order row's checkout window (fetchOrderPickupTimes); none by default. */
  pickupTimes: [] as { id: string; book_by: string | null; pickup_slot_start: string | null; pickup_slot_end: string | null }[],
};
// The porch places reads (D-NEW14; proved in porchPlacesUi.test.tsx): none saved.
// Owner 11-11 ~3:25 PM: declutter_my_setup_fee not deployed in these specs (PGRST202): the client's own fee reading.
// FTU-0850: no pickup spot is waiting to be confirmed here (src/test/fixQueue1203/own-3.test.tsx covers one that is).
vi.mock("@/lib/declutter/confirmSpot", async (orig) => ({ ...(await orig<object>()), fetchUnconfirmedSpots: async () => [] }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/lib/declutter/sellerDelivery", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/sellerDelivery")>()),
  fetchSellerDeliveryBooking: async () => state.sd,
}));
vi.mock("@/lib/declutter/problemPhotos", () => ({
  PROBLEM_PHOTO_MAX: 3,
  get PROBLEM_FORM_PHOTOS_READY() { return state.problemPhotos; },
  REFUND_FORM_PHOTOS_READY: false,
}));

vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => state.features.includes(key) }));
// DEC-289 (fix queue 12-03): the pre-handover "You get" reads the seller's open fee debts; none here.
vi.mock("@/components/money/payoutProblems", async (orig) => ({ ...(await orig<object>()), useFeesOwed: () => ({ data: [] }) }));
// Board 141's refund panel has its own test; here a stub says whether the card offers it.
// It renders the problem form the card hands it, so the card's choice to hand one (D2-2) is visible here.
// NIGHT-SELL-soldstates-7: a handed-over card reads the refund request (refundedInFull) on both sides.
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async (orderId: string) => ({ order_id: orderId, side: "seller", handed_over: true, full_refund_cents: 0, request: state.refundRequest }),
}));
vi.mock("./DeclutterRefundRequest", () => ({ DeclutterRefundPanel: () => <div><p>Refund panel</p></div> }));

// The shared day + time pickers are exercised in their own tests; here a plain input stands in, same value shape.
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
// DEC-174: the seller's card fee still owed for a cancelled order (its own proof: src/test/fixQueue1203/q4-18-1208.test.tsx).
vi.mock("@/lib/declutter/orderFeeDebts", () => ({ fetchOrderFeeDebts: async () => new Map<string, number>() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
// Anti-lying #1 (20261028235709): every handover photo carries the device's position (the server checks the place).
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.45, lng: -91.15 }) }));
vi.mock("@/lib/declutter/paidCents", () => ({
  fetchMyPaidCents: async (ids: string[]) => new Map(ids.filter((id) => id in state.paid).map((id) => [id, state.paid[id]])),
}));
// A3-18/19: the order row's pickup times (book_by, the checkout time); none here, so the old words stand.
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()), fetchOrderPickupTimes: async () => state.pickupTimes }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyBookings: async () => state.bookings,
  fetchMyPayouts: async () => state.payouts,
  fetchOpenProblems: async () => state.problems,
  fetchOrderProblem: async () => state.orderProblem,
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "paid", side: "buyer", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null, ...state.handover }),
  handoverPhotoUrl: async (path: string) => `https://signed.test/${path}`,
  fetchOrderPickupWindows: async () => state.windows,
  fetchItemAddress: async (itemId: string) => ({
    pickup_address: itemId === "i2" ? "9 Far Rd, Baton Rouge" : "1234 Example St, Baton Rouge", pickup_lat: 30.45, pickup_lng: -91.15,
  }),
  bookPickup: async (...a: unknown[]) => { state.calls.push(["book", ...a]); return { result: "booked" }; },
  fetchPorchDays: async () => state.porchDays,
  bookPorchDay: async (...a: unknown[]) => { state.calls.push(["book_day", ...a]); return { result: "booked" }; },
  confirmHandover: async (...a: unknown[]) => { state.calls.push(["confirm", ...a]); return { result: "handed_over" }; },
  sellerPickedUp: async (...a: unknown[]) => { state.calls.push(["seller_picked_up", ...a]); return { result: "handed_over" }; },
  setPorchTime: async (...a: unknown[]) => { state.calls.push(["porch_time", ...a]); },
  porchPhoto: async (...a: unknown[]) => { state.calls.push(["porch_photo", ...a]); return { result: "set_out" }; },
  porchNote: async (...a: unknown[]) => { state.calls.push(["porch_note", ...a]); return a[1]; },
  uploadHandoverPhoto: async () => "me/declutter/handover/o1/x.jpg",
  uploadProblemPhoto: async (orderId: string, f: File) => { state.calls.push(["problem_photo", orderId, f.name]); return `me/declutter/problem/${orderId}/${f.name}`; },
  reportNoShow: async (...a: unknown[]) => { state.calls.push(["no_show", ...a]); return { result: "rebook_offered" }; },
  reportProblem: async (...a: unknown[]) => { state.calls.push(["problem", ...a]); return "p1"; },
  leaveReview: async (...a: unknown[]) => { state.calls.push(["review", ...a]); return "r1"; },
}));

// Q2425: the meetup reads and the check-in.
vi.mock("@/lib/declutter/meetup", () => ({
  fetchOrderMeetup: async () => state.meetup,
  meetupHere: async (...a: unknown[]) => { state.calls.push(["here", ...a]); return "here"; },
  meetupMapUrl: (m: { spot_lat: number; spot_lng: number }) => `https://maps.apple.com/?ll=${m.spot_lat},${m.spot_lng}`,
  chooseMeetupSpot: async () => undefined,
}));

// Boards 159/160 name the other person; the name read has its own test (declutterReviewForm.test.tsx).
vi.mock("./useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: "u2", name: "Dana R", avatarUrl: null, first: "Dana", who: "Dana" }) }));

// Board 163: the review sheet has its own test (declutterReviewForm.test.tsx).
vi.mock("./myItemsQuery", () => ({ myItemsQuery: (userId: string) => ({ queryKey: ["declutter", "mine", userId], queryFn: async () => state.mine }) }));
vi.mock("./DeclutterReviewForm", () => ({
  DeclutterReviewForm: ({ orderId, side, userId }: { orderId: string; side: string; userId: string }) => <p>Review {orderId} as the {side} ({userId})</p>,
}));

// Slice 5: the delivery card has its own test (declutterDeliveryViews.test.tsx).
vi.mock("./DeclutterDeliveryViews", () => ({
  // BUY-22: the real panel shows "Report a problem" once the Helpr has it (deliveryProblemWaits.test.tsx); here, a task that has.
  OrderDeliveryPanel: ({ taskId, side, tipOnly, problemForm }: { taskId: string; side: string; tipOnly?: boolean; problemForm?: boolean }) =>
    <><p>{tipOnly ? `Tip panel ${taskId}` : `Delivery card ${taskId}`} for the {side}</p>{problemForm && <button type="button">Report a problem</button>}</>,
}));

// Seller delivery's own panel has its own test (sellerDeliveryOrder.test.tsx); this stub keeps its one
// "Report a problem" button, which opens the card's problem form (#51), and says whether the card told it a problem
// is open (DB-2; what the panel hides then is in sellerDeliveryOrder.test.tsx).
vi.mock("./SellerDeliveryOrder", () => ({
  SellerDeliveryOrderPanel: ({ onProblem, problemOpen }: { onProblem: () => void; problemOpen?: boolean }) => (
    <div><p>Seller delivery panel{problemOpen ? ", problem open" : ""}</p><button type="button" onClick={onProblem}>Report a problem</button></div>
  ),
}));

// B134: a shipped order's own part (proved in shipOrderPanel.test.tsx).
vi.mock("./ShipOrderPanel", () => ({ ShipOrderPanel: ({ side }: { side: string }) => <p>Ship panel for the {side}</p> }));
// Add a Helpr: a stub that shows under its own switch, as the real panel does (it is null with the switch off).
vi.mock("./DeclutterAddHelpr", () => ({ AddHelprPanel: () => (state.features.includes("declutter_add_helpr") ? <p>Add a Helpr panel</p> : null) }));

import { MemoryRouter } from "react-router-dom";
import { PaidOrdersSection } from "./DeclutterHandoverViews";
import { pickupDays } from "@/lib/declutter/pickupSlots";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

/** Q2634 (owner 11-02): the seller's payout rule sits under the money note's "Details"; opens it and returns its words. */
async function openPayoutRule(): Promise<string> {
  const btn = await waitFor(() => { const el = document.querySelector("[data-payout-details]"); expect(el).not.toBeNull(); return el as HTMLElement; });
  if (btn.getAttribute("aria-expanded") !== "true") fireEvent.click(btn);
  return (await waitFor(() => { const el = document.querySelector("[data-payout-rule]"); expect(el).not.toBeNull(); return el as HTMLElement; })).textContent ?? "";
}

/** Taps the card's "I got it" until its sheet is open (a lazy panel loading can remount the card under the first tap). */
async function openGotIt(): Promise<HTMLElement> {
  return waitFor(() => {
    const open = document.querySelector("[data-got-it-sheet]");
    if (!open) fireEvent.click(screen.getByRole("button", { name: "I got it" }));
    expect(document.querySelector("[data-got-it-sheet]")).not.toBeNull();
    return document.querySelector("[data-got-it-sheet]") as HTMLElement;
  });
}

function show(cart: unknown[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><PaidOrdersSection cart={cart as never} /></QueryClientProvider></MemoryRouter>);
}
const line = (over: Record<string, unknown> = {}) => ({
  line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "buyer", seller_id: "s1", price_cents: 4000, status: "paid",
  checkout_by: "2026-10-16T00:00:00Z", order_id: "o1", order_status: "paid", handover: "pickup_home", premium_cents: 270, total_cents: 4270, ...over,
});
const slot = (minsAgo: number) => ({
  order_id: "o1", slot_start: new Date(Date.now() - minsAgo * 60_000).toISOString(),
  slot_end: new Date(Date.now() - minsAgo * 60_000 + 30 * 60_000).toISOString(), porch_mode: null, porch_until: null,
});

describe("the seller's order card, I'm on my way (D-NEW11)", () => {
  // Waiting for this line proves the booking has loaded, so the "not shown" checks below are not vacuous.
  const bookingShown = () => screen.findByText(/"I'm here" opens .+, an hour before you meet\./);
  const said = () => document.querySelector("[data-buyer-on-way]");
  beforeEach(() => {
    state.refundRequest = null;
    state.calls = [];
    state.payouts = [];
    state.handover = null;
    state.meetup = { order_id: "o1", spot_name: "BRPD Safe Exchange Zone", spot_address: "9000 Airline Hwy, Baton Rouge",
      spot_lat: 30.46, spot_lng: -91.14, buyer_here_at: null, seller_here_at: null };
  });

  it("says the buyer is on the way on the seller's card, not on the buyer's own", async () => {
    state.bookings = [{ ...slot(-180), buyer_on_way_at: new Date().toISOString() }];
    const { unmount } = show([line({ handover: "meetup", my_side: "seller" })]);
    await bookingShown();
    expect(said()?.textContent).toBe("Your buyer is on the way.");
    unmount();
    show([line({ handover: "meetup", my_side: "buyer" })]);
    await bookingShown();
    expect(said()).toBeNull();
  });

  it("an I'm on my way from an earlier day says nothing today, and neither does none", async () => {
    state.bookings = [{ ...slot(-180), buyer_on_way_at: new Date(Date.now() - 2 * 24 * 3600e3).toISOString() }];
    const { unmount } = show([line({ handover: "meetup", my_side: "seller" })]);
    await bookingShown();
    expect(said()).toBeNull();
    unmount();
    state.bookings = [slot(-180)];
    show([line({ handover: "meetup", my_side: "seller" })]);
    await bookingShown();
    expect(said()).toBeNull();
  });
});

describe("Q2425: a safe-spot meetup order", () => {
  beforeEach(() => {
    state.calls = [];
    state.payouts = [];
    state.handover = null;
    state.meetup = { order_id: "o1", spot_name: "BRPD Safe Exchange Zone", spot_address: "9000 Airline Hwy, Baton Rouge",
      spot_lat: 30.46, spot_lng: -91.14, buyer_here_at: null, seller_here_at: null };
  });

  it("the buyer sees the public spot and a map link, never the seller's home address; I'm here from an hour before", async () => {
    state.bookings = [slot(-30)]; // the meeting is in 30 minutes
    show([line({ handover: "meetup" })]);
    expect(await screen.findByText("BRPD Safe Exchange Zone")).toBeInTheDocument();
    expect(document.querySelector("[data-order-head] p + p")?.textContent).toBe("Meet at a safe spot");
    expect(screen.getByRole("link", { name: /Open in Maps/ }).getAttribute("href")).toContain("30.46,-91.14");
    // @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {order.side === "buyer" && order.handover !== "meetup" && <PickupAddresses lines={order.lines} />} |           {order.side === "buyer" && <PickupAddresses lines={order.lines} />}
    // Let every read on the card settle before asserting the address is absent.
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText(/1234 Example St/)).toBeNull();
    expect(screen.getByText("The seller hasn't checked in yet.", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I'm here" }));
    await waitFor(() => expect(state.calls).toContainEqual(["here", "o1"]));
  });

  it("more than an hour before: no I'm here button yet; the seller can mark it Picked up once the time comes", async () => {
    state.bookings = [slot(-180)];
    show([line({ handover: "meetup", my_side: "seller" })]);
    expect(await screen.findByText(/"I'm here" opens .+, an hour before you meet\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "I'm here" })).toBeNull();
  });

  // Audit 1028 D1-13: before a time is booked, only the buyer is told to book one; the seller waits to be told.
  // @mutate src/components/declutter/DeclutterMeetup.tsx | : side === "buyer" ? t("dmt.bookFirst") : t("dmt.buyerBooks")} | : t("dmt.bookFirst")}
  it("no time booked yet: the buyer is told to book one, the seller that the buyer books it (D1-13)", async () => {
    state.bookings = [];
    const { unmount } = show([line({ handover: "meetup", my_side: "seller" })]);
    expect(await screen.findByText("The buyer books the time; we'll tell you.")).toBeInTheDocument();
    expect(screen.queryByText("Book a time to meet first.")).toBeNull();
    unmount();
    show([line({ handover: "meetup" })]);
    expect(await screen.findByText("Book a time to meet first.")).toBeInTheDocument();
  });

  // Q2632 (audit 1102c R7): the tracker said "Met" and the time line "Meeting", but the seller's buttons and help said
  // pickup ("Move the pickup", "Picked up", "from the pickup time"). A meeting reads as a meeting; the door is unchanged.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |     const done = meet ? t("dho.handedOver") : t("dho.pickedUp"); |     const done = t("dho.pickedUp");
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |     const from = orderWhen(slotStart); |     const from = t("dho.pickupTime");
  // @mutate src/components/declutter/DeclutterBookingPanel.tsx |   const meet = order.handover === "meetup"; |   const meet = false;
  // @mutate src/components/declutter/DeclutterHandoverSheets.tsx | disabled={pending}>{label}</SheetPrimaryAction> | disabled={pending}>Picked up</SheetPrimaryAction>
  it("Q2632: at the meeting time the seller gets Handed over (the door keeps Picked up)", async () => {
    state.bookings = [slot(5)];
    let v = show([line({ handover: "meetup", my_side: "seller" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Handed over" }));
    expect(screen.queryByRole("button", { name: "Picked up" })).toBeNull();
    const sheet = await waitFor(() => { const el = document.querySelector("[data-picked-up-sheet]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(within(sheet).getByRole("button", { name: "Handed over" })).toBeInTheDocument();
    v.unmount();
    // Before the meeting: the move and the wait say meeting.
    state.bookings = [slot(-120)];
    v = show([line({ handover: "meetup", my_side: "seller" })]);
    expect(await screen.findByText(/^You can tap "Handed over" from .+\d.+\.$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move the meeting" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move the pickup" })).toBeNull();
    v.unmount();
    // The door: unchanged.
    v = show([line({ handover: "pickup_home", my_side: "seller" })]);
    expect(await screen.findByText(/^You can tap "Picked up" from .+\d.+\.$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move the pickup" })).toBeInTheDocument();
    v.unmount();
  });

  // Audit 1030 DB-3 (live run B): the buyer's "I got it" at a meeting spot worked days before the meeting, which
  // handed the order over and started the seller's payout clock. It now opens an hour before, as "I'm here" does
  // (the server refuses it before then: got_it_too_early, src/test/declutterMeetupGotItWaits.test.ts). A door pickup
  // gets the same gate (lead decision 2026-10-30: the same payout-clock risk).
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   if ((order.handover === "meetup" \|\| order.handover === "pickup_home") && !gotItOpen(slotStart)) { |   if (false && !gotItOpen(slotStart)) {
  // @mutate src/components/declutter/OrderSteps.tsx |   return Number.isFinite(t) && now >= t - GOT_IT_OPENS_MINUTES_BEFORE * 60_000; |   return Number.isFinite(t) && now >= t - 24 * 60 * 60_000;
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | (order.handover === "meetup" \|\| order.handover === "pickup_home") && !gotItOpen(slotStart) | (order.handover === "meetup") && !gotItOpen(slotStart)
  for (const [handover, words] of [["meetup", "meeting"], ["pickup_home", "pickup"]] as const) {
    it(`DB-3: the buyer's I got it waits until an hour before the ${words} time (${handover})`, async () => {
      for (const [minsAgo, shown] of [[-180, false], [-61, false], [-59, true], [10, true]] as const) {
        const booked = slot(minsAgo);
        state.bookings = [booked];
        const { unmount } = show([line({ handover })]);
        if (shown) {
          expect(await screen.findByRole("button", { name: "I got it" })).toBeInTheDocument();
        } else {
          // Audit 11-10 F384: the waiting line names the clock time the button appears (an hour before the slot).
          const opens = orderWhen(new Date(new Date(booked.slot_start).getTime() - 3_600_000).toISOString());
          expect(await screen.findByText(`The "I got it" button appears ${opens}, an hour before the ${words} time.`)).toBeInTheDocument();
          expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
        }
        unmount();
      }
    });
  }
});

describe("Declutter slice 4: paid-order cards", () => {
  beforeEach(() => {
    state.bookings = [];
    state.payouts = [];
    state.calls = [];
    state.handover = null;
    state.porchDays = null;
    state.windows = null;
    // Boards 159/160: every handover moment is a sheet; a browser confirm() is a failure.
    vi.spyOn(window, "confirm").mockImplementation(() => { throw new Error("window.confirm used"); });
  });

  it("an unpaid cart shows nothing (inventory: only paid lines become cards)", async () => {
    const { container } = show([line({ status: "in_cart", order_status: null })]);
    await new Promise((r) => setTimeout(r, 10));
    expect(container.textContent).toBe("");
  });

  it("slice 5: a delivery order shows the delivery card, never a booking, the address or a no-show button", async () => {
    show([line({ handover: "delivery", delivery_task_id: "t1", delivery_cents: 2400 })]);
    expect(await screen.findByText("Delivery card t1 for the buyer")).toBeInTheDocument();
    expect(document.querySelector("[data-order-head] p + p")?.textContent).toBe("Helpr delivery");
    expect(screen.queryByLabelText("Pick a pickup time")).toBeNull();
    expect(screen.queryByText("1234 Example St, Baton Rouge")).toBeNull();
    expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
    expect(screen.getByRole("button", { name: "Report a problem" })).toBeInTheDocument();
  });

  // Audit 2026-10-28 A3-1: after "I got it" the order is handed_over; the tip must stay on the card.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {done && order.side === "buyer" && order.handover === "delivery" && order.deliveryTaskId && <Suspense |       {false && <Suspense
  it("a handed-over Helpr delivery keeps the buyer's tip panel; the seller gets none (A3-1)", async () => {
    const done = line({ handover: "delivery", delivery_task_id: "t1", delivery_cents: 2400, order_status: "handed_over" });
    const { unmount } = show([done]);
    expect(await screen.findByText("Tip panel t1 for the buyer")).toBeInTheDocument();
    expect(screen.getByText("Handed over.")).toBeInTheDocument();
    expect(screen.queryByText(/Delivery card/)).toBeNull();
    unmount();
    show([{ ...done, my_side: "seller" }]);
    expect(await screen.findByText("Handed over.")).toBeInTheDocument();
    expect(screen.queryByText(/Tip panel/)).toBeNull();
  });

  it("the buyer sees the address and books the pickup; the seller waits for the buyer (rows 14, 98)", async () => {
    const { unmount } = show([line()]);
    expect(await screen.findByText("1234 Example St, Baton Rouge")).toBeInTheDocument();
    // Q2432: the buyer is told about the 1-hour reminder and the existing no-show rule, in one line, no money words.
    // Q2635 (audit 1102c R10): before a time is booked the picker comes first; the rule shows under it once a time is
    // chosen, never above the picker.
    // @mutate src/components/declutter/DeclutterBookingPanel.tsx |   const noShowRule = order.side === "buyer" && ( |   const noShowRule = false && (
    // @mutate src/components/declutter/DeclutterBookingPanel.tsx |         {!booked && !!(slot ?? localInputToIso(value)) && noShowRule} |         {!booked && noShowRule}
    // @mutate src/components/declutter/DeclutterBookingPanel.tsx |       {booked && noShowRule}\n |       {noShowRule}\n
    expect(screen.queryByTestId("declutter-no-show-warning")).toBeNull();
    const picker = screen.getByLabelText("Pick a pickup time");
    fireEvent.change(picker, { target: { value: "2026-10-20T12:00" } });
    const warn = screen.getByTestId("declutter-no-show-warning");
    // FTUD-234: a short confirmation up front, the strike rules folded behind "What if I miss it?".
    // @mutate src/components/declutter/DeclutterBookingPanel.tsx |       <details className="group" data-no-show-rules=""> |       <details open className="group" data-no-show-rules="">
    expect(warn.querySelector("[data-remind-short]")?.textContent).toBe("We'll remind you an hour before. Can't make it? Move it once.");
    const rules = warn.querySelector("details[data-no-show-rules]") as HTMLDetailsElement;
    expect(rules.open).toBe(false);
    expect(rules.querySelector("summary")?.textContent).toBe("What if I miss it?");
    expect(warn).toHaveTextContent("Miss that too and the sale is cancelled: you get the item price back and a Declutter strike."); // FTUD-173 names the kind; declutter_report_no_show refunds the item price and strikes the buyer
    expect(warn.textContent).not.toMatch(/\$|fee|refund/i);
    expect(picker.compareDocumentPosition(warn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId("declutter-no-show-warning")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    await waitFor(() => expect(state.calls[0]?.[0]).toBe("book"));
    unmount();
    show([line({ my_side: "seller" })]);
    expect(await screen.findByText("Paid. Waiting on Dana to book a pickup time.")).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-no-show-warning")).toBeNull();
  });

  // A3-49 (audit 11-01): the seller's unbooked sale says "waiting on the buyer" ONCE, naming the buyer.
  // @mutate src/components/declutter/DeclutterBookingPanel.tsx |   if (!booked && order.side === "seller") return frozen ? null : <SellerNoOpenTimes orderId={order.orderId} porch={porch} />; |   if (!booked && order.side === "seller") return <p>Waiting for the buyer to book a pickup time (within 7 days of paying).</p>;
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const buyer = times.buyer \|\| t("dsl.nx.theBuyer"); |   const buyer = t("dsl.nx.theBuyer");
  it("the seller's unbooked sale says the wait once, with the buyer's first name (A3-49)", async () => {
    for (const handover of ["porch", "pickup_home", "meetup"]) {
      const { unmount } = show([line({ my_side: "seller", handover })]);
      await screen.findByText(/^Paid\. Waiting on Dana to /);
      expect(screen.getAllByText(/waiting (on|for) (the buyer|Dana)/i)).toHaveLength(1);
      expect(screen.queryByText(/within 7 days of paying/)).toBeNull();
      // The buyer books; the seller's card never offers the booking form.
      expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
      unmount();
    }
  });

  // B48 live check 2026-10-29: a safe-spot meetup's seller card said "book a pickup time".
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | : waiting("dsl.nx.waitBookMeet") | : waiting("dsl.nx.waitBookPickup")
  it("meetup: the seller waits for the buyer to book a time to meet", async () => {
    show([line({ my_side: "seller", handover: "meetup" })]);
    expect(await screen.findByText("Paid. Waiting on Dana to book a time to meet.")).toBeInTheDocument();
    expect(screen.queryByText(/book a pickup time/)).toBeNull();
  });

  // A3-78 (audit 11-01): a handed-over sale whose refund request waits on the seller says so in its next-step line,
  // with the deadline, instead of "Handed over."
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx |         : side === "seller" && refundAwaitsSeller(refund.data) ? sellerRefundStep(refund.data!) : nextLine} /> |         : nextLine} />
  it("A3-78: the seller's handed-over card says 'Next: answer the refund request · by …'", async () => {
    state.features = ["declutter_refund_requests"];
    state.handover = { status: "handed_over", side: "seller", confirmed_at: "2026-10-31T15:00:00Z" };
    state.refundRequest = { id: "rr1", status: "open", answer_by: "2026-11-02T19:46:00Z" };
    try {
      const { container } = show([line({ my_side: "seller", handover: "porch", order_status: "handed_over" })]);
      await waitFor(() => expect([...container.querySelectorAll("[data-next-step]")].map((e) => e.textContent)).toContain("Next: answer the refund request · by Mon 11/2, 1:46 PM"));
    } finally {
      state.features = [];
      state.refundRequest = null;
    }
  });

  // Deep audit #25: each side moves a booked time once; after that the Move control is gone and the card says so.
  // @mutate src/components/declutter/DeclutterBookingPanel.tsx |   const movedAlready = !!booked && | const movedAlready = false &&
  it("after a side has moved the pickup once, it is no longer offered Move", async () => {
    state.bookings = [{ ...slot(-24 * 60), buyer_reschedules: 1, seller_reschedules: 0 }];
    const { unmount } = show([line()]);
    expect(await screen.findByTestId("declutter-move-used")).toHaveTextContent("You've already moved this pickup once.");
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
    unmount();
    state.bookings = [{ ...slot(-24 * 60), buyer_reschedules: 0, seller_reschedules: 0 }];
    show([line()]);
    // Deep audit #32: the move picker is folded behind one button until it is wanted.
    fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
    expect(screen.getByText("Move it (you can do this once)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move" })).toBeInTheDocument();
  });

  // Night audit sold states #3 (door-card-375.png): past the booked time the seller still had "Move the pickup", the
  // door tips told the seller to "Pick a daytime slot" (the buyer's step), and a porch card said "Put it out <day>" twice.
  // @mutate src/components/declutter/DeclutterBookingPanel.tsx |       ) : booked && order.side === "seller" && !out && Date.now() >= new Date(booked).getTime() ? ( |       ) : booked && order.side === "seller" && false ? (
  // @mutate src/components/declutter/DeclutterOrderBits.tsx | {side === "buyer" && <li>{t("dbk.daytime")}</li>} | <li>{t("dbk.daytime")}</li>
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | data-porch-not-yet="">{t("dho.porchNotYet", { day: onDay(photoDay as string) })}</p> | data-porch-not-yet="">{t("dho.outAllDay")}</p>
  it("sold states #3: no Move once the seller's time has started, seller door tips are the seller's, the porch day is said once", async () => {
    // Before the time: the seller can still move it once.
    state.bookings = [{ ...slot(-60), buyer_reschedules: 0, seller_reschedules: 0 }];
    let v = show([line({ my_side: "seller" })]);
    expect(await screen.findByRole("button", { name: "Move the pickup" })).toBeInTheDocument();
    v.unmount();
    // The time has started: Picked up is the step; no Move. The buyer keeps theirs (the rule named the seller's card).
    state.bookings = [{ ...slot(5), buyer_reschedules: 0, seller_reschedules: 0 }];
    v = show([line({ my_side: "seller" })]);
    expect(await screen.findByRole("button", { name: "Picked up" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move the pickup" })).toBeNull();
    const tips = screen.getByText("Before you meet").parentElement!;
    expect(tips.textContent).not.toMatch(/Pick a daytime slot/);
    expect(tips.textContent).toMatch(/Have someone home with you\./);
    v.unmount();
    v = show([line()]);
    expect(await screen.findByRole("button", { name: "I got it" })).toBeInTheDocument();
    const buyerTips = screen.getByText("Before you meet").parentElement!;
    expect(buyerTips.textContent).toMatch(/Pick a daytime slot\./);
    expect(buyerTips.textContent).toMatch(/Bring someone with you\./);
    v.unmount();
    // Porch, booked for tomorrow: "Put it out tomorrow" is said once (the status line), not again under it.
    // Louisiana's days (FTU-0832: the porch words read Louisiana's calendar, whatever the device's zone; device-local days were red on CI, UTC, from 6 PM Central).
    const tomorrow = jobLocalDateISO(1);
    state.porchDays = [tomorrow];
    state.bookings = [{ ...slot(-60 * 24), pickup_day: tomorrow }];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("You can take the porch photo tomorrow.")).toBeInTheDocument();
    expect(document.body.textContent!.match(/[Pp]ut it out tomorrow/g)).toHaveLength(1);
    expect(screen.getByText("Next: put it out tomorrow and post the porch photo")).toBeInTheDocument();
  });

  // DEC-171 (Q4-78 review): the server refuses the seller's porch photo and retake after the booked day, so the card stops
  // offering them. The day after, no photo: the day has passed, no "Take the porch photo", no "Put it out" line.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const dayOver = porchPhotoDayOver(booking); |   const dayOver = false;
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | if (side === "seller" && times.photoDay && porchDayPassed(times.photoDay)) return info(t("dsl.nx.dayPassed")); | if (false) return info(t("dsl.nx.dayPassed"));
  // @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |     if (photoDayOver) return null; |     if (false) return null;
  it("DEC-171: the day after the booked porch day, no photo: the card says the day has passed, with no photo button", async () => {
    const yesterday = jobLocalDateISO(-1);
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60 * 24), pickup_day: yesterday, buyer_reschedules: 0, seller_reschedules: 0 }];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Pick another day with the buyer.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take the porch photo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Retake the porch photo" })).toBeNull();
    expect(screen.getByText("Your pickup day has passed.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/put it out|post the porch photo/i);
    expect(document.querySelector("[data-porch-photo-first]")).toBeNull();
  });
  it("DEC-171: with the one move already used, the card points to Message the buyer", async () => {
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60 * 24), pickup_day: jobLocalDateISO(-1), buyer_reschedules: 0, seller_reschedules: 1 }];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Message the buyer to sort out what happens next.")).toBeInTheDocument();
  });
  it("DEC-171: the day after, photo already in: no Retake and no day-over line in its place", async () => {
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60 * 24), pickup_day: jobLocalDateISO(-1), buyer_reschedules: 0, seller_reschedules: 0 }];
    state.handover = { side: "seller", set_out_at: new Date(Date.now() - 20 * 3_600_000).toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText(/You put it out/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retake the porch photo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Take the porch photo" })).toBeNull();
    expect(document.querySelector("[data-porch-day-over]")).toBeNull();
  });
  it("DEC-171: the day after, a no-show report waiting: no day-over line", async () => {
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60 * 24), pickup_day: jobLocalDateISO(-1), buyer_reschedules: 0, seller_reschedules: 0 }];
    state.handover = { side: "seller", no_show_reported_at: new Date(Date.now() - 3_600_000).toISOString() };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    await screen.findByRole("button", { name: "Message the buyer" });
    await new Promise((r) => setTimeout(r, 100)); // the handover row has loaded by now
    expect(document.querySelector("[data-porch-day-over]")).toBeNull();
    expect(screen.queryByText(/Pick another day/)).toBeNull();
  });
  it("DEC-171: the day after, a problem open: no day-over line", async () => {
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60 * 24), pickup_day: jobLocalDateISO(-1), buyer_reschedules: 0, seller_reschedules: 0 }];
    state.handover = { side: "seller" };
    state.problems = [{ id: "p9", order_id: "o1", reporter_side: "buyer", reason: "damaged" }];
    try {
      show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
      await screen.findAllByText(/problem/i);
      await new Promise((r) => setTimeout(r, 100));
      expect(document.querySelector("[data-porch-day-over]")).toBeNull();
      expect(screen.queryByText(/Pick another day/)).toBeNull();
    } finally { state.problems = []; }
  });
  /**
   * DBU-09: the item changed hands with no porch photo. "I got it" waits for the photo and the seller can't post one after
   * the day. The buyer finishes it here once the booked pickup has started (owner 2026-12-29: "I got it" without the photo,
   * after one sheet that says the seller gets paid and it can't be undone). The seller only tells our team.
   * @mutate src/components/declutter/DeclutterHandoverSheets.tsx |   if (canFinish) return | if (false) return
   * @mutate src/components/declutter/PorchNoPhotoFinish.tsx | await (buyer ? confirmHandover(orderId) : reportProblem( | await (false ? confirmHandover(orderId) : reportProblem(
   * @mutate src/components/declutter/DeclutterHandoverViews.tsx | canFinish={Date.now() >= Date.parse(slotStart) && | canFinish={
   * @mutate src/components/declutter/DeclutterHandoverViews.tsx | </>)}{noPhotoFinish} | </>)}
   */
  it("DBU-09: no porch photo, the booked time just started: the buyer finishes the sale, told first what it does", async () => {
    state.calls = [];
    state.bookings = [{ ...slot(1) }];
    state.handover = { side: "buyer" };
    show([line({ my_side: "buyer", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("There's no porch photo yet. If you already have the item, you can finish it here.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "I have it" }));
    const sheet = await waitFor(() => { const el = document.querySelector<HTMLElement>('[data-confirm-sheet="porch-no-photo-finish"]'); expect(el).not.toBeNull(); return el!; });
    expect(sheet.textContent).toContain("The seller gets paid, and this can't be undone.");
    expect(state.calls.filter((c) => c[0] === "confirm" || c[0] === "problem")).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "I have it" }));
    await waitFor(() => expect(state.calls.filter((c) => c[0] === "confirm")).toEqual([["confirm", "o1"]]));
    expect(state.calls.filter((c) => c[0] === "problem")).toEqual([]);
  });
  it("DBU-09: the buyer has no \"I have it\" before the booked time, or while their \"It wasn't put out\" runs", async () => {
    for (const [booking, handover] of [[slot(-60), {}], [slot(60 * 48), { no_show_reported_at: new Date().toISOString() }]] as const) {
      state.bookings = [{ ...booking }];
      state.handover = { side: "buyer", ...handover };
      const r = show([line({ my_side: "buyer", handover: "porch", porch_ok: true })]);
      await waitFor(() => expect(document.querySelector("[data-got-it-wait]")).not.toBeNull());
      await new Promise((x) => setTimeout(x, 60));
      expect(document.querySelector("[data-porch-no-photo]")).toBeNull();
      r.unmount();
    }
  });
  it.each([["seller", "The buyer has it", /Does the buyer have it already/]] as const)("DBU-09: no porch photo and the window over: the %s tells our team, and pays nobody", async (side, words, lead) => {
    state.calls = [];
    state.bookings = [{ ...slot(60 * 48) }];
    state.handover = { side };
    show([line({ my_side: side, handover: "porch", porch_ok: true })]);
    expect(await screen.findByText(lead)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: words }));
    const sheet = await waitFor(() => { const el = document.querySelector<HTMLElement>('[data-confirm-sheet="porch-no-photo-finish"]'); expect(el).not.toBeNull(); return el!; });
    expect(sheet.textContent).toMatch(/our team checks with both of you first/);
    fireEvent.click(within(sheet).getByRole("button", { name: words }));
    await waitFor(() => expect(state.calls.filter((c) => c[0] === "problem")).toHaveLength(1));
    expect(state.calls.find((c) => c[0] === "problem")?.slice(1, 3)).toEqual(["o1", "other"]);
    expect(state.calls.filter((c) => c[0] === "confirm")).toEqual([]);
  });
  it("DBU-09: not before the window is over, not once the photo is in, not while a no-show report runs", async () => {
    for (const [booking, handover] of [[slot(-60), {}], [slot(60 * 48), { set_out_at: new Date().toISOString() }], [slot(60 * 48), { no_show_reported_at: new Date().toISOString() }]] as const) {
      state.bookings = [{ ...booking }];
      state.handover = { side: "seller", ...handover };
      const r = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
      await screen.findByRole("button", { name: "Message the buyer" });
      await new Promise((x) => setTimeout(x, 60));
      expect(document.querySelector("[data-porch-no-photo]")).toBeNull();
      r.unmount();
    }
  });
  /**
   * DBU-09 review: once a report was taken back the server takes no other, so "The buyer has it" could only be refused, and
   * "It wasn't put out" on the card opened nothing. The way on is Support. The buyer's "I have it" is no report: it stays.
   * @mutate src/components/declutter/PorchNoPhotoFinish.tsx |   if (support && !buyer) return support; |
   */
  it.each([["buyer", "seller"], ["seller", "buyer"]] as const)("DBU-09: the %s took their report back: no button that is refused, only Support", async (side, other) => {
    state.bookings = [{ ...slot(60 * 48) }];
    state.handover = { side };
    const row = (reporter_side: string) => ({ id: "p1", reporter_side, reason: "other", note: "x", photo_paths: [], status: "withdrawn", created_at: "2026-10-20T14:00:00Z" });
    try {
      state.orderProblem = row(side);
      const r = show([line({ my_side: side, handover: "porch", porch_ok: true })]);
      const link = await waitFor(() => { const a = document.querySelector<HTMLAnchorElement>("[data-porch-took-back] a"); expect(a).not.toBeNull(); return a!; });
      expect(link.getAttribute("href")).toMatch(/^\/support\?topic=declutter_order&subject=/);
      for (const gone of ["The buyer has it", "It wasn't put out"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();
      expect(!!screen.queryByRole("button", { name: "I have it" })).toBe(side === "buyer");
      r.unmount();
      // The other person taking theirs back stops nothing here.
      state.orderProblem = row(other);
      show([line({ my_side: side, handover: "porch", porch_ok: true })]);
      expect(await screen.findByRole("button", { name: side === "buyer" ? "I have it" : "The buyer has it" })).toBeInTheDocument();
    } finally { state.orderProblem = null; }
  });
  /**
   * DBU-04 review: it is out on the porch, so the buyer may have it already. They can't pick another day (the photo would
   * stop counting, and "It wasn't put out" would refund them); the card says to ask the seller, who can still move it.
   * @mutate src/components/declutter/DeclutterBookingPanel.tsx |       {booked && out && order.side === "buyer" ? ( |       {false ? (
   * @mutate src/components/declutter/DeclutterBookingPanel.tsx | order.side === "seller" && !out && Date.now() | order.side === "seller" && Date.now()
   */
  it("DBU-04: once it is out the buyer has no Move, and is told who can; the seller still has it, even after the start", async () => {
    const out = { set_out_at: new Date().toISOString(), set_out_photo_path: "u/declutter/handover/o1/a.jpg" };
    const booked = { ...slot(5), window_end: new Date(Date.now() + 3_600_000).toISOString(), buyer_reschedules: 0, seller_reschedules: 0 };
    state.bookings = [booked];
    state.handover = { side: "buyer", ...out };
    const buyer = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("It's out on the porch, so you can't pick another day. Can't come? Message the seller. They can move it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move the pickup" })).toBeNull();
    buyer.unmount();
    // The seller has used their one move: they are not said to have another.
    state.bookings = [{ ...booked, seller_reschedules: 1 }];
    const used = show([line({ handover: "porch", porch_ok: true })]);
    expect((await screen.findByTestId("declutter-out-stays")).textContent).toBe("It's out on the porch, so you can't pick another day. Can't come? Message the seller.");
    used.unmount();
    state.bookings = [booked];
    state.handover = { side: "seller", ...out };
    const seller = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByRole("button", { name: "Move the pickup" })).toBeInTheDocument();
    seller.unmount();
    // Not out yet: as before, each side.
    state.handover = { side: "buyer" };
    show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByRole("button", { name: "Move the pickup" })).toBeInTheDocument();
  });
  // @mutate src/components/declutter/DeclutterHandoverSheets.tsx |             {moved && <li data-no-show-moved=""> |             {false && <li data-no-show-moved="">
  it("DBU-04: after the seller moved the day, \"It wasn't put out\" says our team may look first", async () => {
    state.handover = { side: "buyer" };
    for (const moves of [1, 0]) {
      state.bookings = [{ ...slot(60 * 48), buyer_reschedules: 0, seller_reschedules: moves }];
      const r = show([line({ handover: "porch", porch_ok: true })]);
      fireEvent.click(await screen.findByRole("button", { name: "It wasn't put out" }));
      const sheet = await screen.findByRole("dialog");
      expect(sheet.textContent?.includes("If it was out once before the seller moved the day, our team looks at it first.")).toBe(moves === 1);
      r.unmount();
    }
  });
  it("DEC-171: the day after a timed booking (no pickup day): Message the buyer, never Pick another day", async () => {
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60 * 30), buyer_reschedules: 0, seller_reschedules: 0 }];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Message the buyer to sort out what happens next.")).toBeInTheDocument();
    expect(screen.queryByText(/Pick another day/)).toBeNull();
  });
  it("DEC-171: on the booked day itself the photo button is still there", async () => {
    state.porchDays = [jobLocalDateISO(2)];
    state.bookings = [{ ...slot(60), pickup_day: jobLocalDateISO(0), buyer_reschedules: 0, seller_reschedules: 0 }];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByRole("button", { name: "Take the porch photo" })).toBeInTheDocument();
  });

  // Deep audit #32 (44-seller-sold-p2/p3-390): a booked porch card stacked two full date-and-time pickers and 5 buttons (audit 2026-10-28).
  // @mutate src/components/declutter/DeclutterFoldedTime.tsx |   const [open, setOpen] = useState(false); |   const [open, setOpen] = useState(true);
  it("#32: a booked porch card shows no picker until one is asked for; Out until a time opens one and sends it", async () => {
    state.bookings = [{ ...slot(-24 * 60), buyer_reschedules: 0, seller_reschedules: 0 }];
    const { container } = show([line({ handover: "porch", my_side: "seller" })]);
    const move = await screen.findByRole("button", { name: "Move the pickup" });
    const outUntil = screen.getByRole("button", { name: "Out until a time…" });
    expect(screen.getByRole("button", { name: "Out all day" })).toBeInTheDocument();
    // The DateTimeField stand-in is a plain input with the picker's id: none is on the card yet.
    expect(container.querySelectorAll('input[id^="dcl-slot-"], input[id^="dcl-out-"]')).toHaveLength(0);
    expect(move).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(outUntil);
    expect(container.querySelectorAll('input[id^="dcl-out-"]')).toHaveLength(1);
    expect(container.querySelectorAll('input[id^="dcl-slot-"]')).toHaveLength(0);
    const send = screen.getByRole("button", { name: "Out until then" });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Out until"), { target: { value: "2026-10-31T18:00" } });
    fireEvent.click(send);
    await waitFor(() => expect(state.calls).toContainEqual(["porch_time", "o1", "until", new Date("2026-10-31T18:00").toISOString()]));
    // Sent: it folds again.
    expect(container.querySelectorAll('input[id^="dcl-out-"]')).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Out until a time…" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Out until a time…" })).toBeInTheDocument();
  });

  it("a multi-item order lists every item's pickup address, not only the first item's (authz review 2.7)", async () => {
    show([line(), line({ line_id: "l2", item_id: "i2", item_title: "Rug" }), line({ line_id: "l3", item_id: "i3", item_title: "Lamp" })]);
    expect(await screen.findByText("9 Far Rd, Baton Rouge")).toBeInTheDocument();
    expect(screen.getByText("1234 Example St, Baton Rouge")).toBeInTheDocument();
    expect(screen.getByText(/Oak chair, Lamp/)).toBeInTheDocument();
  });

  it("no code anywhere (owner 2026-10-18): the buyer gets \"I got it\", the seller is told how they're paid (rows 25, 93)", async () => {
    state.bookings = [slot(-60)];
    const { unmount } = show([line()]);
    fireEvent.click(await screen.findByRole("button", { name: "I got it" }));
    const gotIt = await screen.findByRole("dialog");
    expect(within(gotIt).getByText(/you still have 24 hours to ask Dana for a refund/)).toBeInTheDocument();
    expect(state.calls).toEqual([]);
    fireEvent.click(within(gotIt).getByRole("button", { name: "I got it" }));
    await waitFor(() => expect(state.calls).toContainEqual(["confirm", "o1"]));
    expect(screen.queryByText(/4-digit|handover code/i)).toBeNull();
    unmount();
    state.calls = [];
    state.bookings = [slot(10)];
    show([line({ my_side: "seller" })]);
    // LEAD-DOOR-PAYLINE: said once, in the money note, with the owner's 10-30 rule; never "24 hours after you tap Picked up".
    // Q2634 (owner 11-02): one line; the rule, word for word, under Details.
    // @mutate src/components/declutter/DeclutterPorchHandover.tsx | {ruleOpen && <span className="mt-1 block" data-payout-rule=""> | {true && <span className="mt-1 block" data-payout-rule="">
    // @mutate src/lib/i18n/enDeclSell.ts | "dsl.youGetAfter": "You get {amount}{parts} 24 hours after the handover, if the buyer reports no problem.", | "dsl.youGetAfter": "You get {amount}{parts}. Paid after you tap Picked up.",
    // @mutate src/components/declutter/DeclutterPorchHandover.tsx | onClick={() => setRuleOpen((o) => !o)}> | onClick={() => undefined}>
    // @mutate src/components/declutter/DeclutterPorchHandover.tsx | <InlineTextButton className="font-semibold underline underline-offset-2" aria-expanded={ruleOpen} | <InlineTextButton aria-expanded={ruleOpen}
    expect((await screen.findByText(/^You get/)).textContent).toBe("You get $40 24 hours after the handover, if the buyer reports no problem. Details");
    // It reads as a control: underlined, as the other in-line text links on Declutter cards ("How it works").
    expect(document.querySelector("[data-payout-details]")!.className).toMatch(/\bunderline\b/);
    expect(await openPayoutRule()).toBe('You\'re paid 24 hours after the buyer taps "I got it", unless they ask for a refund. If you tap "Picked up" and the buyer says nothing, you\'re paid about 48 hours later. Tap "Picked up" after the handover so you get paid.');
    expect(document.body.textContent).not.toMatch(/24 hours after you tap|paid 24 hours after the handover/);
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
    expect(screen.queryByLabelText(/code/i)).toBeNull();
    expect(screen.getByText("Before you meet")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Picked up" }));
    const picked = await screen.findByRole("dialog");
    expect(within(picked).getByText("Did Dana take it?")).toBeInTheDocument();
    fireEvent.click(within(picked).getByRole("button", { name: "Picked up" }));
    // No photo: no position asked for (the photo is optional; its place is checked only when there is one).
    await waitFor(() => expect(state.calls).toContainEqual(["seller_picked_up", "o1", null, null]));
  });

  it("door pickup (owner 2026-10-18): both sides get the safety tips; no \"Add a Helpr below\" promise (F384); porch has no tips and no seller \"Picked up\"", async () => {
    state.bookings = [slot(-60)];
    const { unmount } = show([line()]);
    expect(await screen.findByText("Before you meet")).toBeInTheDocument();
    // Audit 11-10 F384: the tips no longer promise an "Add a Helpr below" that may not render (feature off, no fitting kinds).
    expect(screen.queryByText(/Add a Helpr below/)).toBeNull();
    unmount();
    show([line({ handover: "porch", my_side: "seller" })]);
    await openPayoutRule();
    expect(await screen.findByText(/the later of the pickup time and your porch photo/)).toBeInTheDocument();
    expect(screen.queryByText("Before you meet")).toBeNull();
    expect(screen.queryByRole("button", { name: "Picked up" })).toBeNull();
  });

  it("door pickup: the seller's \"Picked up\" appears only from the booked time (lh-money-escrow review #1)", async () => {
    state.bookings = [slot(-60)];
    show([line({ my_side: "seller" })]);
    expect(await screen.findByText(/^You can tap "Picked up" from .+\d.+\.$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Picked up" })).toBeNull();
  });

  // FTU-1146 (Q3-18 review): "I got it" is the porch buyer card's one way to finish; the pickup photo is inside its sheet.
  // The porch card's lazy panels can remount it while they load, so the tap repeats until the sheet is open.
  it("porch: the buyer taps \"I got it\"; its sheet offers the pickup photo and says it pays the seller (row 99)", async () => {
    // BUY-17 (owner 11-03): the buyer's "I got it" on a porch pickup waits for the seller's porch photo; it is in.
    state.bookings = [slot(60)];
    state.handover = { set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    show([line({ handover: "porch" })]);
    await screen.findByRole("button", { name: "I got it" });
    expect(screen.queryByLabelText(/this pays the seller/)).toBeNull();
    expect(document.querySelector("[data-pickup-photo-button]")).toBeNull();
    const sheet = await openGotIt();
    expect(sheet).toHaveAttribute("data-got-it-sheet", "");
    expect(within(sheet).getByLabelText(/this pays the seller/)).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Add a pickup photo (optional)" })).toHaveAttribute("data-pickup-photo-button", "");
  });

  // LEAD-PORCH-SR (l41 at 375, seller porch card with an open buyer problem): the photo input's screen-reader label
  // still promised "needed before you can be paid automatically" while the money was held. Both sides, label and hint.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const payWords = !free && !held; |   const payWords = !free;
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | <AfterSpotConfirmed orderId={order.orderId}><PorchPanel order={order} userId={userId} booking={booking} who={who} held={!!problem} /> | <AfterSpotConfirmed orderId={order.orderId}><PorchPanel order={order} userId={userId} booking={booking} who={who} held={false} />
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |     return porchBuyer && handoverRow.data?.set_out_at\n |     return false\n
  it("LEAD-PORCH-SR: with a problem open, the porch photo's label and hint promise no pay, on either side", async () => {
    // Louisiana's days (FTU-0832: the porch words read Louisiana's calendar, whatever the device's zone; device-local days were red on CI, UTC, from 6 PM Central).
    const day = jobLocalDateISO();
    state.porchDays = [day];
    state.bookings = [{ ...slot(-60), pickup_day: day }];
    state.handover = { side: "seller" };
    let checked = 0;
    try {
      for (const held of [false, true]) {
        state.problems = held ? [{ id: "p9", order_id: "o1", reporter_side: "buyer", reason: "no_show" }] : [];
        const v = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
        await screen.findByLabelText(/^Photo of the item on your porch/);
        await waitFor(() => expect(!!screen.queryByLabelText(/paid automatically/)).toBe(!held));
        expect(!!screen.queryByText(/You need it before you can be paid automatically/)).toBe(!held);
        checked++;
        v.unmount();
      }
      state.bookings = [slot(60)];
      // BUY-17: the buyer's pickup photo waits for the seller's porch photo; it is in.
      state.handover = { set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
      // FTU-1146: with nothing held, the buyer's photo is inside the "I got it" sheet. A member's open problem (here the
      // seller's) hides "I got it" (problem_open), but the pickup photo stays on the card with no-pay words: the server
      // takes it then and pays nobody (20261203232757), so a buyer who collects it is never stuck.
      for (const held of [false, true]) {
        state.problems = held ? [{ id: "p9", order_id: "o1", reporter_side: "seller", reason: "no_show" }] : [];
        const v = show([line({ handover: "porch" })]);
        if (!held) await openGotIt();
        await screen.findByLabelText(/^Photo when you pick it up/);
        await waitFor(() => expect(!!screen.queryByLabelText(/this pays the seller/)).toBe(!held));
        expect(!!screen.queryByText(/they're paid 24 hours later/)).toBe(!held);
        if (held) {
          expect(screen.getByText("Taken at the address. It tells the seller you have it.")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Add a pickup photo (optional)" })).toHaveAttribute("data-pickup-photo-button", "");
          expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
          expect(document.querySelector("[data-got-it-sheet]")).toBeNull();
        }
        checked++;
        v.unmount();
      }
    } finally {
      state.problems = [];
      state.porchDays = null;
    }
    expect(checked).toBeGreaterThan(3);
  });

  // BUY-5 (buying audit 10-30 #5): the buyer's pickup photo was offered days early and finished the sale the
  // moment a photo was chosen. It now waits like "I got it" and shows a preview with Retake before sending.
  // FTU-1146: the photo lives in the "I got it" sheet, which opens only once the porch photo is in (porchReady).
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   if (!porchReady) {\n    return <GotItWaitsForPorchPhoto |   if (false) {\n    return <GotItWaitsForPorchPhoto
  // @mutate src/components/declutter/GotItPickupPhoto.tsx | if (f) setShot(f); | if (f) photo.mutate(f);
  it("BUY-5: before the pickup day and the porch photo, no pickup photo is offered", async () => {
    state.bookings = [slot(-60 * 72)];
    show([line({ handover: "porch" })]);
    expect(await screen.findByText(/You can tap "I got it" once the seller posts the porch photo/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a pickup photo (optional)" })).toBeNull();
    expect(screen.queryByLabelText(/this pays the seller/)).toBeNull();
  });

  it("BUY-5: the pickup photo shows first, Retake or Send; only Send uploads it, in place of the plain I got it", async () => {
    state.bookings = [slot(60)];
    state.handover = { set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    show([line({ handover: "porch" })]);
    const gotItSheet = await openGotIt();
    const input = within(gotItSheet).getByLabelText(/this pays the seller/) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "pick.jpg", { type: "image/jpeg" })] } });
    const sheet = await waitFor(() => { const el = document.querySelector("[data-picked-up-photo]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(sheet).toHaveTextContent("Picked up?");
    expect(sheet).toHaveTextContent("They're paid 24 hours later, unless you report a problem.");
    expect(state.calls.filter((c) => c[0] === "porch_photo")).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Send photo · I have it" }));
    await waitFor(() => expect(state.calls.filter((c) => c[0] === "porch_photo").length).toBe(1));
    expect(state.calls.filter((c) => c[0] === "confirm")).toEqual([]);
  });

  it("\"They didn't show\" appears only 15 minutes after the booked time (row 94)", async () => {
    state.bookings = [slot(10)];
    const { unmount } = show([line()]);
    await screen.findByRole("button", { name: "I got it" });
    expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
    unmount();
    state.bookings = [slot(16)];
    show([line()]);
    fireEvent.click(await screen.findByRole("button", { name: "They didn't show" }));
    const noShow = await screen.findByRole("dialog");
    // Board 160, the live rule: the buyer reporting the seller gets everything back.
    expect(within(noShow).getByText(/you get everything back\./)).toBeInTheDocument();
    fireEvent.click(within(noShow).getByRole("button", { name: "Report it" }));
    await waitFor(() => expect(state.calls).toContainEqual(["no_show", "o1"]));
  });

  // Audit 1028 D1-12 (1a-b-pday-booked-p1-375): "I got it" and "Report a problem" sat edge to edge. Two inline buttons
  // that are neighbours in the card's stacked body share one line with no gap, so each action sits in its own block.
  // A wrapper with no box of its own (display: contents, or a fragment) counts as its children.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   return (\n    <div>\n      <Button type="button" variant="primary" size="md" className="w-full" disabled={confirm.isPending} |   return (\n    <div style={{ display: "contents" }}>\n      <Button type="button" variant="primary" size="md" className="w-full" disabled={confirm.isPending}
  // @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |     <div>\n      <Button type="button" variant={quiet ? "link" : "outline"} size="sm" |     <div style={{ display: "contents" }}>\n      <Button type="button" variant={quiet ? "link" : "outline"} size="sm"
  it("no two action buttons sit edge to edge in the card body, either side (D1-12)", async () => {
    const boxes = (el: Element): Element[] => (getComputedStyle(el).display === "contents" ? [...el.children].flatMap(boxes) : [el]);
    let checked = 0;
    // 5 minutes in: "I got it" / "Picked up" then "Report a problem"; 16 minutes in, "They didn't show" joins them.
    // LEAD-VACUOUS2: once the seller has said "Picked up" the buyer has no "They didn't show", so "I got it" sits right
    // above "Report a problem": the one state where "I got it"'s own block is what keeps them apart.
    const sellerSaid = { seller_confirmed_at: new Date().toISOString() };
    for (const [side, minsIn, handover] of [["buyer", 5, null], ["buyer", 16, null], ["buyer", 16, sellerSaid], ["seller", 5, null], ["seller", 16, null]] as const) {
      state.bookings = [slot(minsIn)];
      state.handover = handover;
      const { unmount } = show([line({ my_side: side })]);
      await screen.findByRole("button", { name: side === "buyer" ? "I got it" : "Picked up" });
      if (minsIn > 15) await screen.findByRole("button", { name: handover ? "Report a problem" : "They didn't show" });
      if (handover) expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
      const body = document.querySelector("[data-order-body]")!;
      const kids = [...body.children].flatMap(boxes);
      kids.forEach((el, i) => {
        if (i > 0 && el.tagName === "BUTTON") expect(`${kids[i - 1].tagName} then ${el.textContent}`).not.toMatch(/^BUTTON then/);
      });
      checked += body.querySelectorAll("button").length;
      unmount();
    }
    expect(checked).toBeGreaterThan(9);
  });

  it("Report a problem needs a note and sends the reason (rows 15, 67)", async () => {
    // D2-9: offered once the booked time is over. (DEC-249: after the seller's "Picked up", so "I didn't get it" is offered.)
    state.bookings = [slot(20)];
    state.handover = { seller_confirmed_at: new Date(Date.now() - 10 * 60_000).toISOString() };
    show([line()]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    // BUY-35: the shared pick-one list, and one letter isn't a report.
    // @mutate src/components/declutter/DeclutterProblemForm.tsx | disabled={send.isPending \|\| !reason \|\| note.trim().length < DISPUTE_DETAILS_MIN} onClick={() => send.mutate()}>{t(send.isPending ? "dpf.sending" : "dpf.send")} | disabled={send.isPending \|\| !reason \|\| !note.trim()} onClick={() => send.mutate()}>{t(send.isPending ? "dpf.sending" : "dpf.send")}
    fireEvent.click(screen.getByRole("radio", { name: "I didn't get it" }));
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "x" } });
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(document.querySelector("[data-problem-note-short]")).not.toBeNull();
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Nobody was there" } });
    expect(document.querySelector("[data-problem-note-short]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(state.calls).toContainEqual(["problem", "o1", "not_received", "Nobody was there", []]));
  });

  // Q2627 (audit 1102c R2, lead 11-02): the seller's Report a problem opened with "The buyer didn't come" preselected,
  // though that path is "They didn't show". Nothing is preselected; Send waits for the seller's own pick.
  // @mutate src/components/declutter/DeclutterProblemForm.tsx | shown.some(([r]) => r === picked) ? picked : null; | shown.some(([r]) => r === picked) ? picked : shown[0][0];
  // @mutate src/components/declutter/DeclutterProblemForm.tsx | disabled={send.isPending \|\| !reason \|\| note | disabled={send.isPending \|\| note
  it("Q2627: the seller's Report a problem preselects nothing; Send waits for a pick", async () => {
    state.bookings = [slot(20)];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBeGreaterThan(1);
    expect(radios.filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "They never came to the door" } });
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(document.querySelector("[data-problem-pick]")).not.toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "I felt unsafe" }));
    expect(document.querySelector("[data-problem-pick]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(state.calls).toContainEqual(["problem", "o1", "safety", "They never came to the door", []]));
  });

  // Audit 1b D2-7: up to 3 photos on the problem form, uploaded on Send into the problem folder and sent with the
  // report; hidden until the server takes them after the handover (problemPhotosWaitForServer.test.ts).
  // @mutate src/components/declutter/DeclutterProblemForm.tsx | PROBLEM_FORM_PHOTOS_READY && photos.length ? await uploadProblemPhotos(orderId, photos) : [] | []
  it("D2-7: the problem form's photos are uploaded and sent with the report once the server takes them; hidden before", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:p", revokeObjectURL: () => undefined }));
    // DEC-250: a declined refund no longer opens this form (one tap asks us, DeclutterRefundAskUs), so the form is
    // reached from Report a problem once the booked pickup is over (D2-9).
    state.bookings = [slot(20)];
    state.problemPhotos = false;
    // DEC-249 (Q4-96): after the seller's "Picked up" there is no They didn't show, so "I didn't get it" is offered here.
    state.handover = { seller_confirmed_at: new Date(Date.now() - 10 * 60_000).toISOString() };
    const off = show([line()]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    expect(screen.queryByRole("group", { name: "Photos" })).toBeNull();
    off.unmount();
    state.problemPhotos = true;
    const { container } = show([line()]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    const input = container.querySelector('[data-problem-photos] input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "crack.jpg", { type: "image/jpeg" })] } });
    expect(within(screen.getByRole("group", { name: "Photos" })).getAllByRole("img")).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "I didn't get it" }));
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Nobody was there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(state.calls).toContainEqual(["problem", "o1", "not_received", "Nobody was there", ["me/declutter/problem/o1/crack.jpg"]]));
    expect(state.calls).toContainEqual(["problem_photo", "o1", "crack.jpg"]);
    state.problemPhotos = false;
  });

  // Audit 1030 DB-12: after Louisiana Helpr paid the seller, the card said only "Handed over."; it now says what was
  // decided (declutter_order_problem's decision, 20261030080104), on the card itself, not only in a notice.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {done && !problem && !(body && refundRequests && items > 0 && refund.data?.request?.admin_decided) && <Suspense fallback={null}><DeclutterProblemDecided orderId={order.orderId} side={order.side} errorShownBelow={body} /></Suspense>}\n |
  // NIGHT-BUYINGopenpr-8: the buyer's card read tracker, then the problem note; the seller's put the note above its
  // tracker. Both now read tracker, then the note (once), then each side's words.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {problem && view && <ProblemOpenNote | {problem && <ProblemOpenNote
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {problem && !view && <ProblemOpenNote | {false && <ProblemOpenNote
  it("openpr-8: the seller's held card reads tracker, then the problem note, then the sides", async () => {
    state.problems = [{ id: "p9", order_id: "o1", reporter_side: "buyer", reason: "no_show" }];
    state.orderProblem = { id: "p9", reporter_side: "buyer", reason: "no_show", note: "Nobody came.", photo_paths: [], status: "open", created_at: "2026-10-20T14:00:00Z" };
    try {
      const v = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
      await waitFor(() => expect(v.container.querySelectorAll("[data-problem-open]").length).toBe(1));
      const note = v.container.querySelector("[data-problem-open]") as Element;
      const steps = await waitFor(() => { const e = v.container.querySelector("[data-order-steps]"); expect(e).not.toBeNull(); return e as Element; });
      expect(steps.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const sides = await waitFor(() => { const e = v.container.querySelector("[data-problem-sides]"); expect(e).not.toBeNull(); return e as Element; });
      expect(note.compareDocumentPosition(sides) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      state.problems = [];
      state.orderProblem = null;
    }
  });

  // NIGHT-BUYINGopenpr-8 (three near-same boxes, p-buyer-375-card3): the tracker said "On hold while Louisiana Helpr
  // looks at the problem.", the note "Problem reported. We're looking at it. Damaged, reported by you.", and the
  // sides box "You reported a problem: It's damaged." One layout now: the tracker says where the order stands, the note
  // says what was reported and by whom (once), and the sides box shows each side's own words.
  // @mutate src/components/declutter/DeclutterProblemSides.tsx | <span className="font-semibold">{t(whose)}</span> | <span className="font-semibold">{t(whose)} You reported a problem: Damaged.</span>
  // @mutate src/lib/i18n/enDeclSell.ts | "dpr.onHold": "On hold until the problem is decided.", | "dpr.onHold": "On hold while Louisiana Helpr looks at the problem.",
  // @mutate src/components/declutter/DeclutterProblemOpen.tsx |     : noShowByBuyer ? noShowWords(side, delivery)\n | \n
  it("openpr-8: a held card says what was reported and by whom once, and that we are looking once", async () => {
    state.problems = [{ id: "p8", order_id: "o1", reporter_side: "buyer", reason: "damaged" }];
    state.orderProblem = { id: "p8", reporter_side: "buyer", reason: "damaged", note: "The leg is cracked.", photo_paths: [], status: "open", created_at: "2026-10-20T14:00:00Z" };
    try {
      const v = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
      await waitFor(() => expect(v.container.querySelector("[data-problem-sides]")).not.toBeNull());
      const card = v.container.querySelector("article") as HTMLElement;
      const text = card.textContent ?? "";
      expect(text).toContain("On hold until the problem is decided.");
      expect(text).toContain('The buyer\'s report: "The leg is cracked."');
      expect(text.match(/damaged/gi)?.length).toBe(1);
      expect(text.match(/reported (by|a problem)/gi)?.length).toBe(1);
      // The seller's money line under the tracker ("Your $40 waits until we decide.") stays: it carries the amount.
      expect(text.match(/We're looking at it/g)?.length).toBe(1);
      // Polish audit 11-27 #60: the note and the money line no longer name Louisiana Helpr three times; "we" instead.
      expect(text).not.toMatch(/Louisiana Helpr (is looking|looks at the problem)/);
      expect(text).not.toContain("On hold while");
      v.unmount();
      // A buyer's no-show nobody answered yet: the note names who was said not to show (the sides box used to).
      state.problems = [{ id: "p9", order_id: "o1", reporter_side: "buyer", reason: "no_show" }];
      state.orderProblem = { id: "p9", reporter_side: "buyer", reason: "no_show", note: "Nobody came.", photo_paths: [], status: "open", created_at: "2026-10-20T14:00:00Z" };
      const b = show([line({ handover: "pickup_home" })]);
      expect(await b.findByText(/You reported the seller didn't show\. Nobody is paid until we decide\./)).toBeInTheDocument();
      expect(b.queryByText(/Someone didn't show/)).toBeNull();
    } finally {
      state.problems = [];
      state.orderProblem = null;
    }
  });

  it("DB-12: a sale Louisiana Helpr decided says what it decided on the card, for each side", async () => {
    state.handover = { status: "handed_over", confirmed_at: "2026-10-20T15:00:00Z" };
    state.problems = [];
    state.orderProblem = { id: "p1", reporter_side: "buyer", reason: "damaged", note: "Cracked.", photo_paths: [], status: "decided",
      created_at: "2026-10-20T14:00:00Z", decision: "pay_seller", decided_at: "2026-10-20T15:00:00Z" };
    const buyer = show([line({ order_status: "handed_over", handover: "seller_delivery" })]);
    expect((await buyer.findByText("Louisiana Helpr decided:")).closest("p")?.textContent)
      .toBe("Louisiana Helpr decided: The seller keeps the payment, and the sale is final.");
    buyer.unmount();
    const seller = show([line({ order_status: "handed_over", handover: "seller_delivery", my_side: "seller" })]);
    expect((await seller.findByText("Louisiana Helpr decided:")).closest("p")?.textContent).toBe("Louisiana Helpr decided: You keep the payment.");
    seller.unmount();
    state.orderProblem = null;
    state.handover = null;
  });

  it("after handover: the seller sees the payout (minus a fee debt) and both can review (rows 45, 93)", async () => {
    state.payouts = [{ order_id: "o1", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 150, amount_cents: 3850, status: "succeeded", executed_at: null }];
    show([line({ my_side: "seller", order_status: "handed_over" })]);
    expect(await screen.findByText(/\$38\.50 \(\$40 minus \$1\.50 you owed\)/)).toBeInTheDocument();
    expect(screen.getByText("Review o1 as the seller (me)")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Check your payouts" })).toBeNull();
  });

  // NIGHT-SELL-soldstates-4: a failed payout said "check that your payout account is set up" with no way there.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | {payout.status === "failed" && (payout.attempts ?? 0) < PAYOUT_TRIES && <FailedPayoutLink />} | {false && <FailedPayoutLink />}
  // While payout setup is paused (payout_setup off) the payout settings offer nothing to fix: no link (payoutSetupPausedEntryPoints).
  // @mutate src/components/declutter/FailedPayoutLink.tsx |   if (paused) return null; |   if (false) return null;
  it("soldstates-4: a failed payout links to the payout settings, not while payout setup is paused", async () => {
    state.payouts = [{ order_id: "o1", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "failed", executed_at: null }];
    state.features = ["payout_setup"];
    const { unmount } = show([line({ my_side: "seller", order_status: "handed_over" })]);
    expect(await screen.findByText(/Your payout didn't go through yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check your payouts" })).toHaveAttribute("href", "/profile?tab=payment");
    unmount();
    state.features = [];
    show([line({ my_side: "seller", order_status: "handed_over" })]);
    expect(await screen.findByText(/Your payout didn't go through yet/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Check your payouts" })).toBeNull();
  });

  // Boards 71/72: the one tracker, where it stands, and the money note, from the real handover row.
  // A1-B2: "what the buyer paid" is the card charge (declutter_my_paid_cents): here a first purchase, $42.70 sale + the
  // $2 setup fee = $44.70, never the line's total_cents.
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | no figure.\n  const totalCents = useMyPaidCents([orderId], side === "buyer" && !free)?.get(orderId) ?? null; | no figure.\n  const totalCents = itemsCents + 270;
  it("board 71: porch, the buyer: On the porch once the seller's photo is in, the photo shown, what the buyer paid", async () => {
    state.paid = { o1: 4470 };
    state.bookings = [slot(-120)];
    state.handover = { set_out_at: "2026-10-20T15:00:00Z", set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByRole("list", { name: "Step 3 of 4: On the porch" })).toBeInTheDocument();
    expect(screen.getByText("Next: pick it up at your pickup time")).toBeInTheDocument();
    expect((await screen.findByText(/You paid/)).textContent).toMatch(/You paid \$44\.70\. The seller is paid after you pick it up\./);
    expect(await screen.findByAltText("Where the item was left")).toHaveAttribute("src", "https://signed.test/s1/declutter/handover/o1/out.jpg");
  });

  it("board 72: porch, the seller: booked until the photo, told to put it out, and paid the whole item price by the real rule", async () => {
    // Booked but no porch photo yet: still Paid (a porch pickup is Ready only once the photo is in).
    // Starts now, not in 2 h: the photo day is the slot's local date (Q2626), so a slot 2 h ahead fell on tomorrow
    // after 22:00 and the card said the day instead (red on CI, which runs in UTC, from 22:00Z; #4022/#4023 shard 5).
    state.bookings = [slot(0)];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect((await screen.findAllByText(/^Pickup:/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("list", { name: "Step 2 of 4: Time booked" })).toBeInTheDocument();
    expect(screen.getByText("Next: put it out and take one photo where the buyer will find it")).toBeInTheDocument();
    // Deep audit #31: one payout rule, the live one, never "when the buyer marks it". LEAD-DOOR-PAYLINE: the porch rule.
    // @mutate src/components/declutter/DeclutterPorchHandover.tsx | {sellerPayoutRule(kind)} | You're paid when the buyer marks it picked up.
    // VERIFY 11-20: a paid card mounts once its booking is in, so its own money read starts then (wait for it).
    expect((await screen.findByText(/You get/)).textContent).toBe("You get $40 24 hours after the handover, if the buyer reports no problem. Details");
    expect(await openPayoutRule()).toBe('You\'re paid 24 hours after the buyer taps "I got it" or takes their pickup photo, unless they ask for a refund. If the buyer says nothing, you\'re paid about 48 hours after the later of the pickup time and your porch photo. With no porch photo, the money stays held until the buyer confirms.');
  });

  // Audit 1028 D1-5 (1a-s-porch-after-375): after the porch photo the seller's card still asked for it ("Take the porch
  // photo", "needed before you can be paid automatically", "Pick another day (once)"). D1-4: before the booked day
  // the server refuses the photo, so the card says the day instead of offering the button.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const posted = !!handoverRow.data?.set_out_at; |   const posted = false;
  // @mutate src/components/declutter/DeclutterPorchDay.tsx |   const putOut = side === "seller" && !!out.data?.set_out_at; |   const putOut = false;
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const notYet = !posted && !!photoDay && !porchDayIsNow(photoDay); |   const notYet = false;
  it("the seller's porch card: the day before it's due, then the photo, then no more asking (D1-5)", async () => {
    // Louisiana's days (FTU-0832: the porch words read Louisiana's calendar, whatever the device's zone; device-local days were red on CI, UTC, from 6 PM Central).
    const tomorrow = jobLocalDateISO(1);
    state.porchDays = [tomorrow];
    const seller = () => show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    // 1. Booked for tomorrow: a line with the day, no photo button yet.
    state.bookings = [{ ...slot(-60 * 24), pickup_day: tomorrow }];
    state.handover = { side: "seller" };
    let v = seller();
    expect(await screen.findByText("You can take the porch photo tomorrow.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take the porch photo" })).toBeNull();
    v.unmount();
    // 2. On the day, not out yet: the photo is asked for.
    state.bookings = [{ ...slot(-60), pickup_day: jobLocalDateISO() }];
    v = seller();
    expect(await screen.findByRole("button", { name: "Take the porch photo" })).toBeInTheDocument();
    expect(screen.getByText(/You need it before you can be paid automatically/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Pick another day (once)" })).toBeInTheDocument();
    v.unmount();
    // 3. The photo is in: no more asking; a retake stays possible.
    state.handover = { side: "seller", set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    v = seller();
    expect(await screen.findByRole("button", { name: "Retake the porch photo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take the porch photo" })).toBeNull();
    expect(screen.queryByText(/You need it before you can be paid automatically/)).toBeNull();
    // Vacuity (l102 --only): "const putOut = false" stayed green, because the days had not loaded when this was read.
    // Wait for the booked-day line and the seller's own handover read, then look for the move button.
    expect(await screen.findByText(/The buyer can come any time that day once you post the porch photo/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Pick another day (once)" })).toBeNull();
    v.unmount();
  });

  // Q2626 (audit 1102c R1): a porch pickup booked for a TIME tomorrow (no pickup_day) showed "Next: put it out and take
  // one photo" and the primary "Take the porch photo" the evening before; a seller who followed it left the item out
  // overnight. The server takes the photo from the slot's day (declutter_porch_photo, 20261030164712).
  // @mutate src/components/declutter/DeclutterPorchDay.tsx |   return booking.slot_start ? louisianaDayKey(new Date(booking.slot_start)) : null; |   return null;
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | photoDay: handover === "porch" ? porchPhotoDay({ pickup_day: day, slot_start: slot }) : null | photoDay: null
  it("Q2626: a porch time booked for tomorrow: the day, and no photo button until then", async () => {
    // h:11 (CST, UTC-6; an hour later in CDT, the same day) on Louisiana's day `days` from today.
    const at = (days: number, h: number) => { const [y, m, d] = jobLocalDateISO(days).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d, h + 6, 11)); };
    const timed = (start: Date) => ({ order_id: "o1", slot_start: start.toISOString(), slot_end: new Date(start.getTime() + 60 * 60_000).toISOString(), porch_mode: null, porch_until: null });
    state.handover = { side: "seller" };
    state.bookings = [timed(at(1, 6))];
    let v = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("You can take the porch photo tomorrow.")).toBeInTheDocument();
    expect(screen.getByText("Next: put it out tomorrow, then take one photo where the buyer will find it")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take the porch photo" })).toBeNull();
    v.unmount();
    // The day itself (a time later today): the photo is asked for.
    state.bookings = [timed(at(0, 23))];
    v = show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByRole("button", { name: "Take the porch photo" })).toBeInTheDocument();
    expect(screen.getByText("Next: put it out and take one photo where the buyer will find it")).toBeInTheDocument();
    expect(screen.queryByText(/You can take the porch photo/)).toBeNull();
    v.unmount();
  });

  // Next-step line (owner 11-01 12:02 PM): on a sale card the viewer's own move reads "Next: <step>" in the shared
  // NextStep line; the other side's move reads "Waiting on the buyer to …". Pinned by board 72, the free-claim loop,
  // the seller-delivers and meetup cases below.
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | : you(t("dsl.nx.putOutOne")); | : info(t("dsl.nx.putOutOne"));
  // Audit 1110 F405: a booked door pickup names the booking's own time even with no order times read, so the line is
  // "Next: have it ready at the door · Pickup <time>" / "Pickup <time> · seller's home".
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | ? you(t("dsl.nx.readyAtDoor"), t("dsl.nx.pickupAt", { when: chosen })) : | ? info(`${t("dsl.nx.readyAtDoor")} · Pickup ${chosen}`) :
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | { who: "you", text: t("dsl.nx.deliverBelow") } | { who: "info", text: "Booked. The delivery time is below." }
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | waiting("dsl.nx.waitBookMeet") | them(`${paid} The buyer books a time to meet.`)
  // Lead 2026-10-28 (Buying, calmer): where a pickup stands is said in plain sentences, never dot-joined fragments
  // ("Paid · book a pickup…"), and a buyer's card no longer repeats "You're buying". The class: every step of every
  // pickup kind, for both sides, read from the rendered card.
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | waiting("dsl.nx.waitBookPickup"); | them(`${paid} · waiting on the buyer to book a pickup time.`);
  // @mutate src/components/declutter/OrderCardHead.tsx | order.side === "seller" && items === 0 ? t("dsl.giving") : ""} | order.side === "seller" && items === 0 ? t("dsl.giving") : " · You're buying"}
  // DA-3 (Declutter audit 2026-10-30, shot da-seller-booked-mid-wk375): a giver's free order said "You're selling".
  // Area 06 L4 (11-18): on the Selling tab a paid sale no longer repeats "You're selling".
  // @mutate src/components/declutter/OrderCardHead.tsx | order.side === "seller" && items === 0 ? t("dsl.giving") | order.side === "seller" ? t("dsl.giving")
  // @mutate src/components/declutter/OrderCardHead.tsx | order.side === "seller" && items === 0 ? t("dsl.giving") : ""} | order.side === "seller" ? (items === 0 ? t("dsl.giving") : " · You're selling") : ""}
  it("DA-3: the giver's card for a free item says \"You're giving\"; a paid one says neither", async () => {
    let read = 0;
    for (const [price, words, not] of [[0, "You're giving", /selling/], [4000, "", /giving|You're selling/]] as const) {
      state.handover = null; state.bookings = [];
      const { container, unmount } = show([line({ my_side: "seller", price_cents: price, handover: "porch", porch_ok: true })]);
      await waitFor(() => expect(container.querySelector("[data-order-head]")).not.toBeNull());
      const head = container.querySelector("[data-order-head]")?.textContent ?? "";
      expect(head, `price ${price}`).toContain(words);
      expect(head, `price ${price}`).not.toMatch(not);
      // Area 06 L3 (11-18): an order with no photo shows the icon placeholder, never a blank grey square.
      // @mutate src/components/declutter/OrderCardHead.tsx |       {(!path \|\| stage === "failed") && <PhotoPlaceholder |       {false && <PhotoPlaceholder
      expect(container.querySelector("[data-order-thumb] svg")).not.toBeNull();
      read++;
      unmount();
    }
    expect(read).toBeGreaterThan(1);
  });

  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | `You paid ${amount}. The seller is paid after you pick it up.` | `You paid ${amount} · the seller is paid after you pick it up.`
  it("lead 10-28: every pickup step reads as plain sentences, and the buyer's card does not say \"You're buying\"", async () => {
    const STEPS: Record<"porch" | "pickup_home", Record<number, () => void>> = {
      porch: {
        0: () => { state.handover = null; state.bookings = []; },
        1: () => { state.handover = null; state.bookings = [{ ...slot(-120), pickup_day: "2026-10-20" }]; },
        2: () => { state.handover = { set_out_at: "2026-10-20T15:00:00Z", set_out_photo_path: null }; state.bookings = [{ ...slot(-120), pickup_day: "2026-10-20" }]; },
        3: () => { state.handover = { set_out_at: "2026-10-20T15:00:00Z", picked_up_at: "2026-10-20T16:00:00Z" }; state.bookings = [slot(30)]; },
      },
      pickup_home: {
        0: () => { state.handover = null; state.bookings = []; },
        1: () => { state.handover = null; state.bookings = [slot(-120)]; },
        2: () => { state.handover = { picked_up_at: "2026-10-20T15:00:00Z" }; state.bookings = [slot(30)]; },
        3: () => { state.handover = { status: "handed_over", confirmed_at: "2026-10-20T15:00:00Z" }; state.bookings = [slot(30)]; },
      },
    };
    let read = 0;
    for (const handover of ["porch", "pickup_home"] as const) {
      for (const side of ["buyer", "seller"] as const) {
        for (const at of [0, 1, 2, 3]) {
          STEPS[handover][at]();
          if (state.handover) state.handover.side = side;
          const { container, unmount } = show([line({ my_side: side, handover, porch_ok: true, order_status: at === 3 ? "handed_over" : "paid" })]);
          await waitFor(() => expect(container.querySelector(`[data-pickup-status="${at}"]`)).not.toBeNull());
          const lines = [...container.querySelectorAll("[data-pickup-status] p")].map((p) => p.textContent ?? "");
          expect(lines.length).toBeGreaterThan(0);
          for (const t of lines) {
            // A3-19 (lead 11-01, after 10-28) names the booked time as "Pickup <time> · seller's home" / "<step> · Pickup
            // <time>" on purpose; audit 1110 F405 names a door booking's own time too. That one line is the exception.
            if (/ · Pickup |^Pickup .* · seller's home$/.test(t)) continue;
            expect(t, `${handover}/${side}/step ${at}`).not.toMatch(/ · /);
            // A next-step line (owner 11-01) is "Next: <step>", a step and not a sentence; every other line is one.
            expect(t, `${handover}/${side}/step ${at}`).toMatch(/^Next: [a-z]|[.!?]$/);
          }
          const head = container.querySelector("[data-order-head]")?.textContent ?? "";
          if (side === "buyer") expect(head).not.toMatch(/You're buying/);
          read += lines.length;
          unmount();
        }
      }
    }
    // 2 kinds x 2 sides x 4 steps, each with its standing line (and a money note on most).
    expect(read).toBeGreaterThan(16);
  });

  // Owner 2026-10-28: "make porch just pick a day but they also need to know once it's on the porch so they don't show
  // up and it's not there". The buyer picks one of the seller's days; until the porch photo the card says not to go.
  // LEAD-PLACE-TIMES (owner 2026-10-31, lead's decision 1): a NEW porch booking is a time inside the pickup place's hours;
  // a day booked under the 10-28 design keeps its day card (steps 2-4 below).
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | order.handover === "porch" && booking?.pickup_day\n            ? <PorchDayPanel | order.handover === "porch"\n            ? <PorchDayPanel
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | order.handover === "porch" && booking?.pickup_day\n            ? <PorchDayPanel | false\n            ? <PorchDayPanel
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx |       return them(wl("dho.nx.notOutYetGo", "Not out yet. We'll tell you when it's on the porch. Don't go before then.")); |       return them("Booked. Pick it up on your day.");
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx |       return porchDayIsNow(day) ? you(wl("dho.nx.pickUpToday", "Pick it up today")) | return porchDayIsNow(day) ? you("Pick it up at your pickup time")
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | {!booking.pickup_day && <PorchOutTime | {true && <PorchOutTime
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | slotStart={noShowFrom(booking, porchSeller, porchBuyerCard) ?? booking.slot_start} | slotStart={booking.slot_start}
  it("owner 10-28 / 10-31: a new porch pickup books a time; a day already booked: told not to go until it's out, then 'Pick it up today'", async () => {
    // Louisiana's days (FTU-0832: the porch words read Louisiana's calendar, whatever the device's zone; device-local days were red on CI, UTC, from 6 PM Central).
    const tomorrow = jobLocalDateISO(1);
    const later = jobLocalDateISO(3);
    state.porchDays = [tomorrow, later];
    // 1. Not booked (LEAD-PLACE-TIMES): the buyer picks a time inside the place's hours, never a bare day.
    const first = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Next: pick a time to collect it from the porch")).toBeInTheDocument();
    expect(await screen.findByLabelText("Pick a pickup time")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Book this day" })).toBeNull();
    expect(screen.getByRole("list", { name: "Step 1 of 4: Paid" })).toBeInTheDocument();
    first.unmount();

    // 2. Booked, not out yet: don't go; no "They didn't show" while the day is not over.
    state.bookings = [{ ...slot(-60), pickup_day: jobLocalDateISO() }];
    const second = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Not out yet. We'll tell you when it's on the porch. Don't go before then.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Step 2 of 4: Time booked" })).toBeInTheDocument();
    expect((await screen.findByText(/Pickup day:/)).textContent).toMatch(/Today/);
    expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
    // BUY-17 (owner 11-03): on the pickup day itself, "I got it" stays greyed out until the porch photo, with the reason.
    expect(await screen.findByRole("button", { name: "I got it" })).toBeDisabled();
    expect(screen.getByText('You can tap "I got it" once the seller posts the porch photo.')).toBeInTheDocument();
    second.unmount();

    // 2b. A1-C2: booked for TOMORROW and not out: no "I got it" yet, and it says when it comes.
    // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   if (!porchReady) { |   if (false) {
    // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const porchReady = !porchBuyer \|\| !!handoverRow.data?.set_out_at; |   const porchReady = !porchBuyer \|\| !!handoverRow.data?.set_out_at \|\| true;
    state.bookings = [{ ...slot(-60), pickup_day: tomorrow }];
    const early = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText('You can tap "I got it" once the seller posts the porch photo.')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I got it" })).toBeDisabled();
    early.unmount();

    // 3. The porch photo is in on the pickup day: pick it up today.
    state.handover = { set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    state.bookings = [{ ...slot(-60), pickup_day: jobLocalDateISO() }];
    const third = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Next: pick it up today")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Step 3 of 4: On the porch" })).toBeInTheDocument();
    third.unmount();

    // 3b. A1-C2: the porch photo is in while it is booked for TOMORROW: the card says the day, and "I got it" is there.
    // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const porchReady = !porchBuyer \|\| !!handoverRow.data?.set_out_at; |   const porchReady = !porchBuyer;
    state.bookings = [{ ...slot(-60), pickup_day: tomorrow }];
    const early3 = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Next: pick it up tomorrow")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "I got it" })).toBeInTheDocument();
    early3.unmount();

    // 4. The seller: put it out that day; no "Out all day" / "Out until" for a day.
    state.handover = { side: "seller" };
    state.bookings = [{ ...slot(-60), pickup_day: tomorrow }];
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Next: put it out tomorrow and post the porch photo")).toBeInTheDocument();
    // A1-C3: the seller is never told "once the seller posts the porch photo".
    // @mutate src/components/declutter/DeclutterPorchDay.tsx | {side === "seller" ? (porchPhotoDayOver({ pickup_day: booked }) && !putOut ? null : t("dpk.sellerDay")) : | {false ? "" :
    expect((await screen.findByText(/Pickup day:/)).textContent).toMatch(/The buyer can come any time that day once you post the porch photo\./);
    expect(document.body.textContent).not.toMatch(/once the seller posts/);
    expect(screen.queryByRole("button", { name: "Out all day" })).toBeNull();
    expect(screen.queryByLabelText("Out until")).toBeNull();
    expect(await openPayoutRule()).toMatch(/the later of the pickup time and your porch photo/);
  });

  it("owner 10-28: before the porch-day migration is live (no days read), the porch card keeps the time picker", async () => {
    state.porchDays = null;
    show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByLabelText("Pick a pickup time")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Book this day" })).toBeNull();
  });

  it("a handed-over pickup reads Done on the tracker", async () => {
    state.handover = { status: "handed_over", confirmed_at: "2026-10-20T15:00:00Z" };
    show([line({ order_status: "handed_over" })]);
    expect(await screen.findByRole("list", { name: "Step 4 of 4: Done" })).toBeInTheDocument();
    expect(screen.getByText("Handed over Tue, Oct 20, 10:00 AM.")).toBeInTheDocument(); // F394: with the time
  });

  // Lead review (71/72): the app's own day + time pickers and a real photo button, never the bare browser controls.
  it("pickup times use the shared DateTimeField and the porch photo is a button, not a bare file box", () => {
    for (const f of ["src/components/declutter/DeclutterBookingPanel.tsx", "src/components/declutter/DeclutterPickupWindows.tsx", "src/components/declutter/DeclutterFoldedTime.tsx"]) {
      const src = blankComments(readFileSync(f, "utf8"));
      expect(src, f).not.toMatch(/type="datetime-local"/);
      expect(src, f).toMatch(/<DateTimeField\b/);
    }
    // The Helpr's Accept picker moved its fallback DateTimeField into DeclutterPickupWindows (TaskPickupTime, 2026-10-28);
    // DeclutterDeliveryViews still never draws a bare datetime box.
    expect(blankComments(readFileSync("src/components/declutter/DeclutterDeliveryViews.tsx", "utf8"))).not.toMatch(/type="datetime-local"/);
    const hv = blankComments(readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8"));
    expect(hv).not.toMatch(/type="datetime-local"/);
    expect(hv).toMatch(/t\("dho\.takePorch"\)/);
  });
});

/**
 * Boards 159 + 160 (Builder 3c): the handover moments are sheets.
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | if (f) setPreview(f); | if (f) photo.mutate({ file: f });
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |         onProblem={() => { setAsking(false); onProblem(); }} |         onProblem={() => setAsking(false)}
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | <li>{t("dhs.ns.firstMiss", { who: whoWords(who) })}</li> | <li>{who} gets one more day.</li>
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | : t("dhs.ns.ifNotPaid")}</li> | : "The sale is cancelled."}</li>
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | onClick={() => file && onSend(file, note.trim())} | onClick={() => file && onSend(file, "")}
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | {h.data.set_out_note && <p | {false && <p
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       const where = await currentPosition();\n      const path | const where = order.side === "buyer" ? await currentPosition() : null;\n      const path
 */
describe("boards 159 + 160: handover sheets", () => {
  beforeEach(() => {
    state.bookings = [];
    state.calls = [];
    state.handover = null;
    vi.spyOn(window, "confirm").mockImplementation(() => { throw new Error("window.confirm used"); });
    Object.assign(URL, { createObjectURL: () => "blob:porch", revokeObjectURL: () => {} });
  });

  it("159 seller, porch: the photo is checked in 'Put it out' and only sent on 'Send photo · it's out'", async () => {
    // Starts now, not in 1 h: the photo day is the slot's local date (Q2626), so a slot 1 h ahead fell on tomorrow
    // after 23:00 and the photo input was not drawn (red on CI, which runs in UTC, from 23:00Z; #4022 shard 5).
    state.bookings = [slot(0)];
    show([line({ handover: "porch", my_side: "seller" })]);
    const input = await screen.findByLabelText(/Photo of the item on your porch/);
    fireEvent.change(input, { target: { files: [new File(["x"], "porch.jpg", { type: "image/jpeg" })] } });
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Take one photo of it where Dana will find it. That photo is the handover.")).toBeInTheDocument();
    expect(within(sheet).getByRole("img", { name: "Your porch photo" })).toBeInTheDocument();
    expect(state.calls).toEqual([]);
    // Q2266: the optional "Where exactly?" note goes with the photo.
    fireEvent.change(within(sheet).getByLabelText(/Where exactly\?/), { target: { value: "  Left side, by the swing " } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Send photo · it's out" }));
    await waitFor(() => expect(state.calls).toContainEqual(["porch_note", "o1", "Left side, by the swing"]));
    expect(state.calls.findIndex((c) => c[0] === "porch_photo")).toBeLessThan(state.calls.findIndex((c) => c[0] === "porch_note"));
    // Anti-lying #1: the seller's "Left on porch" photo is sent with where it was taken, as the buyer's is.
    expect(state.calls.find((c) => c[0] === "porch_photo")?.[3]).toEqual({ lat: 30.45, lng: -91.15 });
  });

  it("Q2266 retake: a photo sent with no note still clears the old note (lh-authz-rls review #1)", async () => {
    // @mutate src/components/declutter/DeclutterHandoverViews.tsx | if (r.result === "set_out") { | if (r.result === "set_out" && note) {
    state.bookings = [slot(0)];
    show([line({ handover: "porch", my_side: "seller" })]);
    fireEvent.change(await screen.findByLabelText(/Photo of the item on your porch/), { target: { files: [new File(["x"], "porch.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Send photo · it's out" }));
    await waitFor(() => expect(state.calls).toContainEqual(["porch_note", "o1", ""]));
  });

  it("Q2266 buyer: the seller's note shows under the porch photo", async () => {
    state.bookings = [slot(-60)];
    state.handover = { set_out_at: "2026-10-20T17:12:00Z", set_out_photo_path: "s1/declutter/handover/o1/p.jpg", set_out_note: "Left side, by the swing" };
    show([line({ handover: "porch" })]);
    expect(await screen.findByText('"Left side, by the swing"')).toBeInTheDocument();
  });

  it("159 buyer: 'Something's not right' closes the sheet and opens the problem form, nothing confirmed", async () => {
    // BUY-17: a porch "I got it" waits for the seller's porch photo; it is in.
    state.bookings = [slot(60)];
    state.handover = { set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    show([line({ handover: "porch" })]);
    // VERIFY 11-20: the card mounts with its booking, so "I got it" enables once the card's own handover read answers.
    await waitFor(() => expect(screen.getByRole("button", { name: "I got it" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "I got it" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Something's wrong with it" }));
    expect(await screen.findByLabelText("What went wrong?")).toBeInTheDocument();
    expect(state.calls).toEqual([]);
  });

  it("160 seller: the live no-show rule (one new booking; a second miss refunds the item price, not the fee; item back on sale)", async () => {
    state.bookings = [slot(16)];
    show([line({ my_side: "seller" })]);
    fireEvent.click(await screen.findByRole("button", { name: "They didn't show" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Dana didn't pick up?")).toBeInTheDocument();
    expect(within(sheet).getByText(/Dana can book one new time before the 7-day pickup deadline/)).toBeInTheDocument();
    expect(within(sheet).getByText(/item price back, and your item goes back on sale/)).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/\b(he|she|him|her)\b/);
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(state.calls).toEqual([]);
  });

  // Deep audit part 2 (B2-2): a free item's no-show sheet promised "the item price back" on $0.
  // @mutate src/components/declutter/DeclutterNoShowAnswer.tsx | who={who} free={order.lines.every((l) => l.price_cents === 0)} pending={report.isPending} | who={who} free={false} pending={report.isPending}
  it("a free item's no-show sheet has no money words", async () => {
    state.bookings = [slot(16)];
    show([line({ my_side: "seller", price_cents: 0, premium_cents: 0, total_cents: 0 })]);
    fireEvent.click(await screen.findByRole("button", { name: "They didn't show" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("A second miss gives them 24 hours to answer. With no answer this pickup is cancelled, and your item is free to ask for again.")).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/price back|everything back|\$/);
  });
});

// Deep audit #6 (B-6): a free claim read like a paid order ("Paid · $0 · You paid $0 · the seller is paid after you
// pick it up"), and the handover words promised a refund window and a payout on $0.
// @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const money = free ? null |   const money = false ? null
// @mutate src/components/declutter/DeclutterPorchHandover.tsx |     handover, side, free, booked: !!slot, |     handover, side, free: false, booked: !!slot,
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | free ? <p className="text-ds-13 text-muted-foreground">{words}</p> : null; | <p className="text-ds-13 text-muted-foreground">{"You're paid 24 hours after the handover. "}{words}</p>;
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |         porch={order.handover === "porch"} free={free} |         porch={order.handover === "porch"}
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | who={who} free={free} pending={pickedUp.isPending} | who={who} pending={pickedUp.isPending}
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {refundRequests && items > 0 && ( |           {refundRequests && (
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {order.side === "seller" && payout && items > 0 && !((holdUnknown | {order.side === "seller" && payout && !((holdUnknown
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | {t(payWords ? "dho.hint.sellerPay" : "dho.hint.seller")} | {t("dho.hint.sellerPay")}
// @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const paid = free ? t("dsl.nx.claimed") : t("dsl.nx.paid"); |   const paid = false ? t("dsl.nx.claimed") : t("dsl.nx.paid");
describe("#6: a free claim never reads like a paid order", () => {
  // No leading \b: textContent runs the step labels together ("DonePaid").
  const MONEY = /paid\b|refund|payout|order total|\$\d/i;
  const free = (over: Record<string, unknown> = {}) => line({ price_cents: 0, premium_cents: 0, total_cents: 0, ...over });
  beforeEach(() => {
    state.bookings = [];
    state.payouts = [];
    state.calls = [];
    state.handover = null;
    state.features = ["declutter_refund_requests"];
  });

  // The tracker reads the ORDER's item total (every line's price), never one line's charge: a bunch that is part free,
  // part paid is a paid order, whichever line comes first.
  it("a part-free order (free line first, paid line second) reads Paid, never Claimed", async () => {
    show([free({ my_side: "seller" }), line({ line_id: "l2", item_id: "i2", item_title: "Brass lamp", my_side: "seller", price_cents: 2000, total_cents: 2135 })]);
    const card = (await screen.findByText(/Brass lamp/)).closest("article")!;
    await waitFor(() => expect(within(card).getAllByText(/^Paid/).length).toBeGreaterThan(0));
    expect(card.textContent).not.toMatch(/Spoken for/);
  });

  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | const doneWhen1 = side === "seller" && at === 1 && slot ? { ...doneWhen0, by: null } : doneWhen0; | const doneWhen1 = doneWhen0;
  it("each side, each pickup kind and step: the card and its sheets have no money words, and the first step says Claimed", async () => {
    let read = 0;
    for (const handover of ["porch", "pickup_home"] as const) {
      for (const side of ["buyer", "seller"] as const) {
        // slot(m) is m minutes AGO: none, 30 minutes ago (pickup time passed), in an hour.
        for (const at of [null, 30, -60] as const) {
          state.bookings = at === null ? [] : [{ ...slot(at), porch_mode: handover === "porch" ? "all_day" : null }];
          const { container, unmount } = show([free({ handover, my_side: side })]);
          const card = (await screen.findByText("Spoken for")).closest("article")!;
          // Wait for the booking read: a booked door pickup moves to its second step.
          // Polish audit 11-27 #12 (date once): the seller's Next line no longer repeats the booked time the booking
          // panel's "Pickup:" line says right below it.
          if (at !== null && handover === "pickup_home") await waitFor(() => expect(card.textContent).toMatch(side === "buyer" ? /Pickup .* · seller's home/ : at > 0 ? /The pickup time passed\. Tap Picked up if they came, or They didn't show\./ : /Next: have it ready at the door/));
          if (at !== null && handover === "pickup_home" && side === "seller") expect(card.textContent).not.toMatch(/ready at the door · Pickup /);
          const name = side === "buyer" ? "I got it" : "Picked up";
          // BUY-17: a porch buyer's "I got it" waits for the porch photo (none here), so it is greyed out, never opened.
          const acts = side === "buyer" ? at !== null && handover !== "porch" : handover === "pickup_home" && at === 30;
          const action = acts ? await within(card).findByRole("button", { name }) : null;
          expect(card.textContent, `${handover} ${side} ${at}`).not.toMatch(MONEY);
          expect(within(card).getAllByText(/Spoken for/).length).toBeGreaterThan(0);
          expect(container.querySelector("article")).toBe(card);
          if (action) {
            fireEvent.click(action);
            const sheet = await screen.findByRole("dialog");
            expect(sheet.textContent, `${handover} ${side} ${at} sheet`).not.toMatch(MONEY);
            read++;
          }
          read++;
          unmount();
        }
      }
    }
    // 2 kinds x 2 sides x 3 steps, plus the sheets that open (buyer I got it, seller door Picked up).
    expect(read).toBeGreaterThan(13);
  });

  it("handed over: no refund panel and no payout line on a free claim; a paid order keeps both", async () => {
    state.handover = { status: "handed_over", confirmed_at: "2026-10-20T15:00:00Z" };
    state.payouts = [{ order_id: "o1", amount_cents: 0, items_cents: 0, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, status: "nothing_due" }];
    const a = show([free({ order_status: "handed_over" })]);
    expect(await screen.findByText(/^Handed over Tue, Oct 20, 10:00 AM\.$/)).toBeInTheDocument(); // F394: with the time
    expect(screen.queryByText("Refund panel")).toBeNull();
    a.unmount();
    const b = show([free({ order_status: "handed_over", my_side: "seller" })]);
    expect(await screen.findByText(/^Handed over Tue, Oct 20, 10:00 AM\.$/)).toBeInTheDocument(); // F394: with the time
    expect(b.container.querySelector("article")?.textContent).not.toMatch(MONEY);
    b.unmount();
    state.payouts = [{ order_id: "o1", amount_cents: 4000, items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, status: "pending" }];
    // Payout setup offered (payout_setup on): the no-account line says to set it up; paused, it never does.
    const before = state.features;
    state.features = [...before, "payout_setup"];
    show([line({ order_status: "handed_over", my_side: "seller" })]);
    expect(await screen.findByText("Refund panel")).toBeInTheDocument();
    // Awaited: the payout read and the refund panel's lazy chunk settle in either order.
    expect(await screen.findByText(/^You get \$40 once you add your bank\.$/)).toBeInTheDocument(); // the mock user has no payout account
    state.features = before;
  });
});

// #51 (audit 2026-10-28): a seller-delivery card showed "Report a problem" twice, the panel's own button and the
// problem form's. One button; it opens the one form.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | onOpenChange={setProblemOpen} trigger={false} /> | onOpenChange={setProblemOpen} />
describe("#51: one Report a problem on a seller-delivery card", () => {
  it("the card has one Report a problem button, and it opens the form", async () => {
    for (const side of ["buyer", "seller"] as const) {
      const { unmount } = show([line({ handover: "seller_delivery", my_side: side, delivery_cents: 1500 })]);
      await screen.findByText("Seller delivery panel");
      expect(screen.getAllByRole("button", { name: "Report a problem" })).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
      expect(await screen.findByLabelText("What went wrong?")).toBeInTheDocument();
      unmount();
    }
  });

  it("other cards keep the form's own button", async () => {
    show([line({ handover: "delivery", delivery_task_id: "t1", delivery_cents: 2400 })]);
    expect(await screen.findAllByRole("button", { name: "Report a problem" })).toHaveLength(1);
  });
});

// Deep audit #2: the buyer booked with a free date and a 12-hour wheel, and the server refused any time outside the
// seller's pickup times, which were never shown. The buyer now picks a day chip, then a time chip, every one inside
// the seller's windows and before the deadline (pickupSlots.ts, tested on its own in declutterPickupSlots.test.ts).
// @mutate src/components/declutter/DeclutterBookingPanel.tsx | <PickupSlotPicker orderId={order.orderId} value={slot} onPick={setSlot} | <PickupSlotPicker orderId={order.orderId} value={slot} onPick={() => {}}
describe("#2: the buyer books from the seller's pickup times", () => {
  const windows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00:00", ends: "11:00:00" }));
  beforeEach(() => {
    state.bookings = [];
    state.calls = [];
    state.handover = null;
  });

  it("day chips, then that day's time chips; Book sends the chosen slot", async () => {
    const latestPickupAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    state.windows = { windows, latestPickupAt };
    show([line()]);
    const picker = await screen.findByTestId("declutter-slot-picker");
    expect(picker).toHaveTextContent("The seller's pickup times: Sun–Sat 9–11 AM");
    expect(screen.queryByLabelText("Pickup time")).toBeNull();
    const days = pickupDays(windows, Date.now(), Date.parse(latestPickupAt));
    const dayChips = within(screen.getByRole("group", { name: "Pickup day" })).getAllByRole("button");
    expect(dayChips.map((b) => b.textContent)).toEqual(days.map((d) => d.label));
    const book = screen.getByRole("button", { name: "Book" });
    expect(book).toBeDisabled();
    fireEvent.click(dayChips[1]);
    const times = within(screen.getByRole("group", { name: `Pickup time on ${days[1].label}` })).getAllByRole("button");
    expect(times.map((b) => b.textContent)).toEqual(["9:00 AM", "9:30 AM", "10:00 AM", "10:30 AM"]);
    fireEvent.click(times[2]);
    expect(times[2]).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(book);
    await waitFor(() => expect(state.calls).toContainEqual(["book", "o1", days[1].slots[2].iso]));
  });

  // Deep audit 11-22 #48: with no times it showed a dead, disabled "Book" under "No pickup times are open"; now no Book.
  // @mutate src/components/declutter/DeclutterBookingPanel.tsx |           actions={booked ? null : buttons} />\n        {booked && buttons} |           />\n        {buttons}
  // @mutate src/components/declutter/DeclutterPickupWindows.tsx |       </div>\n      {actions}\n    </div> |       </div>\n    </div>
  it("no open slot before the deadline: says so, and offers no Book", async () => {
    state.windows = { windows, latestPickupAt: new Date(Date.now() + 60_000).toISOString() };
    show([line()]);
    // DEC-158 (fix queue 12-03 Q1-06): the door buyer is told to report it below (no dead "Message the seller").
    expect(await screen.findByTestId("declutter-no-pickup-slots")).toHaveTextContent("Report it below and we'll sort it out.");
    expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
  });

  // DEC-182 (deep audit 12-03, small call S6): the seller's one move opens their OWN times as chips, with the buyer's
  // deadline, never the free date-and-time box (any hour, no deadline shown). Proof: src/test/fixQueue1203/q4-29-booking.test.tsx.
  it("the seller's one move is folded too and opens the seller's own times with the buyer's deadline (DEC-182)", async () => {
    state.windows = { windows, latestPickupAt: new Date(Date.now() + 7 * 86_400_000).toISOString() };
    state.bookings = [slot(-120)];
    show([line({ my_side: "seller" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
    const picker = await screen.findByTestId("declutter-slot-picker");
    expect(picker.textContent).toMatch(/Your pickup times: .* · before /);
  });

  it("the buyer's one move is folded too (#32) and opens the seller's times (#2)", async () => {
    const latestPickupAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    state.windows = { windows, latestPickupAt };
    state.bookings = [slot(-120)];
    show([line()]);
    expect(screen.queryByTestId("declutter-slot-picker")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
    await screen.findByTestId("declutter-slot-picker");
    const days = pickupDays(windows, Date.now(), Date.parse(latestPickupAt));
    const times = within(screen.getByRole("group", { name: `Pickup time on ${days[0].label}` })).getAllByRole("button");
    fireEvent.click(times[0]);
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(state.calls).toContainEqual(["book", "o1", days[0].slots[0].iso]));
  });
});

// Owner 2026-10-29 (audit 1028 D2-9): nobody cancels a paid order, and "Report a problem" is not offered while the
// order waits for pickup. Its button shows once the booked pickup is over (the "They didn't show" moment: 15 minutes
// after a booked time, the end of a porch day). The one exception: the place has no pickup times left (LEAD-PLACE-TIMES; was: no pickup days
// left), so the buyer cannot book at all. The "I got it" sheet's "Something's not right" (the handover itself) still opens the form (159).
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |  trigger={!porchOutBuyer && pickupTimeOver(booking, Date.now(), porchSeller, porchBuyerCard)} quiet={sellerNextFirst} /> |  quiet={sellerNextFirst} />
// @mutate src/components/declutter/DeclutterPorchDay.tsx |   return !!from && now >= new Date(from).getTime() + 15 * 60_000; |   return !!from && now >= new Date(from).getTime();
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | noTimes={order.side === "buyer" ? <ProblemForm | noTimes={false ? <ProblemForm
describe("D2-9: no Report a problem while the order waits for pickup", () => {
  // Louisiana's days: a porch day, and the porch seller's slot day, end at Louisiana's midnight as the server ends them
  // (noShowFrom, FTU-0832), whatever the device's zone.
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const now = new Date();
  const today = jobLocalDateISO(0, now);
  const yesterday = jobLocalDateISO(-1, now);
  const tomorrow = jobLocalDateISO(1, now);
  beforeEach(() => {
    state.calls = [];
    state.payouts = [];
    state.handover = null;
    state.meetup = null;
    state.porchDays = [tomorrow];
  });

  it("each pickup kind and side: hidden before booking and during the booked time, shown once it is over", async () => {
    // Q2627: the porch SELLER's moment is the end of the porch window (no "out until": the end of the slot's day).
    // A slot that began on Louisiana's previous day has its porch window over at midnight, so within 16 minutes after
    // midnight even the "5 min in" slot is over for the porch seller (CI, UTC, 00:03Z on 2026-11-08). Read "today" now,
    // not when the file loaded, and give both slots the same day test.
    const todayNow = key(new Date());
    const slotDayOver = key(new Date(Date.now() - 16 * 60_000)) !== todayNow;
    const slot5DayOver = key(new Date(Date.now() - 5 * 60_000)) !== todayNow;
    const cases: { name: string; handover: string; booking: unknown; offered: boolean; sellerOffered?: boolean; buyerOffered?: boolean }[] = [];
    for (const handover of ["pickup_home", "porch"]) {
      cases.push({ name: `${handover}, not booked`, handover, booking: null, offered: false });
      cases.push({ name: `${handover}, booked time 5 min in`, handover, booking: slot(5), offered: false, sellerOffered: handover === "porch" ? slot5DayOver : false });
      cases.push({ name: `${handover}, booked time in an hour`, handover, booking: slot(-60), offered: false });
      // FTUD-72: the porch BUYER waits for the 30-minute window's end too (16 min in: not yet; 31 min in: over).
      cases.push({ name: `${handover}, booked time 16 min in`, handover, booking: slot(16), offered: true, sellerOffered: handover === "porch" ? slotDayOver : true, buyerOffered: handover !== "porch" });
      if (handover === "porch") cases.push({ name: "porch, booked time 31 min in", handover, booking: slot(31), offered: true, sellerOffered: key(new Date(Date.now() - 31 * 60_000)) !== todayNow });
    }
    // slot(0), not slot(60): the porch seller's moment is the end of the slot's day (Q2627), so a slot that began an
    // hour ago fell on yesterday from 00:00 to 01:00 local and the seller was offered the button.
    cases.push({ name: "porch day today", handover: "porch", booking: { ...slot(0), pickup_day: today }, offered: false });
    cases.push({ name: "porch day tomorrow", handover: "porch", booking: { ...slot(-600), pickup_day: tomorrow }, offered: false });
    cases.push({ name: "porch day yesterday", handover: "porch", booking: { ...slot(60 * 30), pickup_day: yesterday }, offered: true });
    let hidden = 0;
    for (const c of cases) {
      for (const side of ["buyer", "seller"] as const) {
        state.bookings = c.booking ? [c.booking] : [];
        const { unmount } = show([line({ handover: c.handover, my_side: side, porch_ok: true })]);
        await screen.findByText(/Oak chair/);
        // Wait for the reads the answer depends on: the booking, and on a porch-day card the seller's days.
        if (c.booking) await screen.findByText(/Pickup( day)?:/);
        // LEAD-PLACE-TIMES: only a day already booked keeps the day card (a new porch booking is a time).
        const dayCard = c.handover === "porch" && !!c.booking && "pickup_day" in (c.booking as object);
        if (dayCard) expect((await screen.findAllByText(/pick a pickup day|Pickup day:/i)).length).toBeGreaterThan(0);
        const offered = !!screen.queryByRole("button", { name: "Report a problem" });
        const want = side === "seller" && c.sellerOffered !== undefined ? c.sellerOffered : side === "buyer" && c.buyerOffered !== undefined ? c.buyerOffered : c.offered;
        expect(`${c.name} (${side}): ${offered}`).toBe(`${c.name} (${side}): ${want}`);
        if (!offered) hidden++;
        unmount();
      }
    }
    expect(hidden).toBeGreaterThan(9);
  });

  // Q2627 (audit 1102c R2): the item is "out until" a time. While it is out, the seller has no "They didn't show" and
  // no "Report a problem" (the server refuses the no-show until porch_until: declutter_report_no_show); after it, both.
  // @mutate src/components/declutter/DeclutterPorchDay.tsx |   if (porchSeller) { |   if (false) {
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const porchSeller = order.handover === "porch" && order.side === "seller"; |   const porchSeller = false;
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | trigger={!porchOutBuyer && pickupTimeOver(booking, Date.now(), porchSeller, porchBuyerCard)} quiet= | trigger={!porchOutBuyer && pickupTimeOver(booking)} quiet=
  // @mutate src/components/declutter/DeclutterPorchDay.tsx | const until = booking.porch_until ? new Date(booking.porch_until) : | const until = false ? new Date(booking.porch_until ?? "") :
  // @mutate src/components/declutter/DeclutterPorchOutTime.tsx | {!(booking.porch_until && booking.porch_mode !== "all_day" && !posted) && <p | {<p
  it("Q2627: porch out until a time: the seller's They didn't show and Report a problem wait until it is over", async () => {
    // The slot started 2 hours before now; the pickup reads its LOUISIANA day against now, so from 00:00 to 02:00 Central
    // the slot fell on yesterday and the porch-photo line never came (red on CI, run 48941823860, 2026-12-12 07:07 UTC).
    // "now" is pinned to a Central midday, Wed 2026-03-04 12 PM CST. Only Date is faked: findBy keeps real timers.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-04T18:00:00Z"));
    onTestFinished(() => { vi.useRealTimers(); });
    const outUntil = (minsFromNow: number) => ({ ...slot(120), porch_mode: "until", porch_until: new Date(Date.now() + minsFromNow * 60_000).toISOString() });
    let checked = 0;
    for (const [mins, offered] of [[60, false], [-20, true]] as const) {
      state.bookings = [outUntil(mins)];
      const { unmount } = show([line({ handover: "porch", my_side: "seller", porch_ok: true })]);
      await screen.findByText(/Pickup( day)?:/);
      // Area 06 M4 (design audit 11-18): before the porch photo the booked line names the time, so "You said it's out
      // until <time>" is not repeated (the Out until button stays to change it).
      expect(screen.getByRole("button", { name: /Out until a time/ })).toBeInTheDocument();
      expect(screen.queryByText(/You said it's out until/)).toBeNull();
      // DEC-156 (fix queue 12-03 Q1-06): with no porch photo yet, the no-show moment shows "post the porch photo first"
      // in place of They didn't show (porch_photo_first on the server); before it, neither.
      if (offered) expect(await screen.findByText(/Post the porch photo when you put it out\. Then/)).toBeInTheDocument();
      else expect(screen.queryByText(/Post the porch photo when you put it out\. Then/)).toBeNull();
      expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
      expect(`${mins}: ${!!screen.queryByRole("button", { name: "Report a problem" })}`).toBe(`${mins}: ${offered}`);
      checked++;
      unmount();
    }
    expect(checked).toBeGreaterThan(1);
  });

  // LEAD-PLACE-TIMES: a new porch order books a TIME, so "none left" is the time picker's "No pickup times are open"
  // (the place has no hours before the deadline); the buyer, who cannot book, can still report it there.
  // @mutate src/components/declutter/DeclutterBookingPanel.tsx | noTimes={booked ? null : noTimes} | noTimes={null}
  // @mutate src/components/declutter/DeclutterPickupWindows.tsx | : t("dpk.w.none")}</p>{noTimes}</div>; | : t("dpk.w.none")}</p></div>;
  it("no pickup times left at the place: the porch buyer, who cannot book, can still report it", async () => {
    state.windows = { windows: [], latestPickupAt: new Date(Date.now() + 60_000).toISOString() };
    state.bookings = [];
    show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText(/None of the seller's pickup times are open before your pickup deadline/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
    expect(await screen.findByLabelText("What went wrong?")).toBeInTheDocument();
  });

  // Night audit sold states #8: the seller moving a porch day with none left read the buyer's line ("The seller has no
  // pickup days left before your 7-day pickup deadline"). Only the booked day left counts as none (it was an empty row).
  // @mutate src/components/declutter/DeclutterPorchDay.tsx |                 {side === "seller"\n | {false\n
  // @mutate src/components/declutter/DeclutterPorchDay.tsx |   const otherDays = (days.data ?? []).filter((d) => d !== booked); |   const otherDays = days.data ?? [];
  it("sold states #8: a seller with no other day left reads their own line", async () => {
    const today = new Date();
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const tomorrow = key(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
    state.porchDays = [tomorrow];
    state.bookings = [{ ...slot(-60 * 24), pickup_day: tomorrow }];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    fireEvent.click(await screen.findByRole("button", { name: "Pick another day (once)" }));
    expect(await screen.findByText("You have no pickup days left before the buyer's 7-day pickup deadline.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/The seller has no pickup days left/);
    expect(screen.queryByRole("group", { name: "Pickup days" })).toBeNull();
  });
});

// Audit 1028 part 2, D2-11 and D2-8: the problem reasons fit who reports and when (problemReasons.ts). After the booked
// time with nothing handed over, the buyer can say they didn't get it, never "damaged"; from the "I got it" sheet (the
// item in front of them) never "I didn't get it"; the seller never gets the buyer's reasons.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | stage={atPorch ? "porchOut" : atHandover ? "handover" : "waiting"} | stage="waiting"
// @mutate src/components/declutter/DeclutterProblemForm.tsx |   const reasons = PROBLEM_REASONS[side][stage]; |   const reasons = PROBLEM_REASONS.buyer.delivery;
// @mutate src/components/declutter/problemReasons.ts |     waiting: [["not_received", "I didn't get it"], ["safety", "I felt unsafe"], ["other", "Something else"]], |     waiting: [["not_received", "I didn't get it"], ["damaged", "It's damaged"], ["safety", "I felt unsafe"], ["other", "Something else"]],
describe("D2-11 / D2-8: problem reasons fit the side and the stage", () => {
  beforeEach(() => {
    state.calls = [];
    state.handover = null;
    state.porchDays = null;
  });
  const options = () => within(screen.getByRole("radiogroup", { name: "What went wrong?" })).getAllByRole("radio").map((o) => o.textContent);

  // DEC-249 / FTU-0809 (Q4-96): while "They didn't show" is on the card the form leaves out the no-show reason (that
  // button is the way to say it). Once it is gone (here: the seller's "Picked up", seller_confirmed_at) it is back.
  it("after the booked time, nothing handed over: the buyer's reasons start with I didn't get it, no damage words", async () => {
    state.bookings = [slot(20)];
    state.handover = { seller_confirmed_at: new Date(Date.now() - 10 * 60_000).toISOString() };
    show([line()]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    await waitFor(() => expect(options()).toEqual(["I didn't get it", "I felt unsafe", "Something else"]));
  });

  it("DEC-249: with They didn't show on the card, the buyer's form leaves out I didn't get it and points to the button", async () => {
    state.bookings = [slot(20)];
    show([line()]);
    expect(await screen.findByRole("button", { name: "They didn't show" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
    await waitFor(() => expect(options()).toEqual(["I felt unsafe", "Something else"]));
    expect(document.querySelector("[data-problem-use-no-show]")).not.toBeNull();
  });

  it("the seller gets their own reasons, never the buyer's", async () => {
    state.bookings = [slot(20)];
    state.handover = { seller_confirmed_at: new Date(Date.now() - 10 * 60_000).toISOString() };
    show([line({ my_side: "seller" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    await waitFor(() => expect(options()[0]).toBe("The buyer didn't come"));
    const o = options();
    expect(o[0]).toBe("The buyer didn't come");
    for (const buyerReason of ["I didn't get it", "It's damaged", "It isn't as described"]) expect(o).not.toContain(buyerReason);
    expect(o.length).toBeGreaterThan(1);
  });

  it("from the I got it sheet (the item in front of the buyer): damage reasons, never I didn't get it", async () => {
    state.bookings = [slot(60)];
    state.handover = { set_out_at: new Date().toISOString(), set_out_photo_path: "s1/declutter/handover/o1/out.jpg" };
    show([line({ handover: "porch" })]);
    // VERIFY 11-20: the card mounts with its booking, so "I got it" enables once the card's own handover read answers.
    await waitFor(() => expect(screen.getByRole("button", { name: "I got it" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "I got it" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Something's wrong with it" }));
    await screen.findByLabelText("What went wrong?");
    expect(options()).toEqual(["It isn't as described", "It's damaged", "I felt unsafe", "Something else"]);
  });
});

// Audit 1b D2-2 (1b-problem-after-375, 1b-s-order-afterprob-p1-1440): after "Report a problem" neither card said a
// problem was open. The buyer was still asked to pick a day, offered "Book" and a second "Report a problem"; the
// seller was still told "You get $12 once the sale is final" while the money was held.
// (The buyer's card WITH its Buying view, `problem && view`, is proved in buyingOrders.test.tsx: this file renders no views.)
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {problem && !view && <ProblemOpenNote problem={problem} side={order.side} answered={!!handoverRow.data?.no_show_reported_at} delivery={order.handover === "seller_delivery"} otherSideAdded={otherSideAdded} />} |
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {problem ? null : noShowWaiting ? <BookingPanel order={order} booking={booking} frozen /> : order.handover === "porch" |           {false ? null : noShowWaiting ? <BookingPanel order={order} booking={booking} frozen /> : order.handover === "porch"
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | <DeclutterRefundPanel orderId={order.orderId} who={who} problemOpen={!!problem} tookBack={tookBack} /> | <DeclutterRefundPanel orderId={order.orderId} who={who} problemOpen={!!problem} tookBack={tookBack} /><ProblemForm orderId={order.orderId} side={order.side} stage="handover" triggerLabel={t("dho.askLook")} />
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | const report = !problem && !tookBack ? <ProblemForm | const report = true ? <ProblemForm
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | const noShow = booking?.slot_start && !problem | const noShow = booking?.slot_start && true
// @mutate src/components/declutter/declutterPayoutWords.ts | if (problemOpen && payout.status === "pending") return | if (false) return
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | {payoutLine(payout, !!problem, { | {payoutLine(payout, false, {
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const { problems, settled: problemsSettled, answered: problemsAnswered } = useOpenProblemsRead(ids); |   const problems = new Map<string, OpenProblem>(); const problemsSettled = true; const problemsAnswered = true;
// @mutate src/components/declutter/DeclutterPorchHandover.tsx |         : problemOpen\n | : false\n
// @mutate src/components/declutter/DeclutterPorchHandover.tsx | : problemOpen && !done ? { who: "info", text: problemOnHold() }\n        : side === "seller" | : false ? { who: "info", text: problemOnHold() }\n        : side === "seller"
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | problemOpen={!!problem}\n          refunded={fullRefund}\n          part= | refunded={fullRefund}\n          part=
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | (problem_open).\n    if (anyProblem) return null;\n | (problem_open).\n

describe("D2-2: an open problem shows on both cards", () => {
  const damaged = { id: "p1", order_id: "o1", reporter_side: "buyer", reason: "damaged" };
  beforeEach(() => {
    state.bookings = [];
    state.payouts = [];
    state.calls = [];
    state.handover = null;
    state.porchDays = null;
    state.windows = null;
    state.problems = [];
    state.features = ["declutter_refund_requests"];
  });

  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | done \|\| problemOpen ? null : after | done ? null : after
  it("the buyer: told a problem is open with its reason, and offered no booking and no second report", async () => {
    // Before: the same card books and reports.
    const before = show([line({ handover: "pickup_home" })]);
    expect(await screen.findByRole("button", { name: "Book" })).toBeInTheDocument();
    expect(screen.queryByText("Problem reported. We're looking at it.")).toBeNull();
    before.unmount();
    state.problems = [damaged];
    state.paid = { o1: 4470 };
    show([line({ handover: "pickup_home" })]);
    expect(await screen.findByText("Problem reported. We're looking at it.")).toBeInTheDocument();
    expect(screen.getByText(/Damaged, reported by you\. Nobody is paid until we decide\./)).toBeInTheDocument();
    expect(screen.getByText("On hold until the problem is decided.")).toBeInTheDocument();
    // NIGHT-BUYINGopenpr-8: the money line says only what was paid; "the seller is paid after you pick it up" sat right
    // above "Nobody is paid until we decide."
    expect((await screen.findByText(/You paid/)).textContent).toBe("You paid $44.70.");
    expect(screen.queryByText(/The seller is paid after you/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
    expect(screen.queryByLabelText("Pick a pickup time")).toBeNull();
    expect(screen.queryByRole("button", { name: "Report a problem" })).toBeNull();
  });

  // NIGHT-BUYINGopenpr-6: a held order said nothing of what happens next. Both sides, any reporter, are told the next
  // step inside the note; no time is promised (nothing on the server sets one).
  // @mutate src/components/declutter/DeclutterProblemOpen.tsx |       <p className="text-muted-foreground" data-problem-next="">{PROBLEM_NEXT}</p> |
  it("openpr-6: a held order says what happens next, on both sides, with no time promised", async () => {
    state.problems = [damaged];
    for (const my_side of ["buyer", "seller"] as const) {
      const r = show([line({ my_side })]);
      const note = (await screen.findByText("Problem reported. We're looking at it.")).closest("[data-problem-open]") as HTMLElement;
      expect(within(note).getByText("Next: we read both sides, then send you both a notice with what we decide.")).toBeInTheDocument();
      expect(note.textContent).not.toMatch(/\d+ (hours?|days?)|within|by tomorrow/i);
      r.unmount();
    }
  });

  // @mutate src/components/declutter/DeclutterProblemOpen.tsx | {side === "seller" ? reported : `${reported} ${t("dpr.nobodyPaid")}`} | {side === "seller" ? `${reported} Your money is held until they decide.` : `${reported} ${t("dpr.nobodyPaid")}`}
  it("the seller: the reason and who reported it, and the money is held, not 'once the sale is final'", async () => {
    state.problems = [damaged];
    state.bookings = [slot(-120)];
    state.handover = { side: "seller" };
    show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    expect(await screen.findByText("Problem reported. We're looking at it.")).toBeInTheDocument();
    // NIGHT-BUYINGopenpr-8: the money is said held ONCE, by the money line with its amount; the note says only what
    // was reported and by whom (it said "Your money is held until they decide." too).
    expect(screen.getByText("Damaged, reported by the buyer.")).toBeInTheDocument();
    expect((await screen.findByText(/waits until we decide/)).textContent)
      .toBe("Your $40 waits until we decide.");
    // The money is said waiting ONCE (#60 reworded "is held while Louisiana Helpr looks at the problem").
    expect(document.body.textContent?.match(/\bheld\b|waits until we decide/gi) ?? []).toHaveLength(1);
    expect(screen.queryByText(/once the sale is final/)).toBeNull();
    // NIGHT-BUYINGopenpr-4: nor "You're paid 24 hours after the handover" under it, while the money is held.
    expect(screen.queryByText(/You're paid 24 hours after the handover/)).toBeNull();
    expect(screen.queryByText(/the later of the pickup time and your porch photo/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Report a problem" })).toBeNull();
  });

  it("a booked pickup: no They didn't show while a problem is open (the server refuses it: problem_open)", async () => {
    state.bookings = [slot(20)];
    const before = show([line()]);
    expect(await screen.findByRole("button", { name: "They didn't show" })).toBeInTheDocument();
    before.unmount();
    state.problems = [damaged];
    show([line()]);
    await screen.findByText("Problem reported. We're looking at it.");
    expect(screen.queryByRole("button", { name: "They didn't show" })).toBeNull();
  });

  it("the booked pickup is over (D2-9 offers Report a problem): no second report while one is open", async () => {
    state.bookings = [slot(120)];
    const before = show([line()]);
    expect(await screen.findByRole("button", { name: "Report a problem" })).toBeInTheDocument();
    before.unmount();
    state.problems = [damaged];
    show([line()]);
    await screen.findByText("Problem reported. We're looking at it.");
    expect(screen.queryByRole("button", { name: "Report a problem" })).toBeNull();
  });

  it("handed over: the payout says it is held, and the refund panel gets no second report", async () => {
    state.handover = { status: "handed_over", confirmed_at: "2026-10-20T15:00:00Z" };
    state.payouts = [{ order_id: "o1", amount_cents: 4000, items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, status: "pending" }];
    const before = show([line({ order_status: "handed_over" })]);
    await screen.findByText("Refund panel");
    // DEC-250: the panel asks us itself (one tap); no report form sits beside it.
    expect(screen.queryByRole("button", { name: "Ask Louisiana Helpr to look" })).toBeNull();
    before.unmount();
    state.problems = [damaged];
    const buyer = show([line({ order_status: "handed_over" })]);
    expect(await screen.findByText("Problem reported. We're looking at it.")).toBeInTheDocument();
    expect(screen.getByText("Refund panel")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ask Louisiana Helpr to look" })).toBeNull();
    buyer.unmount();
    show([line({ order_status: "handed_over", my_side: "seller" })]);
    expect(await screen.findByText(/It's held while Louisiana Helpr looks at the problem\./)).toBeInTheDocument();
    expect(screen.queryByText(/paid on/)).toBeNull();
  });
});

// Audit 1030 DB-2 (live run A): with a problem report open, Details still offered the buyer "I got it", which then
// failed (the server refuses it: problem_open). The card now offers no "I got it" while a problem is open, on a
// pickup, a meetup, a porch pickup or a seller delivery (the panel is told). T9: nor the seller's "Picked up": the server
// refuses that too on any open problem, the 60-day one included.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |   if (problemOpen) {\n    return porchBuyer | if (false) {\n    return porchBuyer
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | who={who} problemOpen={!!problem && problem.reporter_side !== "system"} onProblem={() => { setAtHandover(true); | who={who} problemOpen={false} onProblem={() => { setAtHandover(true);
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | onProblem={() => setProblemOpen(true)} problemOpen={!!problem && problem.reporter_side !== "system"} /> | onProblem={() => setProblemOpen(true)} />
describe("DB-2: no I got it while a problem is open", () => {
  const damaged = { id: "p1", order_id: "o1", reporter_side: "buyer", reason: "damaged" };
  beforeEach(() => {
    state.bookings = [];
    state.payouts = [];
    state.calls = [];
    state.handover = null;
    state.porchDays = null;
    state.windows = null;
    state.problems = [];
    state.meetup = null;
    state.features = [];
  });

  for (const handover of ["pickup_home", "meetup"] as const) {
    it(`${handover}, the pickup time has come: the buyer's I got it is gone while a problem is open`, async () => {
      state.bookings = [slot(5)];
      const before = show([line({ handover })]);
      expect(await screen.findByRole("button", { name: "I got it" })).toBeInTheDocument();
      before.unmount();
      state.problems = [damaged];
      show([line({ handover })]);
      await screen.findByText("Problem reported. We're looking at it.");
      expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
    });
  }

  it("T9: the seller's Picked up is gone while any problem is open, the 60-day one too", async () => {
    state.bookings = [slot(5)];
    const before = show([line({ my_side: "seller" })]);
    expect(await screen.findByRole("button", { name: "Picked up" })).toBeInTheDocument();
    before.unmount();
    for (const p of [damaged, { id: "p2", order_id: "o1", reporter_side: "system", reason: "other" }]) {
      state.problems = [p];
      const r = show([line({ my_side: "seller" })]);
      await screen.findByText("Problem reported. We're looking at it.");
      expect(screen.queryByRole("button", { name: "Picked up" })).toBeNull();
      r.unmount();
    }
  });

  it("T9: a no-show report the seller answered says the buyer reported and the seller answered, on both cards", async () => {
    state.bookings = [slot(30)];
    state.problems = [{ id: "p3", order_id: "o1", reporter_side: "buyer", reason: "no_show" }];
    state.handover = { no_show_reported_at: "2026-10-30T12:00:00Z", no_show_answer_by: "2026-10-31T12:00:00Z" };
    const seller = show([line({ my_side: "seller" })]);
    expect(await screen.findByText(/The buyer reported you didn't show, and you answered\./)).toBeInTheDocument();
    expect(screen.queryByText(/reported by you/)).toBeNull();
    seller.unmount();
    show([line({ my_side: "buyer" })]);
    expect(await screen.findByText(/You reported the seller didn't show, and the seller answered\./)).toBeInTheDocument();
  });

  it("T9: during the seller's 24 hours the pickup time stands: no move, and no 'if you miss it'", async () => {
    state.bookings = [slot(30)];
    const before = show([line({ my_side: "buyer" })]);
    expect(await screen.findByRole("button", { name: "Move the pickup" })).toBeInTheDocument();
    expect(screen.getByTestId("declutter-no-show-warning")).toBeInTheDocument();
    before.unmount();
    state.handover = { no_show_reported_at: "2026-10-30T12:00:00Z", no_show_answer_by: "2026-10-31T12:00:00Z" };
    for (const my_side of ["buyer", "seller"] as const) {
      const r = show([line({ my_side })]);
      await screen.findByText(/^If they don't, you get|^Answer by/);
      expect(screen.getByText(/^Pickup:/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Move the pickup" })).toBeNull();
      expect(screen.queryByTestId("declutter-no-show-warning")).toBeNull();
      r.unmount();
    }
  });

  // NIGHT-BUYINGopenpr-7: "Pick a daytime slot. Bring someone with you" showed under a held no-show order, both sides.
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.handover === "pickup_home" && !problem && !noShowWaiting && <DoorPickupTips | {order.handover === "pickup_home" && !problem && <DoorPickupTips
  // @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.handover === "pickup_home" && !problem && !noShowWaiting && <DoorPickupTips | {order.handover === "pickup_home" && !noShowWaiting && <DoorPickupTips
  it("openpr-7: a held door-pickup order shows no pickup tips, on either side", async () => {
    state.bookings = [slot(30)];
    const before = show([line({ my_side: "buyer" })]);
    expect(await screen.findByText("Before you meet")).toBeInTheDocument();
    before.unmount();
    // The seller's 24 hours after a no-show report (no problem row read yet).
    state.handover = { no_show_reported_at: "2026-10-30T12:00:00Z", no_show_answer_by: "2026-10-31T12:00:00Z" };
    for (const my_side of ["buyer", "seller"] as const) {
      const r = show([line({ my_side })]);
      await screen.findByText(/^If they don't, you get|^Answer by/);
      expect(screen.queryByText("Before you meet")).toBeNull();
      expect(screen.queryByText(/Bring someone with you|Have someone home with you/)).toBeNull();
      r.unmount();
    }
    // A problem open, no no-show report.
    state.handover = null;
    state.problems = [damaged];
    for (const my_side of ["buyer", "seller"] as const) {
      const r = show([line({ my_side })]);
      await screen.findByText("Problem reported. We're looking at it.");
      expect(screen.queryByText("Before you meet")).toBeNull();
      r.unmount();
    }
  });

  it("porch, not out yet: no 'You can tap I got it' promise while a problem is open", async () => {
    state.bookings = [slot(-120)];
    const before = show([line({ handover: "porch", porch_ok: true })]);
    expect(await screen.findByText(/You can tap "I got it" once the seller posts the porch photo/)).toBeInTheDocument();
    before.unmount();
    state.problems = [damaged];
    show([line({ handover: "porch", porch_ok: true })]);
    await screen.findByText("Problem reported. We're looking at it.");
    expect(screen.queryByText(/You can tap "I got it"/)).toBeNull();
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
  });

  it("a seller delivery: the card tells the delivery panel a problem is open", async () => {
    const before = show([line({ handover: "seller_delivery", delivery_cents: 1500 })]);
    expect(await screen.findByText("Seller delivery panel")).toBeInTheDocument();
    before.unmount();
    state.problems = [damaged];
    show([line({ handover: "seller_delivery", delivery_cents: 1500 })]);
    expect(await screen.findByText("Seller delivery panel, problem open")).toBeInTheDocument();
  });
});

// DC-16 (Declutter selling audit 2026-10-30, ~/.lh-shots/declutter-audit-1030/selling/dc-sold-handover-p1/p2-375wk.png):
// a porch sale card showed the tracker, where it stands and "You get $10 once the sale is final"; the seller-delivers
// card under it showed none of the three, and the porch tracker's third step read "On the po..." at 375. ONE sale card:
// every handover kind on the seller's side draws the same three parts, and a step name wraps instead of being cut.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | {!view && !cancelled && order.handover === "seller_delivery" && <SellerDeliveryStatus | {false && order.handover === "seller_delivery" && <SellerDeliveryStatus
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | order.handover === "pickup_home" \|\| order.handover === "meetup") && ( | order.handover === "pickup_home") && (
// @mutate src/components/tracker/StepTracker.tsx | mt-1.5 block break-words text-ds-12 leading-tight | mt-1.5 block truncate text-ds-12
describe("DC-16: one sale card on the seller's side, every handover kind", () => {
  beforeEach(() => {
    state.bookings = [];
    state.payouts = [];
    state.problems = [];
    state.handover = null;
    state.meetup = null;
    state.sd = null;
  });

  const parts = async (handover: string) => {
    const steps = await waitFor(() => {
      const el = document.querySelector(`[data-order-steps="${handover}"]`);
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    await waitFor(() => expect(document.querySelector("[data-money-note]")?.textContent).toMatch(/^You get \$[\d.]+.* 24 hours after the handover, if the buyer reports no problem\. Details$/));
    expect(await openPayoutRule()).toMatch(/^You're paid 24 hours after the buyer taps "I got it"/);
    return steps;
  };

  it("a seller-delivers sale shows the tracker, where it stands and the money note, from its booking", async () => {
    state.sd = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-10-31T14:00:00Z", slot_end: "2026-10-31T15:00:00Z", delivered_at: null };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    const steps = await parts("seller_delivery");
    expect(steps.getAttribute("data-order-step")).toBe("1");
    expect(within(steps).getByText("Time booked")).toBeInTheDocument();
    expect(screen.getByText("Next: deliver it at the time below")).toBeInTheDocument();
    // The panel below still draws the booking itself.
    expect(screen.getByText("Seller delivery panel")).toBeInTheDocument();
  });

  // A3-71: past its hour the seller's line said "deliver it at the time below" with the past time under it, and still
  // said it after the buyer reported it never came. Late says so; reported asks for the answer by its deadline.
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | side === "seller" && late) return | side === "seller" && false) return
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | side === "seller" && reportedBy) return | side === "seller" && false) return
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | Date.now() >= Date.parse(p.not_delivered_from) | Date.now() < Date.parse(p.not_delivered_from)
  it("A3-71: a late seller delivery says Late, and a reported one asks for the answer by its time", async () => {
    const base = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-10-31T14:00:00Z", slot_end: "2026-10-31T15:00:00Z", delivered_at: null };
    state.sd = { ...base, not_delivered_from: "2026-10-31T15:00:00Z" };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    expect(await screen.findByText("Late: deliver it now or ask for a new time. The buyer can now say it didn't come.")).toBeInTheDocument();
    expect(screen.queryByText("Next: deliver it at the time below")).toBeNull();
    cleanup();
    // Not yet past the point: the old line stands.
    state.sd = { ...base, not_delivered_from: "2099-01-01T00:00:00Z" };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    expect(await screen.findByText("Next: deliver it at the time below")).toBeInTheDocument();
    cleanup();
    state.sd = { ...base, not_delivered_from: "2026-10-31T15:00:00Z" };
    state.handover = { side: "seller", no_show_reported_at: "2026-11-01T10:00:00Z", no_show_answer_by: "2026-11-02T22:32:00Z" };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    expect(await screen.findByText(/^Next: answer the buyer by .+\. They say it wasn't delivered\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/^Late:/)).toBeNull();
  });

  // AUD31-1: the seller who delivers is paid the items AND the delivery; the note says both, once.
  // @mutate src/components/declutter/declutterPayoutWords.ts |   return itemsCents + Math.max(0, deliveryCents); |   return itemsCents;
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx |         deliveryCents={b.data.delivery_cents ?? 0} itemCount={itemCount} /> |         itemCount={itemCount} />
  it("AUD31-1: a seller-delivers sale's money note names the item price plus the delivery", async () => {
    state.sd = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-10-31T14:00:00Z", slot_end: "2026-10-31T15:00:00Z", delivered_at: null, delivery_cents: 1000 };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 4500, delivery_cents: 1000 })]);
    const note = await screen.findByText(/^You get/);
    expect(note.textContent).toMatch(/^You get \$55 \(\$45 \+ \$10 delivery\) 24 hours after the handover, if the buyer reports no problem\./);
    expect(await openPayoutRule()).toMatch(/^You're paid 24 hours after the buyer taps "I got it"/);
  });

  // Owner 2026-11-20: no setup fee comes out of a Declutter payout, so the pre-handover "You get" is items + delivery,
  // with its parts, for every seller (it took the fee off one sale from 11-11).
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const parts = deliveryCents > 0 ? | const parts = false ?
  it("owner 11-20: the pre-handover 'You get' is the whole items + delivery, with its parts and no fee", async () => {
    state.sd = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-10-31T14:00:00Z", slot_end: "2026-10-31T15:00:00Z", delivered_at: null, delivery_cents: 1000 };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 4500, delivery_cents: 1000 })]);
    const note = await screen.findByText(/^You get/);
    expect(note.textContent).toMatch(/^You get \$55 \(\$45 \+ \$10 delivery\) 24 hours after the handover, if the buyer reports no problem\./);
    expect(note.textContent).not.toMatch(/fee/i);
  });

  // AUD31-3, the seller's side: a move the buyer asked for waits on the seller's answer, and the sentence said "Booked".
  // @mutate src/components/declutter/DeclutterPorchHandover.tsx | p.proposed_by && p.proposed_by !== side | p.proposed_by && p.proposed_by === side
  it("AUD31-3: a move the buyer asked for is named on the seller's card, not 'Booked'", async () => {
    state.sd = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-10-31T14:00:00Z", slot_end: "2026-10-31T15:00:00Z", delivered_at: null,
      proposed_start: "2026-11-01T15:00:00Z", proposed_by: "buyer" };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    const said = await screen.findByText(/^Next: accept the buyer's new time, .+, or keep yours, below$/);
    expect(said.textContent!.length).toBeGreaterThan(40);
    expect(screen.queryByText("Next: deliver it at the time below")).toBeNull();
    // Its own request is not something to answer: the sentence stays as it was.
    cleanup();
    state.sd = { ...state.sd, proposed_by: "seller" };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    expect(await screen.findByText("Next: deliver it at the time below")).toBeInTheDocument();
  });

  it("delivered: step 3, and the seller is told the buyer confirms", async () => {
    state.sd = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-10-31T14:00:00Z", slot_end: null, delivered_at: "2026-10-31T14:20:00Z" };
    show([line({ handover: "seller_delivery", my_side: "seller", price_cents: 2800, delivery_cents: 800 })]);
    const steps = await parts("seller_delivery");
    expect(steps.getAttribute("data-order-step")).toBe("2");
    expect(screen.getByText("Delivered. Waiting on the buyer to say they have it.")).toBeInTheDocument();
  });

  it("a meetup sale shows the same three parts, in meetup words", async () => {
    show([line({ handover: "meetup", my_side: "seller" })]);
    const steps = await parts("meetup");
    expect(within(steps).getByText("Met")).toBeInTheDocument();
    expect(screen.getByText("Paid. Waiting on Dana to book a time to meet.")).toBeInTheDocument();
  });

  it("porch and door pickup keep theirs (the kinds that had it)", async () => {
    for (const handover of ["porch", "pickup_home"]) {
      const { unmount } = show([line({ handover, my_side: "seller" })]);
      await parts(handover);
      unmount();
    }
  });

  it("a step name wraps, never cut with an ellipsis", async () => {
    show([line({ handover: "porch", my_side: "seller" })]);
    const steps = await parts("porch");
    const label = within(steps).getByText("On the porch");
    expect(label.className).not.toMatch(/\btruncate\b/);
    expect(label.className).toMatch(/\bbreak-words\b/);
  });
});

// NIGHT-SELL-soldstates-2 (night audit 10-30, seller sold states #2): Selling's "Hand over" listed paid-out, refunded
// and still-to-hand-over sales mixed, in cart order. The sales still to hand over come first, then handed over, then
// refunded; cart order inside each.
// @mutate src/components/declutter/paidOrders.ts | const SALE_RANK: Readonly<Record<string, number>> = { handed_over: 1, refunded: 2 }; | const SALE_RANK: Readonly<Record<string, number>> = {};
// @mutate src/components/declutter/paidOrders.ts | sort((a, b) => a.r - b.r \|\| a.i - b.i) | sort((a, b) => a.i - b.i)
describe("Selling's sale cards: still to hand over first, refunded last (soldstates-2)", () => {
  it("live sales come before handed-over ones, and refunded ones last, whatever the cart order", async () => {
    const sale = (n: number, order_status: string) => line({ line_id: `l${n}`, item_id: `i${n}`, item_title: `Sale ${n}`, my_side: "seller", order_id: `o${n}`, order_status });
    state.bookings = [];
    show([sale(1, "refunded"), sale(2, "handed_over"), sale(3, "paid"), sale(4, "handed_over"), sale(5, "paid")]);
    const order = () => Array.from(document.querySelectorAll("article")).map((a) => /Sale (\d)/.exec(a.textContent ?? "")?.[1]);
    await waitFor(() => expect(order().length).toBe(5));
    expect(order()).toEqual(["3", "5", "2", "4", "1"]);
  });
});

// BUY-30: a notice about one order links ?tab=...&order=<id> (migration 20261031111949); the card opens there.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | show(o.orderId) \|\| o.orderId === linked | show(o.orderId)
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |   useScrollToLinkedOrder(cardRef, linked, () => setOpen(true)); |
// @mutate src/components/declutter/useLinkedOrder.ts |     el.scrollIntoView?.({ block: "start" });\n    el.focus({ preventScroll: true });\n    let top | el.scrollIntoView?.({ block: "start" });\n    let top
describe("BUY-30: a notice's ?order= opens that order's card", () => {
  const A = "00000000-0000-4000-8000-00000000000a";
  const B = "00000000-0000-4000-8000-00000000000b";
  const at = (url: string, chip?: (id: string) => boolean) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<MemoryRouter initialEntries={[url]}><QueryClientProvider client={qc}><PaidOrdersSection cart={[
      line({ line_id: "la", item_id: "ia", item_title: "Sale A", my_side: "seller", order_id: A }),
      line({ line_id: "lb", item_id: "ib", item_title: "Sale B", my_side: "seller", order_id: B }),
    ] as never} show={chip} /></QueryClientProvider></MemoryRouter>);
  };
  const card = (title: string) => screen.getByText(title).closest("article") as HTMLElement;

  it("the linked card shows even outside the chosen chip, is scrolled to and takes focus", async () => {
    state.bookings = [];
    const scrolled: string[] = [];
    const spy = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) { scrolled.push(this.textContent ?? ""); });
    at(`/declutter?tab=selling&order=${B}`, (id) => id === A);
    expect(await screen.findByText("Sale B")).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(card("Sale B")));
    expect(card("Sale B").hasAttribute("data-linked-order")).toBe(true);
    expect(card("Sale A").hasAttribute("data-linked-order")).toBe(false);
    expect(scrolled.some((t) => t.includes("Sale B"))).toBe(true);
    spy.mockRestore();
  });

  it("a just-paid return (?paid=1&order=) is not a notice's order: the chip decides and nothing is linked", async () => {
    state.bookings = [];
    at(`/declutter?tab=selling&paid=1&order=${B}`, (id) => id === A);
    expect(await screen.findByText("Sale A")).toBeInTheDocument();
    expect(screen.queryByText("Sale B")).toBeNull();
    expect(document.querySelector("[data-linked-order]")).toBeNull();
  });
});

// A3-63 (lead 1:14 PM: porch = a 2-hour window the seller leaves it out for): the seller's card said a porch booking as
// "5:14 PM (30 minutes)". With the checkout window on the order row it says the window; door and meetup keep their time.
// @mutate src/components/declutter/DeclutterBookedTimeLine.tsx |   const windowWords = porch && booked | const windowWords = false && booked
// @mutate src/components/declutter/DeclutterBookedTimeLine.tsx | {order.side === "seller" ? t("dbk.leaveOut") : t("dbk.pickup")} | {t("dbk.pickup")}
describe("A3-63: a porch booking says its 2-hour window, not (30 minutes)", () => {
  beforeEach(() => {
    state.refundRequest = null;
    state.handover = null;
    state.porchDays = null;
    state.meetup = null;
  });
  const start = new Date(Date.now() + 26 * 3600e3);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 2 * 3600e3);
  const book = () => {
    state.bookings = [{ order_id: "o1", slot_start: start.toISOString(), slot_end: new Date(start.getTime() + 30 * 60_000).toISOString(),
      porch_mode: null, porch_until: null, buyer_reschedules: 0, seller_reschedules: 0 }];
    state.pickupTimes = [{ id: "o1", book_by: null, pickup_slot_start: start.toISOString(), pickup_slot_end: end.toISOString() }];
  };

  it("seller: 'Leave it out: <day>, <start>-<end>' and no '(30 minutes)'", async () => {
    book();
    show([line({ handover: "porch", my_side: "seller" })]);
    const row = await screen.findByTestId("declutter-porch-window");
    const { pickupWhenWords } = await import("@/lib/declutter/orderPickupTimes");
    expect(row.textContent).toBe(`Leave it out: ${pickupWhenWords(start.toISOString(), end.toISOString(), true)}`);
    expect(row.textContent).toMatch(/–/);
    expect(document.body.textContent).not.toMatch(/\(30 minutes\)/);
    state.pickupTimes = [];
  });

  it("buyer: 'Pickup: <window>'", async () => {
    book();
    show([line({ handover: "porch", my_side: "buyer" })]);
    expect((await screen.findByTestId("declutter-porch-window")).textContent).toMatch(/^Pickup: .*–/);
    state.pickupTimes = [];
  });

  it("door pickup keeps its exact time and (30 minutes)", async () => {
    book();
    show([line({ handover: "pickup_home", my_side: "seller" })]);
    expect(await screen.findByText(/\(30 minutes\)/)).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-porch-window")).toBeNull();
    state.pickupTimes = [];
  });
});

// A3-63 follow-up (lead 11-01): "Move the pickup" on a porch order offers 2-hour windows, as checkout does; a door
// order keeps its 30-minute times.
// @mutate src/components/declutter/DeclutterPickupWindows.tsx |     return (porch ? porchWindowDays : pickupDays)(q.data.windows, |     return (pickupDays)(q.data.windows,
// @mutate src/components/declutter/DeclutterBookingPanel.tsx | noTimes={booked ? null : noTimes} porch={porch} | noTimes={booked ? null : noTimes}
// @mutate src/components/declutter/paidOrders.ts |   void qc.invalidateQueries({ queryKey: ["declutter", "order-pickup-times"] }); |
describe("A3-63 follow-up: moving a porch pickup offers 2-hour windows", () => {
  const windows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00:00", ends: "13:00:00" }));
  beforeEach(() => {
    state.refundRequest = null;
    state.handover = null;
    state.porchDays = null;
    state.meetup = null;
    state.calls = [];
    state.pickupTimes = [];
    state.windows = { windows, latestPickupAt: new Date(Date.now() + 7 * 86_400_000).toISOString() };
    state.bookings = [{ order_id: "o1", slot_start: new Date(Date.now() + 26 * 3600e3).toISOString(), slot_end: null,
      porch_mode: null, porch_until: null, buyer_reschedules: 0, seller_reschedules: 0 }];
  });
  const chipsAfterMove = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
    const day = within(await screen.findByRole("group", { name: "Pickup day" })).getAllByRole("button")[1];
    fireEvent.click(day);
    return within(await screen.findByRole("group", { name: `Pickup time on ${day.textContent}` })).getAllByRole("button").map((b) => b.textContent);
  };

  it("porch, buyer: the move's chips are windows, 9–11 AM and 11 AM–1 PM", async () => {
    show([line({ handover: "porch", my_side: "buyer" })]);
    expect(await chipsAfterMove()).toEqual(["9–11 AM", "11 AM–1 PM"]);
  });

  it("door pickup: the move keeps 30-minute times", async () => {
    show([line({ handover: "pickup_home", my_side: "buyer" })]);
    const chips = await chipsAfterMove();
    expect(chips[0]).toBe("9:00 AM");
    expect(chips).toHaveLength(8); // 9:00 AM to 12:30 PM
  });

  it("a booking or move refreshes the order's chosen time the card reads", async () => {
    const src = blankComments(readFileSync("src/components/declutter/paidOrders.ts", "utf8"));
    expect(src).toContain('void qc.invalidateQueries({ queryKey: ["declutter", "order-pickup-times"] });');
  });
});

describe("B134: a shipped order (B131 found it read as a pickup)", () => {
  beforeEach(() => {
    state.calls = [];
    state.bookings = [];
    state.handover = null;
    state.features = ["declutter_add_helpr"];
  });
  it("the stub Add a Helpr shows on a buyer's pickup card (so its absence below means something)", async () => {
    show([line({ handover: "pickup_home", my_side: "buyer" })]);
    expect(await screen.findByText("Add a Helpr panel")).toBeInTheDocument();
  });
  for (const side of ["seller", "buyer"] as const) {
    it(`the ${side}'s card says how it ships and shows the ship part, never a pickup`, async () => {
      show([line({ handover: "ship", my_side: side, price_cents: 2000, total_cents: 2905 })]);
      await screen.findByText(`Ship panel for the ${side}`);
      const head = document.querySelector("[data-order-head]")!;
      expect(head.textContent).toContain(side === "buyer" ? "Shipped to you" : "You ship it");
      expect(head.textContent).not.toMatch(/Pickup|pickup/);
      // No pickup booking, address, door tips or Add a Helpr on a shipped order.
      const card = document.querySelector("article")!;
      expect(card.textContent).not.toMatch(/Book a pickup|pickup time|Pickup address|Add a Helpr/i);
      expect(state.calls.some((c) => String(c[0]).includes("book"))).toBe(false);
    });
  }
  afterEach(() => { state.features = []; });
});

// Audit 11-10 F377 (High): a cancelled, refunded order loaded the pickup address and times ("We couldn't load…" twice)
// and offered "Pick a pickup time" / "Book" under a sale that no longer exists.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |       ) : cancelled ? ( |       ) : false ? (
// Audit 11-10 F376 (High): inside the buyer's 24 hours after the handover the card had no deadline and no Report a problem.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.side === "buyer" && !refundRequests && !problem && items > 0 && <BuyerCheckWindow orderId={order.orderId} />} |
describe("audit 11-10: cancelled orders and the buyer's 24 hours to check", () => {
  beforeEach(() => {
    state.features = []; state.bookings = []; state.payouts = []; state.problems = []; state.refundRequest = null;
    state.windows = { windows: [{ weekday: 1, starts: "09:00", ends: "17:00" }], latestPickupAt: null };
  });
  afterEach(() => { state.handover = null; state.windows = null; });

  for (const side of ["buyer", "seller"] as const) {
    it(`F377: a refunded ${side} order says it was cancelled and offers no pickup to book`, async () => {
      const { container } = show([line({ order_status: "refunded", my_side: side })]);
      expect(await screen.findByText(side === "buyer" ? /^Nothing to pick up\.$/ : /This sale was cancelled before the handover/)).toBeInTheDocument();
      const text = container.textContent ?? "";
      expect(text).not.toMatch(/Pick a pickup time|couldn't load/i);
      expect(screen.queryByRole("button", { name: /^Book/ })).toBeNull();
    });
  }

  // F393 (Medium): the seller's cancelled card said nothing about the listing. It names where it stands, with Relist
  // when the refund took it down (status 'withdrawn'); it does not claim who cancelled (close_reason is always 'refunded').
  it("F393: the seller's cancelled card says the listing is back up for sale when the refund put it back to live", async () => {
    state.mine = [{ id: "i1", status: "live" }];
    show([line({ order_status: "refunded", my_side: "seller" })]);
    expect(await screen.findByText(/no payout for it\. Your listing is back up for sale\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "List again with new photos" })).toBeNull();
  });

  it("F393: a taken-down listing on the seller's cancelled card offers Relist, and the buyer's card never does", async () => {
    state.mine = [{ id: "i1", status: "withdrawn" }];
    const { unmount } = show([line({ order_status: "refunded", my_side: "seller" })]);
    expect(await screen.findByText(/Your listing is taken down; buyers can't see it\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List again with new photos" })).toBeInTheDocument();
    unmount();
    show([line({ order_status: "refunded", my_side: "buyer" })]);
    await screen.findByText(/^Nothing to pick up\.$/);
    expect(screen.queryByRole("button", { name: "List again with new photos" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/back up for sale|taken down/);
  });

  it("F376: handed over 2 hours ago, the buyer sees until when they can report a problem, and the form opens", async () => {
    const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
    state.handover = { status: "handed_over", confirmed_at: at, confirmed_by: "buyer", picked_up_at: at };
    show([line({ order_status: "handed_over" })]);
    const block = await waitFor(() => { const el = document.querySelector("[data-check-window]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(block.textContent).toMatch(/you can report a problem until [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} (AM|PM)/);
    fireEvent.click(within(block).getByRole("button", { name: "Report a problem" }));
    expect(await within(block).findByText("Tell us what happened")).toBeInTheDocument();
  });

  it("F376: once the 24 hours are over the block is gone", async () => {
    const at = new Date(Date.now() - 25 * 3_600_000).toISOString();
    state.handover = { status: "handed_over", confirmed_at: at };
    show([line({ order_status: "handed_over" })]);
    await screen.findByText(/Review o1 as the buyer/);
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector("[data-check-window]")).toBeNull();
  });
});

// Audit 11-10 F387/F388: the buyer's Report a problem opened with a reason already picked and never said what Send does.
describe("audit 11-10: the buyer's Report a problem form", () => {
  afterEach(() => { state.handover = null; });
  it("F387: nothing is preselected for the buyer, the counter says how many more characters, and the form says what Send does", async () => {
    const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
    state.features = []; state.problems = []; state.bookings = [];
    state.handover = { status: "handed_over", confirmed_at: at };
    show([line({ order_status: "handed_over" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBeGreaterThan(1);
    expect(radios.filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Bent" } });
    expect(document.querySelector("[data-problem-note-short]")?.textContent).toMatch(/^6 more characters/);
    // Audit 11-30 #34: the form speaks as "we", as the card and the toast do.
    // @mutate src/lib/i18n/enDeclBuy.ts | nobody is paid until we look at it and decide. | nobody is paid until Louisiana Helpr looks at it and decides.
    expect(document.querySelector("[data-problem-after]")?.textContent).toBe("Once you send it, nobody is paid until we look at it and decide.");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});

// Audit 11-10 F407: on a wide screen the order cards ran ~1,590px wide. Deep audit 11-22 #46: the 768px cap that fixed it
// left a ~376px dead band beside full-width blocks at 1440. The section runs the tab's width, and the cards keep a
// reading width by sitting two to a row from lg (never one 1,144px card).
// @mutate src/components/declutter/paidGrid.ts | export const PAID_GRID = "grid gap-3 lg:grid-cols-2 lg:items-start"; | export const PAID_GRID = "grid gap-3";
// @mutate src/components/declutter/DeclutterHandoverViews.tsx |     <section className="space-y-3 min-h-[calc(var(--paid-rows) |     <section className="max-w-3xl space-y-3 min-h-[calc(var(--paid-rows)
describe("F407 / #46: the paid orders list is the tab's width, its cards a reading width", () => {
  it("no 768px cap on the section; the cards sit two to a row from lg", async () => {
    state.bookings = [];
    show([line()]);
    const list = await screen.findByRole("region", { name: "Paid sales" });
    expect(list.className).not.toMatch(/\bmax-w-/);
    const grid = list.querySelector("[data-paid-orders-grid]") as HTMLElement;
    await waitFor(() => expect(grid.querySelector("article")).not.toBeNull());
    expect(grid.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "lg:grid-cols-2"]));
  });
});

// Audit 11-20 night Low 6: the card's own words (title, porch photo, timing, the "I got it" rule) were English only.
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | <h2 className="text-base font-semibold">{t("dho.paidTitle")}</h2> | <h2 className="text-base font-semibold">Paid: pickup and handover</h2>
// @mutate src/components/declutter/DeclutterHandoverViews.tsx | posted ? t("dho.retake") : t("dho.takePorch") | posted ? "Retake the porch photo" : "Take the porch photo"
// @mutate src/components/declutter/DeclutterPorchHandover.tsx | near === "tomorrow" ? t("dho.tomorrow") | near === "tomorrow" ? "tomorrow"
describe("Low 6: the paid-order card in Spanish", () => {
  beforeEach(async () => {
    const lang = await import("@/lib/i18n/language");
    lang.__resetLangForTests();
    lang.setLang("es");
    await lang.ensureLangLoaded();
    state.handover = { side: "seller" };
  });
  afterEach(async () => { (await import("@/lib/i18n/language")).__resetLangForTests(); state.handover = null; state.porchDays = []; });

  it("the seller's porch card: title, the day line, the photo button and its hint", async () => {
    // Louisiana's days (FTU-0832: the porch words read Louisiana's calendar, whatever the device's zone; device-local days were red on CI, UTC, from 6 PM Central).
    const tomorrow = jobLocalDateISO(1);
    state.porchDays = [tomorrow];
    state.bookings = [{ ...slot(-60 * 24), pickup_day: tomorrow }];
    const seller = () => show([line({ my_side: "seller", handover: "porch", porch_ok: true })]);
    const v = seller();
    expect(await screen.findByText("Puede tomar la foto del porche mañana.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pagado: recogida y entrega" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Vendidos y pagados" })).toBeInTheDocument();
    v.unmount();
    state.bookings = [{ ...slot(-60), pickup_day: jobLocalDateISO() }];
    seller();
    expect(await screen.findByRole("button", { name: "Tomar la foto del porche" })).toBeInTheDocument();
    expect(screen.getByText(/La necesita para que le paguemos automáticamente/)).toBeInTheDocument();
    expect(screen.queryByText(/Take the porch photo|Out all day|When will it be out/)).toBeNull();
  });

  it("every card key has Spanish with the same placeholders", async () => {
    const { enDeclSell } = await import("@/lib/i18n/enDeclSell");
    const { esDeclSell } = await import("@/lib/i18n/esDeclSell");
    const keys = (Object.keys(enDeclSell) as (keyof typeof enDeclSell)[]).filter((k) => k.startsWith("dho."));
    expect(keys.length).toBeGreaterThan(45);
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of keys) {
      expect(esDeclSell[k], k).toBeTruthy();
      expect(esDeclSell[k], k).not.toBe(enDeclSell[k]);
      expect(holes(esDeclSell[k]), k).toBe(holes(enDeclSell[k]));
    }
  });
});

/**
 * Deep audit 11-22 #49 (owner rule: a listing never shows twice; lead 11-22 Option A): a sold item is no longer also a
 * Your listings row, so every state that row used to say lives on its SALE CARD, and each is pinned here (moved from
 * sellingDash.test.tsx's SE-4, SE-5, #60 and D2-2 row checks):
 *  - SE-5: what it sold for (the paid line), never the list price;
 *  - SE-4: a free item is "Claimed", never "Sold";
 *  - #60: where the payout stands (paid on a day, waiting, none on a free claim);
 *  - D2-2: the money is held while a problem is open.
 * @mutate src/components/declutter/OrderCardHead.tsx | {trade ? t("dsl.trade") : headPrice(order, items, paidCents)} | {trade ? t("dsl.trade") : ""}
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |           ? <>{strongAmount(t("dsl.heldWhile", { amount: formatPrice(sellerCents) }), formatPrice(sellerCents))}</> |           ? null
 */
describe("#49: a sold item's states are on its sale card", () => {
  const PAID_AT = "2026-10-29T15:00:00Z";
  const card = async () => {
    await waitFor(() => expect(document.querySelector("article")).not.toBeNull());
    await new Promise((r) => setTimeout(r, 60));
    return document.querySelector("article") as HTMLElement;
  };
  beforeEach(() => {
    state.calls = [];
    state.payouts = [];
    state.handover = null;
    state.problems = [];
    state.bookings = [];
    state.refundRequest = null;
  });
  afterEach(cleanup);

  it("SE-5: the card shows what it sold for, never the list price", async () => {
    show([line({ my_side: "seller", price_cents: 3200, total_cents: 3470 })]);
    const head = (await card()).querySelector("[data-order-head]") as HTMLElement;
    await waitFor(() => expect(head.textContent).toContain("$32"));
    expect((await card()).textContent).not.toContain("$40");
  });

  it("SE-4: a free item's card says Claimed, never Sold; a paid one says Paid", async () => {
    const r = show([line({ my_side: "seller", price_cents: 0, premium_cents: 0, total_cents: 0, handover: "porch" })]);
    await waitFor(async () => expect((await card()).textContent).toMatch(/Spoken for\. Waiting on Dana to pick a pickup time\./));
    expect((await card()).textContent).not.toMatch(/\bSold\b|You get|paid on/);
    r.unmount();
    show([line({ my_side: "seller", price_cents: 3200 })]);
    await waitFor(async () => expect((await card()).textContent).toMatch(/Paid\. Waiting on Dana to book a pickup time\./));
  });

  it("#60: the card says where the payout stands: paid on its day, or what it waits for", async () => {
    state.handover = { confirmed_at: "2026-10-28T15:00:00Z" };
    state.payouts = [{ order_id: "o1", items_cents: 3200, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 3200, status: "succeeded", executed_at: PAID_AT }];
    const r = show([line({ my_side: "seller", price_cents: 3200, order_status: "handed_over" })]);
    const day = new Date(PAID_AT).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
    await waitFor(async () => expect((await card()).textContent).toContain(`You get $32, paid on ${day}.`));
    r.unmount();
    state.payouts = [{ order_id: "o1", items_cents: 7500, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 7500, status: "pending", executed_at: null }];
    show([line({ my_side: "seller", price_cents: 7500, order_status: "handed_over" })]);
    await waitFor(async () => expect((await card()).textContent).toMatch(/You get \$75 once your payout account is ready\./));
  });

  it("D2-2: with a problem open the card says the money is held", async () => {
    state.problems = [{ id: "p1", order_id: "o1", reporter_side: "buyer", reason: "damaged" }];
    show([line({ my_side: "seller", price_cents: 2000 })]);
    await waitFor(async () => expect((await card()).textContent).toContain("Your $20 waits until we decide."));
    expect((await card()).textContent).not.toMatch(/You get \$20 after the handover/);
  });
});

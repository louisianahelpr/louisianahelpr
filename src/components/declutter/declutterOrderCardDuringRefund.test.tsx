/**
 * Audit BUY-31 (10-30): a buyer's order card contradicted a return or a dispute. While the item was going back, or with
 * Louisiana Helpr, it still said "Handed over. It's yours.", offered "Need help moving it?" and "Leave a review"; a
 * delivery printed "Handed over." twice.
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | standing={problem ? null : refundStanding(refundStatus, fullRefund, refund.data?.request)} | standing={null}
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | standing={problem ? null : refundStanding(refundStatus, fullRefund, refund.data?.request)} | standing={problem ? null : refundStanding(refundStatus, fullRefund)}
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | bookedOnly={order.status === "refunded" \|\| !!problem \|\| refundHoldsTheItem(refundStatus) \|\| refundTookItBack(refund.data?.request) \|\| fullRefund} | bookedOnly={false}
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | bookedOnly={order.status === "refunded" \|\| !!problem \|\| refundHoldsTheItem(refundStatus) \|\| refundTookItBack(refund.data?.request) \|\| fullRefund} | bookedOnly={order.status === "refunded" \|\| !!problem \|\| refundHoldsTheItem(refundStatus) \|\| fullRefund}
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |     enabled: done && refundRequests && items > 0, |     enabled: false,
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.handover === "delivery" && !view && <DeliveryDoneStatus | {(order.handover === "delivery" \|\| order.handover === "seller_delivery") && <DeliveryDoneStatus
 * @mutate src/lib/declutter/refundRequests.ts |   return request?.status === "agreed" && !!request.returned_at; |   return request?.status === "agreed";
 * @mutate src/components/declutter/BuyingOrders.tsx | t("dbuy.rf.returnedGot", { amount: back }) | "Handed over. It's yours."
 * @mutate src/components/declutter/BuyingOrders.tsx | value={standing ? { who: "info", text: standing } : view.next} | value={view.next}
 * @mutate src/lib/declutter/refundRequests.ts |   return status === "returning" \|\| status === "to_admin"; |   return false;
 *
 * Audit 11-10 F366 (rest): with a refund still being worked out (no problem row) the card's step bar ended on "Done".
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |  refundOpen={refundIsOpen(refundStatus)} refundOffered={refundStatus === "offered"} open={open} |  refundOffered={refundStatus === "offered"} open={open}
 *
 * Owner 11-11 F382 / DEC-250: after a seller says no, the refund panel asks us itself; no report form beside it.
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | <DeclutterRefundPanel orderId={order.orderId} who={who} problemOpen={!!problem} tookBack={tookBack} /> | <DeclutterRefundPanel orderId={order.orderId} who={who} problemOpen={!!problem} tookBack={tookBack} /><ProblemForm orderId={order.orderId} side={order.side} stage="handover" triggerLabel={t("dho.askLook")} />
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  cart: [] as Record<string, unknown>[],
  refund: null as string | null,
  refundExtra: {} as Record<string, unknown>,
  refundReads: 0,
  problems: [] as Record<string, unknown>[],
  handoverReads: [] as string[],
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "declutter_refund_requests", useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/lib/declutter/api", () => ({ fetchMyCart: async () => state.cart, fetchMyOffers: async () => [] }));
vi.mock("@/lib/declutter/paidCents", () => ({ fetchMyPaidCents: async () => new Map() }));
vi.mock("@/lib/declutter/refundedCents", async (orig) => ({ ...(await orig<object>()), fetchMyRefundedCents: async () => new Map() }));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async (orderId: string) => {
    state.refundReads++;
    return { order_id: orderId, side: "buyer", handed_over: true, request: state.refund ? { id: "r1", status: state.refund, ...state.refundExtra } : null };
  },
}));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyBookings: async () => [],
  fetchMyPayouts: async () => [],
  fetchOpenProblems: async () => state.problems,
  fetchMyHandover: async (orderId: string) => { state.handoverReads.push(orderId); return { order_id: orderId, status: "handed_over", side: "buyer", confirmed_at: "2026-10-20T15:00:00Z" }; },
  handoverPhotoUrl: async () => "",
  fetchItemAddress: async () => null,
}));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDelivery")>()),
  fetchSellerDeliveryBooking: async (orderId: string) => ({ order_id: orderId, side: "buyer", order_status: "handed_over", status: "booked", delivered_at: "2026-10-20T15:00:00Z" }),
}));
vi.mock("@/lib/helprTasks/api", () => ({ fetchTaskView: async (taskId: string) => ({ task_id: taskId, delivered_at: "2026-10-20T15:00:00Z" }) }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("./useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: "u2", name: "Dana R", avatarUrl: null, first: "Dana", who: "Dana" }) }));
vi.mock("./DeclutterReviewForm", () => ({ DeclutterReviewForm: ({ problemOpen }: { problemOpen?: boolean }) => <p>Review form{problemOpen ? " (problem open)" : ""}</p> }));
vi.mock("./DeclutterDeliveryViews", () => ({ OrderDeliveryPanel: () => null }));
vi.mock("./SellerDeliveryOrder", () => ({ SellerDeliveryOrderPanel: () => null }));
vi.mock("./DeclutterAddHelpr", () => ({ AddHelprPanel: ({ bookedOnly }: { bookedOnly?: boolean }) => <p>Help panel{bookedOnly ? " (booked only)" : " (offers)"}</p> }));
// F382 / DEC-250: the panel's own words (and its one-tap Ask us to decide) are tested in declutterRefundRequest.
vi.mock("./DeclutterRefundRequest", () => ({ DeclutterRefundPanel: () => <div data-refund-panel="">REFUND PANEL</div> }));

import { fetchMyCart } from "@/lib/declutter/api";
import { PaidOrdersSection } from "./DeclutterHandoverViews";
import { useBuyingTracker } from "./BuyingOrders";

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
const line = (over: Record<string, unknown> = {}) => ({
  line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "buyer", seller_id: "s1", price_cents: 4000, status: "paid",
  checkout_by: "2026-10-16T00:00:00Z", order_id: "o1", order_status: "handed_over", handover: "pickup_home", premium_cents: 230, total_cents: 4230, ...over,
});

beforeEach(() => {
  state.cart = [line()];
  state.refund = null;
  state.refundExtra = {};
  state.refundReads = 0;
  state.problems = [];
  state.handoverReads = [];
});

// F156 (lab 11-09): a refunded order's card asked declutter_my_handover, which answers paid and handed-over orders
// only, so every Buying load logged an item_not_found QueryCache error. Only a paid order's card asks.
// DEC-183: the rule moved to handoverRowWanted (usePaidHandoverRows.ts), which the card and the section both read.
// @mutate src/components/declutter/usePaidHandoverRows.ts |   return order.status === "paid" \|\| (order.status === "handed_over" && order.side === "seller" && !!payout); |   return true;
describe("F156: the order card asks for the handover row only where the server answers it", () => {
  it("a refunded order's card is drawn and never asks", async () => {
    state.cart = [line({ order_id: "o-refunded", order_status: "refunded" })];
    const { unmount } = show();
    expect(await screen.findByText("Oak chair")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(state.handoverReads).toEqual([]);
    unmount();
  });
});

describe("BUY-31: the order card agrees with a refund", () => {
  it("no refund: handed over, and it's yours, with the review and the help offer", async () => {
    show();
    expect(await screen.findByText("Handed over. It's yours.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    expect(await screen.findByText("Review form")).toBeInTheDocument();
    expect(await screen.findByText("Help panel (offers)")).toBeInTheDocument();
  });

  it.each([
    ["returning", "Going back for a refund.", "booked only"],
    ["to_admin", "On hold while Louisiana Helpr decides the refund.", "booked only"],
    ["open", "Handed over. You asked for a refund.", "offers"],
    ["offered", "Handed over. You have a refund offer to answer.", "offers"],
  ])("refund %s: it says so, never that it's yours", async (status, words, help) => {
    state.refund = status;
    const { container } = show();
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(container.textContent).not.toContain("It's yours");
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    expect(await screen.findByText(`Help panel (${help})`)).toBeInTheDocument();
  });

  it.each([
    ["succeeded", "Returned. You got $43.34 back."],
    ["pending", "Returned. $43.34 is on its way back to you."],
  ])("AUD31-36: a full refund with the item given back (agreed, returned_at; refund %s) says Returned, never that it's yours, and offers no help moving it", async (refundStatus, words) => {
    state.refund = "agreed";
    state.refundExtra = { returned_at: "2026-10-22T15:00:00Z", refund_cents: 4334, refund_status: refundStatus };
    const { container } = show();
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(container.textContent).not.toContain("It's yours");
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    expect(await screen.findByText("Help panel (booked only)")).toBeInTheDocument();
  });

  it("AUD31-36: a part refund (agreed, no return: the buyer keeps it) still reads as theirs, with the help offer", async () => {
    state.refund = "agreed";
    state.refundExtra = { returned_at: null, refund_cents: 2000, refund_status: "succeeded" };
    show();
    expect(await screen.findByText("Handed over. It's yours.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    expect(await screen.findByText("Help panel (offers)")).toBeInTheDocument();
  });

  it("a problem open: the card's on-hold line stands, no new help offer, and the review form hears of it", async () => {
    state.refund = "open";
    state.problems = [{ id: "p1", order_id: "o1", opener_side: "buyer" }];
    show();
    expect(await screen.findByText("On hold until the problem is decided.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    expect(await screen.findByText("Review form (problem open)")).toBeInTheDocument();
    expect(await screen.findByText("Help panel (booked only)")).toBeInTheDocument();
  });

  it("a free order has no refund to read", async () => {
    state.cart = [line({ price_cents: 0, premium_cents: 0, total_cents: 0 })];
    show();
    await screen.findByText("Handed over. It's yours.");
    await new Promise((r) => setTimeout(r, 20));
    expect(state.refundReads).toBe(0);
  });

  it.each(["seller_delivery", "delivery"])("%s: the buyer's card says Handed over once", async (handover) => {
    state.cart = [line({ handover, delivery_task_id: handover === "delivery" ? "t1" : null })];
    const { container } = show();
    await screen.findByText("Handed over. It's yours.");
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    await waitFor(() => expect(container.querySelector("[data-order-body]")).not.toBeNull());
    expect(container.textContent?.match(/Handed over/g)).toHaveLength(1);
  });
});

describe("F366 (rest): the step bar never ends on Done over a refund still being worked out", () => {
  // Area 05 #5 (11-18): an offer from the seller reads "Refund offered" (the test below).
  it.each(["open", "returning", "to_admin"])("refund %s: the last step says Refund asked", async (status) => {
    state.refund = status;
    const { container } = show();
    await waitFor(() => expect(container.querySelector('[aria-label="Step 4 of 4: Refund asked"]')).not.toBeNull());
    expect(container.querySelector('[aria-label="Step 4 of 4: Done"]')).toBeNull();
  });
  // @mutate src/components/declutter/OrderSteps.tsx | : refundOffered ? "Refund offered" : "Refund asked"] | : "Refund asked"]
  // @mutate src/components/declutter/BuyingOrders.tsx |   const action = view.action ?? (refundOffered && !view.facts.cancelled ? SEE_OFFER : null); |   const action = view.action;
  it("area 05 #5: a part-refund offer reads Refund offered, with See the offer as the card's button", async () => {
    state.refund = "offered";
    const { container } = show();
    await waitFor(() => expect(container.querySelector('[aria-label="Step 4 of 4: Refund offered"]')).not.toBeNull());
    expect(container.textContent).not.toContain("Refund asked");
    const btn = container.querySelector<HTMLButtonElement>("[data-next-action]");
    expect(btn?.textContent).toBe("See the offer");
  });
  it.each([null, "declined"])("refund %s: Done stays Done", async (status) => {
    state.refund = status;
    const { container } = show();
    await waitFor(() => expect(container.querySelector('[aria-label="Step 4 of 4: Done"]')).not.toBeNull());
    expect(container.textContent).not.toContain("Refund asked");
  });
});

describe("F382 / DEC-250: a declined refund shows the refund panel, not a second report form", () => {
  it("the refund panel is drawn and no Report a problem form sits beside it", async () => {
    state.refund = "declined";
    const { container } = show();
    await screen.findByText("Oak chair");
    fireEvent.click(screen.getByRole("button", { name: /^(Pickup|Order) details$/ }));
    const panel = await waitFor(() => { const p = container.querySelector("[data-refund-panel]"); if (!p) throw new Error("no panel"); return p as HTMLElement; });
    expect(panel.textContent).toBe("REFUND PANEL");
    expect(container.textContent).not.toContain("Ask Louisiana Helpr to look");
  });
});

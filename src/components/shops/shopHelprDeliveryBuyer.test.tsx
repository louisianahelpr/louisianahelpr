/**
 * SHO-261: the buyer of a Helpr-delivered shop order follows the delivery on the order card and finishes it there. The
 * order's own "I got it" left the delivery open (the Helpr unpaid), and "I didn't get it" showed before a Helpr had even
 * picked the order up.
 *
 * @mutate src/components/shops/ShopHandoverActions.tsx |           {!byHelpr && (due |           {(due
 * @mutate src/components/shops/ShopHandoverActions.tsx |           {(byHelpr ? helprCouldHaveIt : porch |           {(porch
 * @mutate src/components/shops/ShopOrderCard.tsx |       {byHelpr && side === "buyer" && (order.status === "accepted" |       {false && (order.status === "accepted"
 * @mutate src/components/shops/ShopHelprDelivery.tsx |   const canConfirm = !v.problem_open && buyerMayConfirm(v) |   const canConfirm = buyerMayConfirm(v)
 * @mutate src/components/shops/ShopHelprDelivery.tsx |    mutationFn: () => confirmReceived(taskId as string), |    mutationFn: async () => undefined,
 * @mutate src/components/shops/ShopHelprDelivery.tsx |   if (v.problem_open && v.status !== "confirmed") return tr("sho.hd.onHold"); |
 * @mutate src/components/shops/ShopHelprDelivery.tsx |     if (thanksOnly) return null; |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const delivery = vi.hoisted(() => ({ fetchOrderHelprTask: vi.fn(), fetchOrderDeliveryAddress: vi.fn() }));
vi.mock("@/lib/shops/delivery", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/delivery")>()), ...delivery }));
const tasks = vi.hoisted(() => ({ fetchTaskView: vi.fn(), confirmReceived: vi.fn() }));
vi.mock("@/lib/helprTasks/api", async (orig) => ({ ...(await orig<typeof import("@/lib/helprTasks/api")>()), ...tasks }));
const ho = vi.hoisted(() => ({ fetchHandover: vi.fn() }));
vi.mock("@/lib/shops/handoverBatch", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handoverBatch")>()), ...ho }));
vi.mock("./ShopTalk", () => ({ ShopOrderMessageButton: () => null }));
vi.mock("./ShopReviews", () => ({ ShopOrderReview: () => null }));
vi.mock("@/components/declutter/DeliveryLiveMap", () => ({ DeliveryLiveMap: () => null }));
vi.mock("@/components/declutter/DeliveryTaskPhotos", () => ({ TaskPhotos: () => null }));
vi.mock("@/components/declutter/DeliveryTalk", () => ({ DeliveryTalkButton: ({ label }: { label: string }) => <button type="button">{label}</button> }));
vi.mock("@/components/declutter/HelprComing", () => ({ HelprComing: () => null }));
vi.mock("@/components/declutter/HelprDeliveryReview", () => ({ HelprThanksCard: () => <p>stars and tip</p> }));

import { ShopOrderCard } from "./ShopOrderCard";
import { ShopHandoverActions } from "./ShopHandoverActions";

const H = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * H).toISOString();
const order = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "o1", buyer_id: "b1", seller_id: "s1", shop_id: "sh1", status: "accepted", close_reason: null, ready_date: "2026-10-21",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000,
  premium_cents: 170, tax_cents: 0, total_cents: 3220, created_at: "", held_at: null, accept_by: null, accepted_at: null,
  captured_at: "2026-10-20T12:00:00Z", closed_at: null, handover_mode: "in_person", fulfillment: "helpr_delivers", delivery_cents: 1050,
  helpr_unfilled_at: null, handed_over_at: null, shop_order_lines: [], ...over,
} as unknown as ShopOrder);
const view = (over: Record<string, unknown> = {}) => ({
  task_id: "t1", status: "accepted", helpr_first_name: "Sam", problem_open: false, pickup_slot_start: new Date(Date.now() + H).toISOString(),
  accepted_at: ago(1), picked_up_at: null, delivered_at: null, confirmed_at: null, open_until: null, handed_over_at: null, ...over,
});
const HANDOVER = {
  order_id: "o1", ready_at: null, shop_confirmed_at: null, buyer_confirmed_at: null, handed_over_at: null, problem_at: null,
  problem_reason: null, problem_decided_at: null, ready_photo_path: null,
};
let qc: QueryClient;
function show(el: ReactNode) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
}
const card = (o = order(), side: "buyer" | "shop" = "buyer") => show(<ul><ShopOrderCard order={o} heading="Order" side={side} /></ul>);
const line = async () => (await screen.findByTestId("shop-helpr-delivery-line", {}, { timeout: 5000 })).textContent ?? "";

beforeEach(() => {
  vi.clearAllMocks();
  delivery.fetchOrderHelprTask.mockResolvedValue("t1");
  delivery.fetchOrderDeliveryAddress.mockResolvedValue({ line1: "100 Main St", city: "Lafayette", postal_code: "70501" });
  tasks.fetchTaskView.mockResolvedValue(view());
  ho.fetchHandover.mockResolvedValue(HANDOVER);
});

describe("the buyer follows a Helpr's delivery on the order card", () => {
  it("says who is coming, where things stand, and offers the talk; no I got it before the drop-off", async () => {
    card();
    expect(await line()).toContain("Sam");
    expect(screen.getByRole("list", { name: /happened/i }).textContent).toContain("Sam");
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
  });

  it("delivered: one tap, after a plain question, finishes the delivery and the order", async () => {
    tasks.fetchTaskView.mockResolvedValue(view({ status: "delivered", picked_up_at: ago(2), delivered_at: ago(1) }));
    tasks.confirmReceived.mockResolvedValue(undefined);
    card();
    fireEvent.click(await screen.findByRole("button", { name: "I got it" }, { timeout: 5000 }));
    expect(tasks.confirmReceived).not.toHaveBeenCalled();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const sheet = await waitFor(() => {
      const el = document.querySelector('[data-confirm-sheet="shop-delivery-got-it"]');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    expect(document.body.textContent).toMatch(/Helpr and the shop are paid/);
    fireEvent.click(within(sheet).getByRole("button", { name: "I got it" }));
    await waitFor(() => expect(tasks.confirmReceived).toHaveBeenCalledWith("t1"));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["shops", "my-orders"] }));
  });

  it("held by a problem: says so, and nothing can be confirmed", async () => {
    tasks.fetchTaskView.mockResolvedValue(view({ status: "delivered", picked_up_at: ago(2), delivered_at: ago(1), problem_open: true }));
    card();
    expect(await line()).toMatch(/hold/i);
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
  });

  it("the shop never sees the buyer's panel; a finished order keeps the stars; a failed read there stays quiet", async () => {
    card(order(), "shop").unmount();
    expect(screen.queryByTestId("shop-helpr-delivery")).toBeNull();
    tasks.fetchTaskView.mockResolvedValue(view({ status: "confirmed", delivered_at: ago(3), confirmed_at: ago(1) }));
    const done = order({ status: "handed_over", handed_over_at: ago(1) } as Partial<ShopOrder>);
    const r = card(done);
    expect(await screen.findByText("stars and tip", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByTestId("shop-helpr-delivery")).toBeNull();
    r.unmount();
    tasks.fetchTaskView.mockRejectedValue(new Error("offline"));
    card(done);
    await waitFor(() => expect(tasks.fetchTaskView.mock.calls.length).toBeGreaterThan(1));
    await new Promise((r2) => setTimeout(r2, 50));
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });
});

describe("the order's own buttons on a Helpr delivery", () => {
  const actions = (o = order()) => show(<ShopHandoverActions order={o} side="buyer" userId="b1" />);
  const lacks = () => screen.queryByRole("button", { name: "I didn't get it" });

  it("never offers the order's I got it, and no I didn't get it while the Helpr is on the way", async () => {
    tasks.fetchTaskView.mockResolvedValue(view({ status: "picked_up", picked_up_at: ago(2) }));
    actions();
    await waitFor(() => expect(tasks.fetchTaskView).toHaveBeenCalledWith("t1"));
    await waitFor(() => expect(ho.fetchHandover).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
    expect(lacks()).toBeNull();
  });

  it.each([
    ["delivered", { status: "delivered", picked_up_at: ago(2), delivered_at: ago(1) }],
    ["held over a day", { status: "picked_up", picked_up_at: ago(25) }],
  ])("%s: I didn't get it shows, still without the order's I got it", async (_n, over) => {
    tasks.fetchTaskView.mockResolvedValue(view(over));
    actions();
    await waitFor(() => expect(lacks()).toBeTruthy());
    expect(screen.queryByRole("button", { name: "I got it" })).toBeNull();
  });

  it("a pickup order keeps its own I got it and reads no task", async () => {
    actions(order({ fulfillment: "pickup" } as Partial<ShopOrder>));
    expect(await screen.findByRole("button", { name: "I got it" })).toBeTruthy();
    expect(delivery.fetchOrderHelprTask).not.toHaveBeenCalled();
  });
});

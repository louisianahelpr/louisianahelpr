/**
 * Shops money rules, the two waiting windows (owner, 2026-12-22):
 *
 *  1. SHO-263: after "I got it" the buyer has 24 hours to say something is wrong, and the shop's payout line names
 *     when the money goes out.
 *  2. SHO-300 / SHO-364: a reported no-show waits 48 hours. The buyer has "I was there"; the shop can still say it
 *     handed the order over.
 *
 * @mutate src/components/shops/ShopHandoverActions.tsx |       if (missedSaid) return contestNoShow(order.id, note, withPhoto); |
 * @mutate src/components/shops/ShopHandoverActions.tsx |       if (afterGotIt) return reportProblemAfterHandover(order.id, note, withPhoto); |
 * @mutate src/components/shops/ShopHandoverActions.tsx |   if (h?.no_show_at) { |   if (false) {
 * @mutate src/components/shops/ShopHandoverActions.tsx |     if (Date.now() >= until) return null; |
 * @mutate src/lib/shops/handover.ts | p.attempts === 0 && sendsAt > Date.now() | false
 * @mutate src/lib/shops/handover.ts |         if (!(buyerTimeEnds > Date.now())) return | if (false) return
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopOrder } from "@/lib/shops/orders";

const rpc = vi.hoisted(() => vi.fn(async (_name: string, _args?: Record<string, unknown>) => ({ data: null as unknown, error: null as unknown })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, rpc } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const handover = vi.hoisted(() => ({ fetchHandovers: vi.fn(async () => new Map<string, unknown>()) }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));

import { ShopHandoverActions } from "./ShopHandoverActions";
import { payoutText } from "@/lib/shops/handover";

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const order = (o: Partial<ShopOrder> = {}) => ({
  id: "o1", buyer_id: "b1", seller_id: "s1", shop_id: "sh1", status: "accepted", close_reason: null, ready_date: "2026-01-05",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000,
  premium_cents: 170, tax_cents: 0, total_cents: 2170, created_at: "", held_at: null, accept_by: null, accepted_at: "2026-01-01T00:00:00Z",
  captured_at: "2026-01-01T00:00:00Z", closed_at: null, handover_mode: "in_person", handed_over_at: null,
  shop_order_lines: [], preorder_item_id: null, preorder_moved_at: null, ...o,
}) as ShopOrder;
const show = (side: "buyer" | "shop", o: Partial<ShopOrder>, h: Record<string, unknown>) => {
  handover.fetchHandovers.mockResolvedValue(new Map([["o1", {
    order_id: "o1", ready_at: null, confirmed_at: null, confirmed_how: null, problem_at: null, problem_note: null,
    problem_withdrawn_at: null, shop_confirmed_at: null, no_show_at: null, ...h,
  }]]));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShopHandoverActions order={order(o)} side={side} userId={side === "buyer" ? "b1" : "s1"} />
    </QueryClientProvider>,
  );
};
/** Writes the note in the open sheet and presses its main button (the last one with that label). */
const send = async (label: RegExp) => {
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "The box was empty" } });
  const all = screen.getAllByRole("button", { name: label });
  fireEvent.click(all[all.length - 1]);
};

beforeEach(() => { rpc.mockClear(); });

describe("SHO-263: a day to say something is wrong", () => {
  it("offers the buyer a report for 24 hours after I got it, and sends it", async () => {
    show("buyer", { status: "handed_over", handed_over_at: ago(1) }, { confirmed_at: ago(1), confirmed_how: "buyer" });
    const box = await screen.findByTestId("shop-problem-after");
    fireEvent.click(box.querySelector("button")!);
    await send(/report/i);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("shops_report_problem_after_handover", { p_order_id: "o1", p_note: "The box was empty" }));
  });

  it("is gone once the 24 hours pass", async () => {
    show("buyer", { status: "handed_over", handed_over_at: ago(25) }, { confirmed_at: ago(25), confirmed_how: "buyer" });
    await waitFor(() => expect(handover.fetchHandovers).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("shop-problem-after")).toBeNull();
  });

  it("tells the shop when the waiting money goes out", () => {
    const p = { status: "pending" as const, amount_cents: 2000, debt_cents: 0, setup_fee_cents: 0, attempts: 0 };
    const waiting = payoutText({ ...p, handed_over_at: ago(4), next_attempt_at: new Date(Date.now() + 20 * HOUR).toISOString() }, "ready");
    const due = payoutText({ ...p, handed_over_at: ago(30), next_attempt_at: ago(1) }, "ready");
    // SMA-14: put off after the buyer's 24 hours are over: no false reason and no moving date.
    const putOff = payoutText({ ...p, handed_over_at: ago(66), next_attempt_at: new Date(Date.now() + HOUR / 4).toISOString() }, "ready");
    expect(waiting).toContain("once the buyer's time to report a problem is over");
    expect(putOff).toBe("$20.00 is yours. We're still sending it. You don't need to do anything.");
    expect(waiting).toContain("$20.00");
    expect(waiting).not.toBe(due);
  });
});

describe("SHO-300: a reported no-show waits for the buyer", () => {
  it("gives the buyer I was there", async () => {
    show("buyer", {}, { no_show_at: ago(1) });
    expect((await screen.findByTestId("shop-no-show-wait")).textContent).toContain("The shop says you missed this order");
    fireEvent.click(screen.getByRole("button", { name: "I was there" }));
    await send(/report/i);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("shops_contest_no_show", { p_order_id: "o1", p_note: "The box was empty" }));
  });

  it("tells the shop who it waits on, and still lets it hand over", async () => {
    show("shop", {}, { no_show_at: ago(1) });
    const box = await screen.findByTestId("shop-no-show-wait");
    expect(box.textContent).toContain("You said the buyer missed this order");
    expect(box.querySelector("button")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "I was there" })).toBeNull();
  });
});

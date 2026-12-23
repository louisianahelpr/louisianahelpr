/**
 * SHO-301 (owner 2026-12-22): the admin's "Refund part…" form, and the line both sides read on the order afterwards.
 *
 * @mutate src/components/admin/AdminShopsPartRefund.tsx |   const ready = cents !== null && !!p && p.blocked === null && note.trim().length > 0; |   const ready = cents !== null;
 * @mutate src/components/admin/AdminShopsPartRefund.tsx |         {sent && <p | {false && <p
 * @mutate src/components/admin/AdminShopsRefundTools.tsx |       <PartRefund orderId={orderId} /> |
 * @mutate src/components/shops/ShopOrderPartRefundLine.tsx |           {side === "buyer" |           {side !== "buyer"
 * @mutate src/components/shops/ShopOrderPartRefundLine.tsx |     enabled: !!order.handed_over_at, |     enabled: true,
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import type * as Orders from "@/lib/shops/orders";

const rpc = vi.hoisted(() => vi.fn());
const sendPart = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke: vi.fn() }, from: vi.fn() } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof Orders>()), adminRefundPart: sendPart }));

import { PartRefund } from "@/components/admin/AdminShopsPartRefund";
import ShopOrderPartRefundLine from "@/components/shops/ShopOrderPartRefundLine";

const ORDER = "0000000c-0000-4000-8000-0000000000aa";
const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>,
);
beforeEach(() => { rpc.mockReset(); sendPart.mockReset(); toast.success.mockReset(); });

describe("Admin: Refund part…", () => {
  const open = () => { wrap(<PartRefund orderId={ORDER} />); fireEvent.click(screen.getByRole("button", { name: "Refund part…" })); };
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const submit = () => screen.getByRole("button", { name: "Refund this part" });

  it("shows what the buyer gets, needs a note, then sends the cents typed", async () => {
    rpc.mockResolvedValue({ data: { blocked: null, items_cents: 500, premium_cents: 25, tax_cents: 35, refund_cents: 560, items_left_cents: 1300 }, error: null });
    sendPart.mockResolvedValue({ refundCents: 560, shopShareFrom: "payout", pending: false });
    open();
    type(/Item price to give back/, "5");
    expect(await screen.findByText(/Buyer gets \$5\.60 back: \$5\.00 of the price, \$0\.25 of the fee and \$0\.35 of the tax/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    type(/Note for our records/, "one jar broke");
    fireEvent.click(submit());
    await waitFor(() => expect(sendPart).toHaveBeenCalledWith(ORDER, 500, "damaged", "one jar broke", expect.stringMatching(/^[0-9a-f-]{36}$/)));
    expect(await screen.findByText(/Refund sent: \$5\.60 to the buyer\. The shop’s pay for this order is lower by its share\./)).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Refund part…" })).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("an order that can't have a part back says why and can't be sent", async () => {
    rpc.mockResolvedValue({ data: { blocked: "part_refund_too_big" }, error: null });
    open();
    type(/Item price to give back/, "900");
    type(/Note for our records/, "x");
    expect(await screen.findByText(/more than what is left of the item price/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it("sits with the other tools of an order", () => {
    expect(readFileSync(resolve("src/components/admin/AdminShopsRefundTools.tsx"), "utf8")).toContain("<PartRefund orderId={orderId} />");
  });
});

describe("the order card's line", () => {
  const row = { id: "r1", created_at: "2026-10-18T10:00:00Z", items_cents: 500, refund_cents: 560, status: "succeeded", from_next_pay: false };
  const order = { id: ORDER, handed_over_at: "2026-10-18T10:00:00Z" } as Orders.ShopOrder;

  it("the buyer reads what they got", async () => {
    rpc.mockResolvedValue({ data: [row], error: null });
    wrap(<ShopOrderPartRefundLine order={order} side="buyer" />);
    expect(await screen.findByText(/\$5\.60 of this order was refunded to you/)).toBeInTheDocument();
  });

  it("the shop reads what its pay went down by", async () => {
    rpc.mockResolvedValue({ data: [{ ...row, refund_cents: null }], error: null });
    wrap(<ShopOrderPartRefundLine order={order} side="shop" />);
    expect(await screen.findByText(/Your pay for this order is \$5(\.00)? less/)).toBeInTheDocument();
  });

  it("asks nothing before the order is handed over", () => {
    wrap(<ShopOrderPartRefundLine order={{ ...order, handed_over_at: null }} side="buyer" />);
    expect(rpc).not.toHaveBeenCalled();
  });
});

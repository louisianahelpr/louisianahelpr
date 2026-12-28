/**
 * press-every-control 51303077494 (/messages): opening an ENDED Declutter chat asked where its handover stands, and the
 * server answers that for paid and handed-over orders only, so every open logged a 404. The order's place in the cart
 * read says which it is; the handover is asked after it.
 */
// @mutate src/components/declutter/OrderTalkStep.tsx | const handover = useMyHandover(orderId, !!order); | const handover = useMyHandover(orderId);
import { describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const calls = vi.hoisted(() => ({ cart: 0, handover: [] as string[], lines: [] as unknown[] }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyCart: async () => { calls.cart++; return calls.lines; },
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async (id: string) => { calls.handover.push(id); return { order_id: id, status: "paid" }; },
  fetchMyBookings: async () => [],
}));
vi.mock("./paidOrders", async (orig) => ({ ...(await orig<typeof import("./paidOrders")>()), paidOrdersFromCart: (lines: unknown[]) => lines }));
vi.mock("./useOpenProblems", () => ({ useOpenProblems: () => new Map() }));
vi.mock("./useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ first: null }) }));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()), fetchOrderPickupTimes: async () => [] }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
import OrderTalkStep from "./OrderTalkStep";

const show = (lines: unknown[]) => {
  calls.cart = 0; calls.handover = []; calls.lines = lines;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><OrderTalkStep orderId="o1" side="seller" /></MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("a Declutter chat's step line", () => {
  it("asks nothing about the handover of an order that is no longer paid", async () => {
    show([]);
    await waitFor(() => expect(calls.cart).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.handover).toEqual([]);
  });
  it("still asks for a paid order", async () => {
    show([{ orderId: "o1", side: "seller", handover: "porch", status: "paid", lines: [] }]);
    await waitFor(() => expect(calls.handover).toEqual(["o1"]));
  });
});

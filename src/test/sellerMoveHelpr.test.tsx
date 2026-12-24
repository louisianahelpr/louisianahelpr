/**
 * FTU-0986: a seller's order card says a Helpr, not the buyer, is coming for the item once the buyer's moving job is
 * hired. Before the RPC exists on the server (PGRST202) the card stays as it was.
 * @mutate src/components/declutter/SellerMoveHelpr.tsx | return data ? <p | return !data ? <p
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | order.side === "seller" && !problem && !noShowWaiting && <SellerMoveHelpr | order.side === "buyer" && !problem && !noShowWaiting && <SellerMoveHelpr
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { SellerMoveHelpr } from "@/components/declutter/SellerMoveHelpr";

const show = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <SellerMoveHelpr orderId="o1" />
  </QueryClientProvider>,
);

describe("FTU-0986: the seller's card names the Helpr picking the item up", () => {
  beforeEach(() => rpc.mockReset());

  it("says so when the buyer's moving job is hired", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    show();
    expect(await screen.findByRole("status")).toHaveTextContent(/Helpr/);
    expect(rpc).toHaveBeenCalledWith("declutter_order_move_helpr_booked", { p_order_id: "o1" });
  });

  it.each([
    ["no moving job is hired", { data: false, error: null }],
    ["the server does not have the read yet", { data: null, error: { code: "PGRST202", message: "Could not find the function public.declutter_order_move_helpr_booked" } }],
  ])("says nothing when %s", async (_why, res) => {
    rpc.mockResolvedValue(res);
    show();
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is drawn on the seller's card only", () => {
    const src = readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8");
    expect(src.length).toBeGreaterThan(30000);
    expect(src).toContain('order.side === "seller" && !problem && !noShowWaiting && <SellerMoveHelpr orderId={order.orderId} />');
  });
});

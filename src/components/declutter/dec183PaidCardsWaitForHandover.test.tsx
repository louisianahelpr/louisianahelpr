/**
 * DEC-183 (Declutter deep audit 12-03): the paid order cards drew before their handover rows answered, so a porch
 * seller's "Next: Put it out" flipped to "It's out. Waiting on the buyer" and the buyer's "I got it" popped in late.
 * PaidOrdersSection now reads every card's handover row itself (usePaidHandoverRowsWait), in ONE batched
 * declutter_my_order_cards call, under the cards' own key, and keeps the bones up until they answer.
 * jsdom cannot measure a shift; this pins what is asked, how many calls it takes, and when the wait ends.
 * Not re-measured in a browser (no Playwright run in this lane): the request count and CLS at 375 are still owed.
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |   const cardsWait = waitingOnReads \|\| !problemsAnswered \|\| handoversWait; |   const cardsWait = waitingOnReads \|\| !problemsAnswered;
 * @mutate src/components/declutter/usePaidHandoverRows.ts |   return rows.some((q) => q.isPending && q.fetchStatus === "fetching"); |   return false;
 * @mutate src/components/declutter/usePaidHandoverRows.ts |     queries: ids.map((id) => ({ queryKey: ["declutter", "handover", id], queryFn: () => fetchMyHandover(id) })), |     queries: ids.map((id) => ({ queryKey: ["declutter", "handover-section", id], queryFn: () => fetchMyHandover(id) })),
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => {
  let release: () => void = () => {};
  return {
    calls: [] as { name: string; args: { p_order_ids?: string[] } }[],
    gate: () => new Promise<void>((res) => { release = res; }),
    release: () => release(),
  };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: { p_order_ids?: string[] }) => {
      h.calls.push({ name, args });
      await h.gate();
      return { data: (args.p_order_ids ?? []).map((id) => ({ order_id: id, other_id: null, handover: { order_id: id, set_out_at: "2026-12-12T10:00:00Z" }, problem: null, refund: null })), error: null };
    },
  },
}));

import { usePaidHandoverRowsWait, handoverRowWanted } from "./usePaidHandoverRows";
import { __resetOrderCardsForTests } from "@/lib/declutter/orderCards";
import type { PaidOrder } from "./paidOrders";

const order = (orderId: string, status: string, side: "buyer" | "seller") => ({ orderId, status, side }) as unknown as PaidOrder;

beforeEach(() => { h.calls.length = 0; __resetOrderCardsForTests(); });

describe("DEC-183: the paid cards wait for their handover rows, read in one call", () => {
  it("asks only what the card would ask (paid; a seller's handed-over order with a payout)", () => {
    expect(handoverRowWanted(order("a", "paid", "buyer"), null)).toBe(true);
    expect(handoverRowWanted(order("b", "handed_over", "seller"), { order_id: "b" } as never)).toBe(true);
    expect(handoverRowWanted(order("c", "handed_over", "seller"), null)).toBe(false);
    expect(handoverRowWanted(order("d", "handed_over", "buyer"), { order_id: "d" } as never)).toBe(false);
    expect(handoverRowWanted(order("e", "refunded", "seller"), { order_id: "e" } as never)).toBe(false);
  });

  it("waits while the rows are on the way, in ONE batched call, and seeds the cards' own key", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const orders = [order("o1", "paid", "seller"), order("o2", "paid", "buyer"), order("o3", "paid", "seller"), order("o4", "refunded", "buyer")];
    const { result } = renderHook(() => usePaidHandoverRowsWait(orders, []), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });
    await waitFor(() => expect(h.calls.length).toBe(1));
    expect(result.current).toBe(true);
    expect(h.calls[0].name).toBe("declutter_my_order_cards");
    expect(h.calls[0].args.p_order_ids).toEqual(["o1", "o2", "o3"]);
    await act(async () => { h.release(); });
    await waitFor(() => expect(result.current).toBe(false));
    expect(h.calls.length).toBe(1);
    expect((qc.getQueryData(["declutter", "handover", "o1"]) as { set_out_at: string }).set_out_at).toBe("2026-12-12T10:00:00Z");
    expect(qc.getQueryData(["declutter", "handover", "o4"])).toBeUndefined();
  });

  it("PaidOrdersSection's bones wait on it, and the card reads the same rule and key", () => {
    const s = blankComments(readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8"));
    expect(s.length).toBeGreaterThan(10_000);
    expect(s).toContain("const handoversWait = usePaidHandoverRowsWait(shown, payouts.data);");
    expect(s).toContain("const cardsWait = waitingOnReads || !problemsAnswered || handoversWait;");
    expect(s.indexOf("usePaidHandoverRowsWait(shown")).toBeLessThan(s.indexOf("if (shown.length === 0 || !userId) return null;"));
    expect(s).toMatch(/queryKey: \["declutter", "handover", order\.orderId\], queryFn: \(\) => fetchMyHandover\(order\.orderId\),\s*enabled: handoverRowWanted\(order, payout\) \}\)/);
  });
});

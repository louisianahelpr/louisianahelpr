/**
 * FTUD-273 (Declutter first-time-user audit 12-11): payout history stopped at Stripe's last 20. When stripe-payouts
 * says there are more (payouts_has_more), "Show older payouts" reads the next 20 ({ payouts_after: <last id> }) and
 * adds them under the first; the button leaves once Stripe says there are no more. Server side:
 * src/test/edge/stripePayoutsOlderPages.test.ts.
 * @mutate src/pages/profile/PayoutHistory.tsx |   const hasMore = olderHasMore ?? !!stripeData?.payouts_has_more; |   const hasMore = false;
 * @mutate src/pages/profile/PayoutHistory.tsx |     onSuccess: (page) => { setOlder((o) => [...o, ...page.payouts]); setOlderHasMore(page.has_more); }, |     onSuccess: (page) => { setOlderHasMore(page.has_more); },
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const po = (n: number) => ({ id: `po_${String(n).padStart(8, "0")}`, amount: 1000 + n, currency: "usd", status: "paid", arrival_date: 1_760_000_000 - n * 86_400, method: "standard", created: 1_760_000_000 - n * 86_400, description: null });
const calls = vi.hoisted(() => ({ bodies: [] as unknown[] }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "user-1" }, profile: null, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "is", "in", "order", "limit", "gte", "lte", "not", "or"]) b[op] = () => b;
  b.maybeSingle = () => Promise.resolve({ data: null, error: null });
  b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
  return {
    supabase: {
      from: () => b,
      rpc: () => Promise.resolve({ data: [], error: null }),
      functions: {
        invoke: (_name: string, opts: { body?: Record<string, unknown> }) => {
          calls.bodies.push(opts?.body ?? null);
          if (opts?.body && "payouts_after" in opts.body) return Promise.resolve({ data: { payouts: [po(20), po(21)], has_more: false }, error: null });
          return Promise.resolve({
            data: { connected: true, payouts_enabled: true, available: [], pending: [], payouts: Array.from({ length: 20 }, (_, i) => po(i)), payouts_has_more: true },
            error: null,
          });
        },
      },
    },
  };
});

import PayoutHistory from "./PayoutHistory";

describe("FTUD-273: payout history pages past the first 20", () => {
  it("Show older payouts reads the next page after the last one and adds it; then the button leaves", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/profile?tab=payout_history"]}><PayoutHistory /></MemoryRouter>
      </QueryClientProvider>,
    );
    const btn = await screen.findByRole("button", { name: "Show older payouts" });
    expect(container.querySelectorAll("[data-payout-row]")).toHaveLength(20);
    fireEvent.click(btn);
    await waitFor(() => expect(container.querySelectorAll("[data-payout-row]")).toHaveLength(22));
    expect(calls.bodies).toContainEqual({ payouts_after: po(19).id });
    expect(screen.queryByRole("button", { name: "Show older payouts" })).toBeNull();
  });
});

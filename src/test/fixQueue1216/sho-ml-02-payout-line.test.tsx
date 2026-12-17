/**
 * Audit 12-03 Shops, lane sho-02 (12-16).
 * SHO-266: every pending shop payout read "...once it's set up and nothing is holding it" (a shop whose payouts work
 * read it as a missed step), with no link; a sent one had no date; a failed one had no link to the payout account.
 *
 * @mutate src/components/shops/ShopPayoutLine.tsx |       {payoutText(payout, setup)} |       {payoutText(payout)}
 * @mutate src/lib/shops/handover.ts |     case "succeeded": return p.executed_at |     case "succeeded": return false
 * @mutate src/components/shops/ShopPayoutLine.tsx |       {failedRetrying ? <FailedPayoutLink /> : null} |       {null}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ShopPayout } from "@/lib/shops/handover";

const state = vi.hoisted(() => ({ block: null as null | "paused" | "needs_hire", prompt: "none" as "none" | "setup" | "reserve" | "error" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => state.block }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: state.prompt }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { user_id: "u1" } }) }));

import { ShopPayoutLine } from "@/components/shops/ShopPayoutLine";

const payout = (over: Partial<ShopPayout> = {}): ShopPayout => ({
  id: "p1", order_id: "o1", items_cents: 2400, debt_cents: 0, setup_fee_cents: 0, amount_cents: 2400, status: "pending",
  attempts: 0, created_at: "2026-12-08T10:00:00Z", executed_at: null, ...over,
}) as ShopPayout;
const line = (p: ShopPayout) => {
  render(<MemoryRouter><ShopPayoutLine payout={p} /></MemoryRouter>);
  return screen.getByTestId("shop-payout-line");
};

beforeEach(() => { state.block = null; state.prompt = "none"; });
afterEach(cleanup);

describe("SHO-266: the payout line says where this shop stands", () => {
  it("payouts work: being sent, and when banks show it", () => {
    expect(line(payout()).textContent).toBe("$24.00 is being sent to your payout account. Most banks show it in 2 to 5 business days.");
  });

  it("no payout account: waiting, with a Set up payouts link to You > Money", () => {
    state.prompt = "setup";
    const el = line(payout());
    expect(el.textContent).toBe("$24.00 is waiting for you. Set up payouts to get it. Set up payouts");
    expect(screen.getByRole("link", { name: "Set up payouts" }).getAttribute("href")).toBe("/profile?tab=payment");
  });

  it("setup not offered right now: waits safely, no link", () => {
    state.block = "paused";
    expect(line(payout()).textContent).toBe("$24.00 is waiting for you. It stays safe here until payouts open.");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("never 'Settings' or a hold that isn't there", () => {
    for (const prompt of ["none", "setup"] as const) {
      state.prompt = prompt;
      expect(line(payout()).textContent).not.toMatch(/Settings|nothing is holding/);
      cleanup();
    }
  });

  it("a sent payout names its day", () => {
    expect(line(payout({ status: "succeeded", executed_at: "2026-12-08T18:00:00Z" })).textContent)
      .toBe("$24.00 sent to your payout account on Tue, Dec 8. Most banks show it in 2 to 5 business days.");
  });

  it("a failed payout links to the payout account", () => {
    line(payout({ status: "failed", attempts: 2 }));
    expect(screen.getByRole("link").getAttribute("href")).toBe("/profile?tab=payment");
  });
});

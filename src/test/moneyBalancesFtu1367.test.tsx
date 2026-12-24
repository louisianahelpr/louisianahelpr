// @mutate src/components/profile/earningsTab/MoneyBalances.tsx | if (giftCents <= 0 && creditCents <= 0) return null; |
// FTU-1367: Money lists a spendable gift card balance and referral credit, only when above $0.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = { giftCents: [] as number[], credits: [] as Array<{ amount: number }> };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useSpendableGiftCards", () => ({
  useSpendableGiftCards: () => ({ cards: state.giftCents.map((c, i) => ({ id: `g${i}`, amountCents: c, expiresAt: null, claimed: true })) }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = (col: string) => (col === "redeemed" ? Promise.resolve({ data: state.credits, error: null }) : chain);
  return { supabase: { from: () => chain } };
});

import { MoneyBalances } from "@/components/profile/earningsTab/MoneyBalances";

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <MoneyBalances />
      </MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  state.giftCents = [];
  state.credits = [];
});

describe("FTU-1367: balances on Money", () => {
  it("shows the gift card balance and referral credit with their links", async () => {
    state.giftCents = [2000, 500];
    state.credits = [{ amount: 5 }];
    renderIt();
    expect(await screen.findByText("$5.00")).toBeTruthy();
    expect(document.querySelector('[data-money-balance="gift"]')?.textContent).toContain("$25.00");
    expect(screen.getByRole("link", { name: "Use it" }).getAttribute("href")).toBe("/profile?tab=gift_card&show=received");
    expect(screen.getByRole("link", { name: "See it" }).getAttribute("href")).toBe("/profile?tab=referral");
  });

  it("shows nothing at $0", async () => {
    renderIt();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-money-balances]")).toBeNull();
  });
});

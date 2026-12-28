/**
 * Audit 2026-10-28 P5-1: /shops/mine said "You need to be 18 or older and have
 * payouts set up", but a member with no payout account opened a shop at once.
 * The server is right: since the owner's 2026-10-27 rule (payout setup only
 * when money is owed, migration 20261027163240) shops_assert_owner_eligible has
 * no payout gate (src/test/payoutSetupOnlyWhenOwed.test.ts pins that). So the
 * COPY changes: 18 or older only, payouts at the first sale.
 *
 * Shops audit 11-08 #9: it also says, before the form, that the one-time setup fee comes out of the first payout.
 * No ID check for Shops (owner 2026-11-20), so the intro never mentions one.
 *
 * @mutate src/components/shops/ShopOpenIntro.tsx | t("sed.introPayoutsFee", { fee: dollars(fee) }) | "You need payouts set up first."
 * @mutate src/components/shops/ShopOpenIntro.tsx | <p className="text-ds-13 text-foreground">{t("sed.intro")}</p> | <p className="text-ds-13 text-foreground">{t("sed.intro")}{" "}Before your first item goes live you verify your ID once (about 2 minutes).</p>
 * @mutate src/components/shops/ShopOpenIntro.tsx | t("sed.introPayoutsFee", { fee: dollars(fee) }) | t("sed.introPayouts")
 * SHO-055: a card a stranger can read (what Shops is for, the card hold, the private address, live at once); no 18+ line
 * (every member attests it at sign-up); the setup fee only when the live amount is above $0 (0 on prod, 12-15).
 * @mutate src/components/shops/ShopOpenIntro.tsx | feeCents !== null && feeCents > 0 ? feeCents : null | feeCents !== null ? feeCents : null
 * @mutate src/components/shops/ShopOpenIntro.tsx |         <li>{t("sed.introHold")}</li> |
 *
 * V-463 (audit 12-3): the intro also says how selling pays (full price kept, buyers pay in the app, money to the bank
 * after the buyer gets the order) and asks for bank details at the first sale.
 * @mutate src/components/shops/ShopOpenIntro.tsx | <li data-shop-open-money="">{t("sed.introMoney")}</li> | <li data-shop-open-money=""></li>
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
const fee = vi.hoisted(() => ({ cents: 200 as number | null }));
vi.mock("@/hooks/useOnboardingFee", () => ({ useOnboardingFeeCents: () => fee.cents }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchMyShopId: async () => null,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_label: "Food" }],
}));

import ShopEditPage from "@/pages/shops/ShopEditPage";

function mountForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops/mine"]}>
        <Routes>
          <Route path="/shops/mine" element={<ShopEditPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("/shops/mine intro: what opening a shop means", () => {
  it("a card: free, what it is for, the card hold, the private address, live at once; payouts at the first sale", async () => {
    fee.cents = 200;
    mountForm();
    expect(await screen.findByRole("heading", { name: "Open a shop" })).toBeTruthy();
    const card = document.querySelector("[data-shop-open-intro]") as HTMLElement;
    const text = card.textContent ?? "";
    expect(screen.getByRole("heading", { name: "Open your shop. It's free." })).toBeTruthy();
    expect(text).toMatch(/Used things go in Declutter\./);
    expect(text).toMatch(/card is held, not charged\. You have up to 24 hours to accept/);
    expect(text).toMatch(/street address stays private until you accept an order/);
    expect(text).toMatch(/shows to members as soon as you tap Open my shop/);
    // V-463 (audit 12-3): no "Payouts" jargon; says what the shop keeps, how buyers pay and when the bank is asked for.
    expect(text).toMatch(/You add your bank details when you make your first sale/);
    expect(text).toMatch(/You keep the full price you set\. Buyers pay in the app, and we send your money to your bank after the buyer gets their order\./);
    expect(text).not.toMatch(/Payouts come later/);
    // Every member attests 18+ at sign-up; no ID check for Shops (owner 2026-11-20).
    expect(text).not.toMatch(/18 or older/);
    expect(text).not.toMatch(/verify your ID|ID check/i);
    expect(text).toMatch(/a one-time \$2 account setup fee comes out of your first payout\./);
    // Never a precondition on payouts before opening.
    expect(text).not.toMatch(/have payouts set up|payouts? (?:must|need)|add your bank (?:first|before)/i);
  });

  it.each([[0], [null]])("live fee %s: no setup fee is named", async (cents) => {
    fee.cents = cents;
    mountForm();
    await screen.findByRole("heading", { name: "Open a shop" });
    const text = (document.querySelector("[data-shop-open-intro]") as HTMLElement).textContent ?? "";
    expect(text).toMatch(/You add your bank details when you make your first sale\./);
    expect(text).not.toMatch(/setup fee/);
    fee.cents = 200;
  });
});

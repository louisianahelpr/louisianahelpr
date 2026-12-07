/**
 * Fix queue 1203, Q1-10 (second pass, 12-07). One test per finding, named by its id.
 * V-241: visual-findings.json. FTU-0664 (same problem: FTU-1343): full-audit-findings-from-journal.json.
 *
 * @mutate src/components/declutter/SellPorchPlaces.tsx |           {noTimes ? t("lp.pp.noTimes") : <> |           {false ? t("lp.pp.noTimes") : <>
 * @mutate src/components/ReferralSection.tsx |           {!hasStripeAccount && payoutSetupAllowed ? ( |           {false ? (
 * @mutate src/components/ReferralSection.tsx |                 : payoutSetupAllowed\n |                 : false\n
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const h = vi.hoisted(() => ({
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  payoutAllowed: false,
  referral: {} as Record<string, unknown>,
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "seller-1" }, profile: null }) }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()),
  fetchMyPorchPlaces: async () => [],
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyPickupWindows: async () => h.windows,
}));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({ usePayoutSetupHireAllowed: () => h.payoutAllowed }));
vi.mock("@/hooks/useReferralData", () => ({
  useReferralData: () => ({ data: h.referral, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/components/referral/EnterReferralCodeCard", () => ({ EnterReferralCodeCard: () => null }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));

import { SellPorchPlaces } from "@/components/declutter/SellPorchPlaces";
import ReferralSection from "@/components/ReferralSection";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.windows = [];
  h.payoutAllowed = false;
  h.referral = {
    referralCode: "ABC123",
    credits: [{ id: "c1", amount: 5, reason: "referrer_bonus", redeemed: false, created_at: "2026-12-01T00:00:00Z" }],
    referralCount: 1,
    hasStripeAccount: false,
  };
});

describe("Q1-10 (12-07)", () => {
  it("V-241: with no pickup times saved, Declutter settings says so instead of showing Sat 9-12 as the seller's times", async () => {
    wrap(<SellPorchPlaces card />);
    const now = await waitFor(() => {
      const el = document.querySelector("[data-pickup-now]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(now.textContent).toBe(enListingParts["lp.pp.noTimes"]);
    expect(now.textContent).not.toMatch(/Sat|9:00 AM|Every day/);
    expect(enListingParts["lp.pp.noTimes"]).toBe("No pickup times yet. You pick them on your first listing, or add a pickup place below.");
    expect((esListingParts as Record<string, string>)["lp.pp.noTimes"]).toMatch(/^Todavía no tiene horarios de recogida/);
  });

  it("V-241: saved times still read as the seller's times (the same line Sell shows)", async () => {
    h.windows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts_local: "17:00:00", ends_local: "20:00:00" }));
    wrap(<SellPorchPlaces card />);
    await waitFor(() => expect(document.querySelector("[data-pickup-now]")?.textContent).toContain("Every day 5:00 PM–8:00 PM"));
    expect(document.querySelector("[data-pickup-now]")!.textContent).not.toContain(enListingParts["lp.pp.noTimes"]);
  });

  it("FTU-0664 FTU-1343: a member who can't open payouts yet is told when they can cash out, not 'Connect Stripe'", async () => {
    wrap(<ReferralSection userId="u1" />);
    const line = await waitFor(() => {
      const el = document.querySelector("[data-referral-cash-out-line]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(line.textContent).toBe("You can cash this out once you've been hired for a job or sold something. It stays here until then.");
    expect(line.className).not.toContain("truncate");
    expect(screen.queryByText("Connect Stripe to cash out")).toBeNull();
    expect(document.querySelector("[data-referral-set-up-payouts]")).toBeNull();
    expect(screen.getByRole("button", { name: "$5" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Cash out to your bank once your payout account is set up")).toBeTruthy();
    expect(screen.queryByText("Cash out directly to your Stripe account")).toBeNull();
  });

  it("FTU-0664 FTU-1343: once the server allows payout setup, the card links straight to it", async () => {
    h.payoutAllowed = true;
    wrap(<ReferralSection userId="u1" />);
    const link = await screen.findByRole("link", { name: "Set up payouts" });
    expect(link.getAttribute("href")).toBe("/profile?tab=earnings&focus=bank");
    expect(document.querySelector("[data-referral-cash-out-line]")!.textContent).toBe("Set up payouts to cash this out.");
    expect(screen.queryByRole("button", { name: "$5" })).toBeNull();
  });

  it("FTU-0664 FTU-1343: an account already connected still cashes out with the amount button", async () => {
    h.payoutAllowed = true;
    h.referral = { ...h.referral, hasStripeAccount: true };
    wrap(<ReferralSection userId="u1" />);
    expect((await screen.findByRole("button", { name: "$5" })).hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("link", { name: "Set up payouts" })).toBeNull();
  });

  it("FTU-0664 FTU-1343: the new referral words are in English and Spanish", () => {
    const en = enAccount as Record<string, string>;
    const es = esAccount as Record<string, string>;
    for (const k of ["ref.connect", "ref.step4", "ref.setUpLine", "ref.setUp"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      expect(en[k], k).not.toMatch(/Stripe|—/);
    }
  });
});

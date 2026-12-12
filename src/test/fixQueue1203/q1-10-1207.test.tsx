/**
 * Fix queue 1203, Q1-10 (second pass, 12-07). One test per finding, named by its id.
 * V-241: visual-findings.json. FTU-0664 (same problem: FTU-1343): full-audit-findings-from-journal.json.
 *
 * @mutate src/components/declutter/SellPorchPlaces.tsx |           {noTimes ? t(lastArea ? "lp.pp.noTimesNext" : "lp.pp.noTimes") : <> |           {false ? t(lastArea ? "lp.pp.noTimesNext" : "lp.pp.noTimes") : <>
 * @mutate src/components/declutter/SellPorchPlaces.tsx | t(lastArea ? "lp.pp.noTimesNext" : "lp.pp.noTimes") | t("lp.pp.noTimes")
 * @mutate src/components/declutter/FirstSalePickup.tsx | {tr(picked ? "sf.fs.times" : "sf.fs.timesNone")} | {tr("sf.fs.times")}
 * @mutate src/components/declutter/FirstSalePickup.tsx | <PickupTimesEditor windows={windows} setWindows={pickTimes} /> | <PickupTimesEditor windows={windows} setWindows={setWindows} />
 * @mutate src/components/declutter/SellerSetup.tsx |             {windows.length === 0 | {false
 * @mutate src/components/ReferralSection.tsx |           {!hasStripeAccount && payoutSetupAllowed ? ( |           {false ? (
 * @mutate src/components/ReferralSection.tsx |                 : payoutSetupAllowed\n |                 : false\n
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";

const h = vi.hoisted(() => ({
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  payoutAllowed: false,
  referral: {} as Record<string, unknown>,
  lastSetup: null as { areaLabel: string } | null,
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
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => h.lastSetup }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()),
  fetchSellerDefaults: async () => null,
}));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({ usePayoutSetupHireAllowed: () => h.payoutAllowed }));
// ReferralSection reads usePayoutSetupPaused() (the hire answer and the payout_setup switch); with the switch on it is
// exactly "not allowed by the server yet".
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => !h.payoutAllowed, usePayoutSetupBlock: () => (h.payoutAllowed ? null : "needs_hire") }));
vi.mock("@/hooks/useReferralData", () => ({
  useReferralData: () => ({ data: h.referral, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/components/referral/EnterReferralCodeCard", () => ({ EnterReferralCodeCard: () => null }));
// FTUD-194 (M12): the card now lists friends and a dated history (rpc referral_my_friends, referral_credit_removals);
// that list has its own tests, so here it is stubbed and this file reaches no Supabase.
vi.mock("@/components/referral/ReferralFriends", () => ({ ReferralFriends: () => null }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));

import { SellPorchPlaces } from "@/components/declutter/SellPorchPlaces";
import ReferralSection from "@/components/ReferralSection";
import { FirstSalePickup, useFirstSale } from "@/components/declutter/FirstSalePickup";
import { SellerSetupGate } from "@/components/declutter/SellerSetup";
import type { SellFlow } from "@/components/declutter/useSellFlowState";
import type { PickupWindow } from "@/lib/declutter/api";

/** Sell's Pickup box as the Sell screen runs it: useFirstSale reads the saved times, FirstSalePickup shows the box. */
function SellFirstSaleBox() {
  const [windows, setWindowsState] = useState<PickupWindow[]>([]);
  const s = {
    user: { id: "seller-1" },
    form: { pickupAddress: "", areaLabel: "", free: false },
    set: () => {},
    place: { locate: async () => null, inexact: false, locating: false, shareMyLocation: () => {} },
    windows,
    setWindows: (next: PickupWindow[] | ((ws: PickupWindow[]) => PickupWindow[])) => setWindowsState(next),
  } as unknown as SellFlow;
  const first = useFirstSale(s);
  return first.needs ? <FirstSalePickup s={s} needs={{ ...first.needs, pickup: false }} problem={null} /> : null;
}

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
  h.lastSetup = null;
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
    expect(enListingParts["lp.pp.noTimes"]).toBe("No pickup times yet. You pick them on your first listing, or add a pickup address below.");
    expect((esListingParts as Record<string, string>)["lp.pp.noTimes"]).toMatch(/^Todavía no tiene horarios de recogida/);
  });

  it("V-241: a seller with no times saved who has listed before is told 'your next listing', not 'your first listing'", async () => {
    h.lastSetup = { areaLabel: "Mid City" };
    wrap(<SellPorchPlaces card />);
    await waitFor(() => expect(document.querySelector("[data-pickup-now]")?.textContent).toBe(enListingParts["lp.pp.noTimesNext"]));
    expect(document.querySelector("[data-pickup-now]")!.textContent).not.toMatch(/first listing/);
    expect((esListingParts as Record<string, string>)["lp.pp.noTimesNext"]).toMatch(/^Todavía no tiene horarios de recogida\..*próximo anuncio/);
  });

  it("V-241: saved times still read as the seller's times (the same line Sell shows)", async () => {
    h.windows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts_local: "17:00:00", ends_local: "20:00:00" }));
    wrap(<SellPorchPlaces card />);
    await waitFor(() => expect(document.querySelector("[data-pickup-now]")?.textContent).toContain("Every day 5:00 PM–8:00 PM"));
    expect(document.querySelector("[data-pickup-now]")!.textContent).not.toContain(enListingParts["lp.pp.noTimes"]);
  });

  it("V-241: with no pickup times saved, Sell's Pickup box says so and says Post will save every day 5-8 PM", async () => {
    wrap(<SellFirstSaleBox />);
    const label = await waitFor(() => {
      const el = document.querySelector("[data-first-sale-times-label]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(label.textContent).toBe("No pickup times yet. If you post now, buyers can come:");
    expect(document.querySelector("[data-first-sale-times-line]")!.textContent).toBe("Every day 5:00 PM–8:00 PM");
    expect(document.querySelector("[data-first-sale-times]")!.textContent).not.toContain(enSellForm["sf.fs.times"]);
    // Once the seller changes them, they are the seller's times.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Sunday" }));
    expect(label.textContent).toBe("Buyers can come:");
  });

  it("V-241 FTU-1234: with no pickup times saved, Set up selling says so and says Save will keep every day 5-8 PM", async () => {
    wrap(<SellerSetupGate><p>form</p></SellerSetupGate>);
    const label = await waitFor(() => {
      const el = document.querySelector("[data-setup-times-label]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(label.textContent).toBe("No pickup times yet. If you save now, buyers can come:");
    expect(document.querySelector("[data-setup-times-line]")!.textContent).toBe("Every day 5:00 PM–8:00 PM");
    // Once the seller changes them, they are the seller's times; with every day off, "No pickup times yet." again.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Saturday" }));
    expect(label.textContent).toBe("Buyers can come:");
    for (const day of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) fireEvent.click(screen.getByRole("button", { name: day }));
    expect(document.querySelector("[data-setup-no-times]")!.textContent).toBe("No pickup times yet.");
  });

  it("V-241: all three screens open with the same 'No pickup times yet', in English and Spanish", () => {
    const en = enSellForm as Record<string, string>;
    const es = esSellForm as Record<string, string>;
    for (const k of ["sf.fs.timesNone", "sf.fs.setupNoTimes"]) {
      expect(en[k], k).toMatch(/^No pickup times yet\./);
      expect(es[k], k).toMatch(/^Todavía no tiene horarios de recogida\./);
    }
    expect(enListingParts["lp.pp.noTimes"]).toMatch(/^No pickup times yet\./);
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
    expect(screen.getByText("The $5 goes to your bank once you've sold something or been hired")).toBeTruthy();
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

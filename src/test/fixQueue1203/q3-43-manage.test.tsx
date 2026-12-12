/**
 * Fix queue 12-03 Q3-43: Manage listing (FTU-0853, its repeat FTU-1195, and FTU-1776). At the 2026-12-03 audit, about 16 rows sat in one sheet,
 * with trades, make-it-free and haul-away under "Price", and coined words ("savers", "a stopped price"). The everyday
 * rows (Price, Listing) now show first; offers and trades, if it doesn't sell, and delivery sit under "Selling extras".
 *
 * @mutate src/components/declutter/DeclutterManageListing.tsx |   const [extras, setExtras] = useState(false); |   const [extras, setExtras] = useState(true);
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <ManageGroup title={t("lp.m.gUnsold")}> | <ManageGroup title={t("lp.m.gPrice")}>
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/trades", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/trades")>()), fetchAcceptsTrades: async () => false }));
vi.mock("@/lib/declutter/api", () => ({
  fetchManageState: async () => ({ floor_price_cents: 3000, drops_stopped: false }),
  setListingPrice: vi.fn(), setListingDrops: vi.fn(), pauseListing: vi.fn(), relistListing: vi.fn(), withdrawItem: vi.fn(), markSoldElsewhere: vi.fn(),
  fetchAutoFreeDays: async () => 14,
  fetchItemDropState: async () => ({ sale_mode: "offers", last_price_drop_on: null, drop_pct: 5 }),
  setAutoFreeDays: vi.fn(),
  fetchKeepUp: async () => false,
  setKeepUp: vi.fn(),
  fetchMyItemPrivate: async () => ({ floor_price_cents: 3000, pickup_address: "x", pickup_lat: 0, pickup_lng: 0, auto_offers: false }),
  setOfferRules: vi.fn(), editListing: vi.fn(),
  fetchItemHandovers: async () => ["porch"],
  fetchSaverOfferState: async () => ({ saves: null, sends: new Map(), auto: new Map() }),
}));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));
vi.mock("@/lib/declutter/aiReply", () => ({ requestSuggestedFloor: vi.fn(), suggestedReplyErrorMessage: () => "unavailable" }));

import { ManageListingSheet } from "@/components/declutter/DeclutterManageListing";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclTop5";

const item = {
  id: "i1", seller_id: "me", status: "live", title: "Mid-century lamp", description: "", category: "home_decor",
  condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 3800, area_label: "Delcambre",
  area_lat: 29.9, area_lng: -91.9, created_at: "2026-10-18T00:00:00Z", live_at: "2026-12-01T00:00:00Z", porch_ok: true, accepts_offers: true,
};
function sheet() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>
    <ManageListingSheet item={item as never} coverUrl={null} open onOpenChange={() => {}} autoOffer={<span>auto row</span>} />
  </QueryClientProvider></MemoryRouter>);
}
const group = (title: string) => document.querySelector(`[data-manage-group="${title}"]`) as HTMLElement | null;

describe("Manage listing regrouped (FTU-0853 FTU-1195 FTU-1776)", () => {
  it("FTU-1776: Edit, Price, Pause, Mark sold elsewhere and Take down show first; the rest wait under Selling extras", async () => {
    sheet();
    expect(await screen.findByText("Lower the price each night if it doesn't sell")).toBeTruthy();
    // The Delete row reads "Take down" since fix queue Q4-65 (it takes the listing down).
    for (const name of ["Edit listing", "Change price or lowest price", "Pause listing", "Mark sold elsewhere", "Take down"]) {
      expect(screen.getAllByText(new RegExp(`^${name}`)).length).toBeGreaterThan(0);
    }
    const extras = screen.getByRole("button", { name: /^Selling extras/ });
    expect(extras.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("switch", { name: "Accept offers" })).toBeNull();
    expect(screen.queryByText("auto row")).toBeNull();
    expect(screen.queryByText("How it gets to buyers")).toBeNull();
    fireEvent.click(extras);
    expect(extras.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByRole("switch", { name: "Accept offers" })).toBeTruthy();
  });

  it("FTU-0853 FTU-1195: Price holds only price rows; offers and trades, if it doesn't sell, and delivery each have their own group", async () => {
    sheet();
    await screen.findByText("Lower the price each night if it doesn't sell");
    fireEvent.click(screen.getByRole("button", { name: /^Selling extras/ }));
    await screen.findByRole("switch", { name: "Accept offers" });
    const price = group("Price")!;
    expect(price.textContent).toMatch(/Change price/);
    expect(price.textContent).toMatch(/Lower the price each night if it doesn't sell/);
    expect(price.textContent).not.toMatch(/Accept offers|trades|make it free|haul-away|auto row/i);
    const offers = group("Offers and trades")!;
    expect(within(offers).getByRole("switch", { name: "Accept offers" })).toBeTruthy();
    expect(offers.textContent).toContain("auto row");
    const unsold = group("If it doesn't sell")!;
    expect(await within(unsold).findByRole("combobox", { name: "If it doesn't sell, make it free after" })).toBeTruthy();
    expect(group("Listing")!.textContent).toMatch(/Mark sold elsewhere/);
    expect(group("Listing")!.textContent).not.toMatch(/Keep it up/);
  });

  it("FTU-1195 FTU-1776: no 'savers' or 'stopped price' jargon in the renamed lines", async () => {
    expect(t("dt5.ao.off")).toBe("Send a lower offer to people who save it: off.");
    expect(t("dt5.ao.on", { pct: 10 })).toBe("Send a lower offer to people who save it: 10% off.");
    expect(t("dt5.home.savers1")).toBe("1 listing was saved: send those people an offer");
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: /^Selling extras/ }));
    expect(await screen.findByText("This happens even if you turned price drops off: on day 14 it's free.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/savers|stopped price/);
  });
});

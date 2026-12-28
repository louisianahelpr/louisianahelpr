/**
 * Fix queue 12-03 Q5-09: Declutter item page, Manage listing.
 *   DEC-073 / FTU-1211  the seller panel says "stop the drops" only when drops are on; a free item has no "new price" button
 *   DEC-369             Change price says up front the listing is in the seller's running sale
 *   DEC-375             haul-away opt-in is offered for free items too; the delivery row uses the sheet's text sizes
 *   FTU-0877            Mark sold is a destructive action and says "This can't be undone."
 *   FTU-1212            the sheet's summary lists the ways the seller ticked, not "porch pickup" for all
 *   DEC-368             bulk % off and shop sale wrote whole dollars; DSE-04 (12-28) made both the exact percent, since "10% off"
 *                       took 13% of a real shop's prices (SQL proof: src/test/pglite/dse02Dse04PercentOff.pglite.mjs)
 *
 * @mutate src/components/declutter/DeclutterManageListing.tsx | enabled: item.handovers === undefined }); | enabled: false });
 * @mutate src/components/declutter/DeclutterManageListing.tsx | dropsOn ? t("lp.m.linePaid") : t("lp.m.lineDropsOff") | t("lp.m.linePaid")
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <HaulAwayOptInRow itemId={item.id} rowClassName={ROW} /> | {!free && <HaulAwayOptInRow itemId={item.id} rowClassName={ROW} />}
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <SheetDestructiveAction onClick={() => takeDown.mutate(undefined)} disabled={takeDown.isPending}>\n                  {takeDown.isPending ? t("lp.m.working") | <SheetPrimaryAction onClick={() => takeDown.mutate(undefined)} disabled={takeDown.isPending}>\n                  {takeDown.isPending ? t("lp.m.working")
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { newestFunction } from "@/test/helpers/parityReaders";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const drop = vi.hoisted(() => ({ pct: 0, ways: ["porch"] as string[] }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/trades", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/trades")>()), fetchAcceptsTrades: async () => false }));
vi.mock("@/lib/declutter/api", () => ({
  fetchManageState: async () => ({ floor_price_cents: 3000, drops_stopped: false }),
  setListingPrice: vi.fn(), setListingDrops: vi.fn(), pauseListing: vi.fn(), relistListing: vi.fn(), withdrawItem: vi.fn(), markSoldElsewhere: vi.fn(),
  fetchAutoFreeDays: async () => 14,
  fetchItemDropState: async () => ({ sale_mode: "offers", last_price_drop_on: null, drop_pct: drop.pct }),
  setAutoFreeDays: vi.fn(),
  fetchKeepUp: async () => false,
  setKeepUp: vi.fn(),
  fetchHaulAwayOptIn: async () => false,
  setHaulAwayOptIn: vi.fn(),
  fetchMyItemPrivate: async () => ({ floor_price_cents: 3000, pickup_address: "x", pickup_lat: 0, pickup_lng: 0, auto_offers: false }),
  setOfferRules: vi.fn(), editListing: vi.fn(),
  fetchItemHandovers: async () => drop.ways,
  fetchSaverOfferState: async () => ({ saves: null, sends: new Map(), auto: new Map() }),
  fetchMyShopSale: async () => ({ id: "s1", percent_off: 20, starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-13T18:00:00Z", status: "on" }),
  fetchItemInMySale: async () => true,
}));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));
vi.mock("@/lib/declutter/aiReply", () => ({ requestSuggestedFloor: vi.fn(), suggestedReplyErrorMessage: () => "unavailable" }));

import { ManageListingSheet, SellerListingPanel } from "@/components/declutter/DeclutterManageListing";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclTop5";
import "@/lib/i18n/enDeclPanels";

const base = {
  id: "i1", seller_id: "me", status: "live", title: "Mid-century lamp", description: "", category: "home_decor",
  condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 3800, area_label: "Mid-City",
  area_lat: 29.9, area_lng: -91.9, created_at: "2026-10-18T00:00:00Z", live_at: "2026-12-01T00:00:00Z", porch_ok: true, accepts_offers: true,
};
const wrap = (ui: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);
const sheet = (item: object, startOn: "menu" | "price" = "menu") => wrap(<ManageListingSheet item={item as never} coverUrl={null} open onOpenChange={() => {}} startOn={startOn} />);

describe("Q5-09 Manage listing and the seller panel", () => {
  it("DEC-073 FTU-1211: with drops off the panel says turn them on; with drops on it says stop them", async () => {
    drop.pct = 0;
    const off = wrap(<SellerListingPanel item={base as never} coverUrl={null} />);
    expect(await screen.findByText("Change the price, turn on evening price drops, pause it or take it down.")).toBeTruthy();
    expect(screen.queryByText(/stop the (price )?drops/)).toBeNull();
    off.unmount();
    drop.pct = 5;
    wrap(<SellerListingPanel item={base as never} coverUrl={null} />);
    expect(await screen.findByText("Change the price, turn off price drops, pause it or take it down.")).toBeTruthy();
  });

  it("DEC-073: a paused free item has no 'new price' button and its note names only the photos", () => {
    wrap(<SellerListingPanel item={{ ...base, status: "paused", current_price_cents: 0 } as never} coverUrl={null} />);
    expect(screen.queryByText(t("lp.m.relistNew"))).toBeNull();
    expect(screen.getByText("Putting it back on sale brings back its photos.")).toBeTruthy();
    expect(screen.queryByText(/photos and price/)).toBeNull();
  });

  it("DEC-073: a paused priced item still offers a new price", () => {
    wrap(<SellerListingPanel item={{ ...base, status: "paused" } as never} coverUrl={null} />);
    expect(screen.getByText(t("lp.m.relistNew"))).toBeTruthy();
    expect(screen.getByText("Putting it back on sale brings back its photos and price.")).toBeTruthy();
  });

  it("DEC-369: Change price tells a seller in a running sale how it works before Save", async () => {
    sheet(base, "price");
    const note = await screen.findByText(/In your 20% sale until .*End the sale to lower it\. A higher price takes it out of the sale\./);
    expect(note.getAttribute("data-price-sale-note")).toBe("");
  });

  it("DEC-375: a free item can turn on haul-away from Manage", async () => {
    sheet({ ...base, current_price_cents: 0 });
    fireEvent.click(await screen.findByRole("button", { name: /^Selling extras/ }));
    expect(await screen.findByText(t("lp.haulOptTitle" as never))).toBeTruthy();
  });

  it("DEC-375: the per-listing delivery row uses the sheet's text sizes", () => {
    const src = readFileSync("src/components/declutter/SellerDeliverySettings.tsx", "utf8");
    const row = src.slice(src.indexOf("export function ItemDeliveryRow"));
    expect(row).toContain('className="block text-ds-15 font-semibold">{t("lp.dl.title")}');
    expect(row).toContain('className="block text-ds-13 text-muted-foreground">{deliverable');
    expect(row).not.toMatch(/text-sm|text-xs/);
  });

  it("FTU-0877: Mark sold is a destructive action and says it can't be undone", async () => {
    sheet(base);
    fireEvent.click(await screen.findByText("Mark sold elsewhere"));
    // FTUD-121/122 (64985c8177) reworded it: "it can't be put back on sale" is the can't-be-undone line now.
    expect(await screen.findByText(/It can't be put back on sale\./)).toBeTruthy();
    const go = screen.getByRole("button", { name: t("lp.m.markSold") });
    expect(go.className).toMatch(/destructive/);
  });

  it("FTU-1212: the summary lists every way ticked, in the checkout words", async () => {
    sheet({ ...base, handovers: ["porch", "meetup"] });
    expect(await screen.findByText("Mid-City · Porch pickup · Meet at a safe spot")).toBeTruthy();
  });

  it("FTU-1212: an older listing with no ways ticked still reads Porch pickup", async () => {
    sheet(base);
    expect(await screen.findByText("Mid-City · Porch pickup")).toBeTruthy();
  });

  it("FTU-1212: the item page's read carries no ways, so the summary reads them and lists porch and meetup", async () => {
    drop.ways = ["porch", "meetup"];
    try {
      sheet(base);
      expect(await screen.findByText("Mid-City · Porch pickup · Meet at a safe spot")).toBeTruthy();
    } finally { drop.ways = ["porch"]; }
  });

  // @mutate supabase/migrations/20261228061511_dse02_dse04_percent_off_is_that_percent.sql | round(r.current_price_cents * (100 - p_percent_off) / 100.0)::integer) | (floor(r.current_price_cents * (100 - p_percent_off) / 10000.0) * 100)::integer)
  it("DSE-04 (was DEC-368): both sale cuts take the percent picked, to the cent, and keep a chosen lowest price (each function's NEWEST definition)", () => {
    for (const fn of ["declutter_bulk_discount", "declutter_shop_sale_apply"]) {
      const body = newestFunction(fn).body;
      expect(body.match(/round\(r\.current_price_cents \* \(100 - (p_percent_off|v_sale\.percent_off)\) \/ 100\.0\)::integer/g)?.length, fn).toBe(1);
      expect(body, fn).not.toMatch(/floor\(r\.current_price_cents/);
      expect(body, fn).toContain("public.declutter_saver_floor(r.floor_price_cents, r.current_price_cents, r.drop_pct)");
    }
  });
});

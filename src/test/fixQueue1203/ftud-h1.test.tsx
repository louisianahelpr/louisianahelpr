/**
 * FTUD lane H1 (Declutter first-time-user findings 12-11): FTUD-3, FTUD-4, FTUD-12, FTUD-27, FTUD-28 and the US
 * ship-only switch. FTUD-18 is guarded in src/components/declutter/sellerSetup.test.tsx. The server half of FTUD-4,
 * FTUD-12, FTUD-28 and the switch is RUN in src/test/pglite/declutterLouisianaChecks.pglite.mjs; this file keeps the
 * app's copy of the Louisiana outline equal to the migration's and checks every screen change.
 *
 * @mutate src/lib/declutter/louisiana.ts |   [-89.65, 31.08], [-89.45, 30.18] |   [-89.65, 31.08], [-88.95, 30.18]
 * @mutate src/lib/declutter/louisiana.ts |   if (zip && !/^(70[013-8]\|71[0-4])/.test(zip)) return true; |   if (zip && !/^[0-9]/.test(zip)) return true;
 * @mutate src/components/declutter/SellerAddressField.tsx |     if (addressSaysOutsideLouisiana(typed)) setTypedOutside(true); |
 * @mutate src/components/declutter/SellForLouisiana.tsx |       {t(usShip ? "sf.forLouisianaUsShip" : "sf.forLouisiana")} |       {t("sf.forLouisiana")}
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |       if (deliveryDirty && deliverySave.current) await deliverySave.current(); |
 * @mutate src/components/declutter/SellerDeliverySettings.tsx |       {!bind && <div className="flex flex-wrap gap-2"> |       {<div className="flex flex-wrap gap-2">
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |   const offUnanswered = deliverOff && (affected.isPending \|\| affected.isError \|\| (affectedList.length > 0 && offChoice === null)); |   const offUnanswered = false;
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | await stopMySellerDeliveryAs(offChoice ?? "porch", affectedList) | await stopMySellerDeliveryAs("porch", affectedList)
 * @mutate src/lib/declutter/browseFilters.ts |   if (f.shipsOnly && item.current_price_cents > 0 && ships?.has(item.id) === true) return false; |
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |           {shipping && <Chip on={!!filters.shipsOnly} |           {false && <Chip on={!!filters.shipsOnly}
 * @mutate src/components/declutter/SellShipAsk.tsx |   if (!on \|\| s.isGuest | if (true \|\| !on \|\| s.isGuest
 * @mutate src/components/declutter/ItemPickupBlock.tsx |   if (ships) rows.push( |   if (false) rows.push(
 * @mutate src/components/declutter/DeclutterItemCard.tsx |       {ships && item.current_price_cents > 0 && <span data-card-ships="" |       {false && <span data-card-ships=""
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({
  features: new Set<string>(),
  defaults: null as unknown,
  saved: null as unknown,
  toasts: [] as string[],
  delivery: null as unknown,
  deliverySaves: [] as unknown[],
  schedule: 0,
  affected: [] as { id: string; title: string }[],
  stopAs: [] as unknown[],
  addressProps: null as null | { onBlurred?: () => void; onPick?: (p: unknown) => void },
}));
vi.mock("sonner", () => ({ toast: Object.assign((m: string) => { h.toasts.push(m); }, { success: vi.fn(), error: (m: string) => { h.toasts.push(`error:${m}`); } }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => h.features.has(k), useFeatureStatus: (k: string) => ({ on: h.features.has(k), settled: true }) }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<object>()),
  fetchSellerDefaults: async () => h.defaults,
  saveSellerDefaults: async (_u: string, d: unknown) => { h.saved = d; return true; },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyItems: async () => [] }));
vi.mock("@/components/declutter/DeclutterOffersForAll", () => ({ OffersForAllListings: () => null }));
vi.mock("@/components/declutter/BundleDiscountCard", () => ({ BundleDiscountCard: () => null, bundleRuleKey: () => ["b"], useBundleRule: () => ({ data: null }) }));
vi.mock("@/components/declutter/DeclutterPickupTimes", async (orig) => ({ ...(await orig<object>()), PickupTimesEditor: () => null }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({
  ...(await orig<object>()),
  fetchMySellerDelivery: async () => h.delivery,
  saveDeliverySchedule: async () => { h.schedule += 1; return h.delivery; },
  saveSellerDelivery: async (enabled: boolean, rate: number, radius: number, freeOver: number | null) => {
    h.deliverySaves.push({ enabled, rate, radius, freeOver });
    return { ...(h.delivery as object), enabled, rate_cents: rate, radius_miles: radius, free_over_cents: freeOver };
  },
}));
vi.mock("@/lib/declutter/stopSellerDelivery", async (orig) => ({
  ...(await orig<object>()),
  fetchDeliveryOnlyListings: async () => h.affected,
  stopMySellerDeliveryAs: async (choice: string, affected: unknown[]) => { h.stopAs.push({ choice, n: affected.length }); return affected.length; },
}));
vi.mock("@/components/postjob/AddressAutocomplete", () => ({
  AddressAutocomplete: (p: { value: string; onBlurred?: () => void; onPick?: (x: unknown) => void }) => {
    h.addressProps = p;
    return <input aria-label="address" value={p.value} readOnly />;
  },
}));

const { LA_OUTLINE, inLouisiana, addressSaysOutsideLouisiana } = await import("@/lib/declutter/louisiana");
const { onlyDelivers } = await import("@/lib/declutter/stopSellerDelivery");
const { ListingDefaultsCard } = await import("@/components/declutter/DeclutterListingDefaults");
const { SellForLouisianaLine } = await import("@/components/declutter/SellForLouisiana");
const { SellerAddressField } = await import("@/components/declutter/SellerAddressField");
const { SellShipAsk } = await import("@/components/declutter/SellShipAsk");
const { applyBrowseFilters, NO_FILTERS, activeFilterCount, browseStateFromParams, browseStateInParams } = await import("@/lib/declutter/browseFilters");
const { declutterFilterSections } = await import("@/components/declutter/DeclutterFilterPanel");

const MIGRATION = "20261212040000_declutter_louisiana_checks_us_ship_only.sql";
const sql = () => blankSqlComments(readFileSync(join(process.cwd(), "supabase/migrations", MIGRATION), "utf8"));
const src = (f: string) => blankComments(readFileSync(join(process.cwd(), f), "utf8"));
const wrap = (ui: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);

beforeEach(() => {
  h.features = new Set(); h.saved = null; h.toasts = []; h.deliverySaves = []; h.schedule = 0; h.affected = []; h.stopAs = []; h.addressProps = null;
  h.delivery = { enabled: false, rate_cents: null, free_over_cents: null, radius_miles: 10, windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }], days_off: [], items_off: [], rules: undefined };
});
afterEach(() => cleanup());

describe("FTUD-12 / FTUD-4: Louisiana, the same rule in the app and on the server", () => {
  it("the app's outline is the migration's, point for point (inventory floor: a real outline)", () => {
    const body = /v_poly constant float8\[\] := ARRAY\[([\s\S]*?)\];/.exec(sql())?.[1] ?? "";
    const pts = [...body.matchAll(/\[(-?[\d.]+),\s*(-?[\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(pts.length).toBeGreaterThan(10);
    expect(pts).toEqual(LA_OUTLINE.map((p) => [...p]));
  });

  it("Louisiana towns are in, the neighbors' cities are out (the PGlite proof runs the same cases in SQL)", () => {
    for (const [lat, lng] of [[30.45, -91.15], [29.95, -90.07], [32.52, -93.75], [30.23, -93.22], [32.51, -92.12], [30.28, -89.78], [32.80, -91.18], [30.19, -93.58]]) {
      expect(inLouisiana(lat, lng, null)).toBe(true);
    }
    for (const [lat, lng] of [[32.78, -96.80], [29.76, -95.37], [32.30, -90.18], [30.37, -89.09], [30.08, -94.10], [34.75, -92.29], [31.24, -90.45]]) {
      expect(inLouisiana(lat, lng, null)).toBe(false);
    }
    expect(addressSaysOutsideLouisiana("9 Elm St, Dallas, TX 75201")).toBe(true);
    expect(addressSaysOutsideLouisiana("9 Elm St, Jackson, MS")).toBe(true);
    // A ZIP alone says it too.
    expect(addressSaysOutsideLouisiana("9 Elm St, Dallas 75201")).toBe(true);
    expect(addressSaysOutsideLouisiana("9 Elm St, Lafayette 70501")).toBe(false);
    expect(addressSaysOutsideLouisiana("2 Oak Ave, Monroe, LA 71201, USA")).toBe(false);
    expect(inLouisiana(30.45, -91.15, "9 Elm St, Dallas, TX 75201")).toBe(false);
  });

  it("the server checks at save and at posting; the switch ships OFF and is registered", () => {
    const s = sql();
    expect(s).toMatch(/BEFORE INSERT OR UPDATE OF address, lat, lng ON public\.declutter_porch_places/);
    expect(s).toMatch(/BEFORE UPDATE OF status ON public\.declutter_items[\s\S]{0,120}OLD\.status = 'draft'/);
    expect(s).toMatch(/RAISE EXCEPTION 'delivery_outside_louisiana'/);
    expect(s).toMatch(/\('declutter_us_ship_only_sellers', 'off',/);
    expect(src("src/config/featureSwitches.ts")).toContain('"declutter_us_ship_only_sellers"');
    // No later migration restates what this one changed without the check.
    const later = readdirSync(join(process.cwd(), "supabase/migrations")).filter((f) => f > MIGRATION && f.endsWith(".sql"));
    for (const f of later) {
      expect(readFileSync(join(process.cwd(), "supabase/migrations", f), "utf8")).not.toMatch(/FUNCTION public\.declutter_set_delivery_dropoff\(/);
    }
  });

  it("FTUD-12: the first Sell screen says who it is for, and with the switch on, that the rest of the US can ship", () => {
    wrap(<SellForLouisianaLine />);
    expect(screen.getByText("For sellers in Louisiana.")).toBeTruthy();
    cleanup();
    h.features.add("declutter_us_ship_only_sellers");
    wrap(<SellForLouisianaLine />);
    expect(screen.getByText(/Anywhere else in the US, you can list things you mail\./)).toBeTruthy();
    expect(src("src/components/declutter/SellOneScreen.tsx")).toMatch(/data-sell-one-screen="">\s*(\{\s*\}\s*)?<SellForLouisianaLine \/>/);
  });

  it("FTUD-12: a TYPED address in another state is said at once, not only a pick from the list", async () => {
    // The address's own words say Texas: said at once, even before (or without) a point from the lookup.
    const place = { locate: vi.fn(() => new Promise<never>(() => {})), takePicked: vi.fn() };
    const field = (v: string) => <QueryClientProvider client={new QueryClient()}><SellerAddressField id="a" ariaLabel="address" value={v} onChange={() => {}} place={place} /></QueryClientProvider>;
    const { rerender } = render(field(""));
    rerender(field("9 Elm St, Dallas, TX 75201"));
    act(() => h.addressProps?.onBlurred?.());
    expect(await screen.findByText("Helpr works in Louisiana only. Pick a Louisiana address.")).toBeTruthy();
  });

  it("US ship only: with the switch on, the listing's address box keeps an out-of-state pick and says it ships only", async () => {
    const place = { locate: vi.fn(async () => ({ lat: 32.78, lng: -96.8, address: "x" })), takePicked: vi.fn() };
    const changed: string[] = [];
    wrap(<SellerAddressField id="a" ariaLabel="address" value="" onChange={(a) => changed.push(a)} place={place} outsideOk />);
    h.addressProps?.onPick?.({ street: "9 Elm St", city: "Dallas", state: "TX", zipCode: "75201", point: { lat: 32.78, lng: -96.8 } });
    expect(changed).toEqual(["9 Elm St, Dallas, TX 75201"]);
    expect(await screen.findByText(/outside Louisiana, so buyers can only get it by mail/)).toBeTruthy();
  });

  it("FTUD-4: checkout says Helpr delivery is Louisiana only, and warns on a long trip", () => {
    const co = [src("src/components/declutter/DeclutterTradeViews.tsx"), src("src/components/declutter/DeclutterPayForSeller.tsx")].join("\n");
    expect(co).toMatch(/data-delivery-la-only="">\{t\("dbuy\.co\.laOnly"\)\}/);
    expect(co).toMatch(/liveQuote && liveQuote\.road_miles > LONG_TRIP_MILES && \(/);
  });
});

const DEFAULTS = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, acceptsOffers: true, handovers: ["porch"] };
const tile = () => screen.getByRole("checkbox", { name: /I'll deliver/ });

describe("FTUD-27: ticking I'll deliver and the one Save turns delivery on", () => {
  it("one Save saves the price and times, then the tick; there is no second Save", async () => {
    h.features.add("declutter_seller_delivery");
    h.defaults = DEFAULTS;
    wrap(<ListingDefaultsCard userId="u1" />);
    await waitFor(() => expect(tile()).not.toBeChecked());
    fireEvent.click(tile());
    // No price yet: Save waits and says what is missing.
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeDisabled());
    const free = await screen.findByRole("radio", { name: /^Free/ });
    // The delivery form is up, with no Save of its own.
    expect(screen.queryByRole("button", { name: "Save delivery" })).toBeNull();
    fireEvent.click(free);
    await waitFor(() => expect(save).not.toBeDisabled());
    fireEvent.click(save);
    await waitFor(() => expect(h.saved).not.toBeNull());
    expect(h.deliverySaves).toEqual([{ enabled: true, rate: 0, radius: 10, freeOver: null }]);
    expect(h.schedule).toBe(1);
    expect((h.saved as { handovers: string[] }).handovers).toContain("seller_delivery");
  });
});

describe("FTUD-28: turning I'll deliver off names the delivery-only listings and asks", () => {
  it("the listings are named, Save waits for a pick, and the pick is what the stop is given", async () => {
    h.features.add("declutter_seller_delivery");
    h.defaults = { ...DEFAULTS, handovers: ["porch", "seller_delivery"] };
    h.delivery = { ...(h.delivery as object), enabled: true, rate_cents: 0 };
    h.affected = [{ id: "i1", title: "Blue couch" }];
    wrap(<ListingDefaultsCard userId="u1" />);
    await waitFor(() => expect(tile()).toBeChecked());
    fireEvent.click(tile());
    expect(await screen.findByText("Blue couch")).toBeTruthy();
    expect(screen.getByText("This listing is delivery only. How should buyers get it now?")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Safe meeting spot" }));
    await waitFor(() => expect(save).not.toBeDisabled());
    fireEvent.click(save);
    await waitFor(() => expect(h.stopAs).toEqual([{ choice: "meetup", n: 1 }]));
    await waitFor(() => expect(h.toasts).toEqual(["Saved. Your delivery is off. Buyers of your delivery-only listings now meet you at a safe spot."]));
  });

  it("delivery-only is the server's rule: nothing left once I'll deliver is removed", () => {
    expect(onlyDelivers(["seller_delivery"])).toBe(true);
    expect(onlyDelivers(["seller_delivery", "porch"])).toBe(false);
    expect(onlyDelivers(["seller_delivery", "delivery"])).toBe(false);
    expect(onlyDelivers(null)).toBe(false);
  });
});

describe("FTUD-3: shipping is visible (behind declutter_shipping)", () => {
  const row = (id: string, cents = 1500) => ({ item: { id, title: "Lamp", status: "live", category: "home", condition_stars: 4, current_price_cents: cents, porch_ok: true, live_at: null, created_at: "2026-12-01" }, miles: 1 });

  it("the Ships filter keeps listings with a box; it is in the URL and counted", () => {
    const f = { ...NO_FILTERS, shipsOnly: true };
    const kept = applyBrowseFilters([row("a"), row("b"), row("c", 0)], f, "", undefined, new Date(), undefined, new Set(["a", "c"]));
    expect(kept.map((r) => r.item.id)).toEqual(["a"]);
    expect(applyBrowseFilters([row("a")], f, "", undefined, new Date(), undefined, undefined)).toEqual([]);
    expect(activeFilterCount(f, null)).toBe(1);
    const p = browseStateInParams(new URLSearchParams(), { query: "", filters: f, maxMiles: null });
    expect(p.get("ships")).toBe("1");
    expect(browseStateFromParams(p).filters.shipsOnly).toBe(true);
  });

  it("the Ships chip is in Filters only while shipping is on", () => {
    const ask = { origin: { status: "none" }, asking: false, asked: false, deviceNote: null, askDevice: () => {} } as unknown as Parameters<typeof declutterFilterSections>[0]["ask"];
    const words = (shipping: boolean) => {
      const s = declutterFilterSections({ filters: NO_FILTERS, onChange: () => {}, maxMiles: null, onMaxMiles: () => {}, ask, showDrops: false, shipping });
      const ways = s.find((x) => x.key === "handover")!;
      const { container } = render(<>{ways.content}</>);
      const out = container.textContent ?? "";
      cleanup();
      return out;
    };
    expect(words(true)).toContain("Ships");
    expect(words(false)).not.toContain("Ships");
  });

  it("listing a small priced item asks once: Can you mail it? A box shows the restricted-items tick", () => {
    h.features.add("declutter_shipping");
    let box: string | null = null;
    const s = { form: { free: false, deliverySize: "small", category: "home" }, isGuest: false, newListing: true, shipBox: null, setShipBox: (b: string | null) => { box = b; }, shipTicked: false, setShipTicked: () => {} } as unknown as Parameters<typeof SellShipAsk>[0]["s"];
    wrap(<SellShipAsk s={s} />);
    expect(screen.getByText("Can you mail it?")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Small box/ }));
    expect(box).toBe("small_box");
    cleanup();
    wrap(<SellShipAsk s={{ ...s, shipBox: "small_box" } as typeof s} />);
    expect(screen.getByText(/USPS restricted list/)).toBeTruthy();
    cleanup();
    wrap(<SellShipAsk s={{ ...s, form: { ...s.form, deliverySize: "large" } } as typeof s} />);
    expect(screen.queryByText("Can you mail it?")).toBeNull();
    cleanup();
    h.features.delete("declutter_shipping");
    wrap(<SellShipAsk s={s} />);
    expect(screen.queryByText("Can you mail it?")).toBeNull();
  });

  it("the box goes on the draft at Post; the card and the item page say Can ship", () => {
    expect(src("src/components/declutter/useSellFlowState.ts")).toMatch(/!urlItemId && shipChosen && shipBox \? notBlocking\(\(\) => setShipOptions\(id, shipBox, true\), "ship"\)/);
    expect(src("src/components/declutter/SellOneScreen.tsx")).toMatch(/<SellShipAsk s=\{s\} \/>/);
    expect(src("src/components/declutter/DeclutterItemCard.tsx")).toMatch(/\{ships && item\.current_price_cents > 0 && <span data-card-ships=""/);
    expect([src("src/components/declutter/DeclutterBrowseView.tsx"), src("src/components/declutter/declutterBrowseParts.ts")].join("\n")).toMatch(/ships=\{itemShips\.data\?\.has\(item\.id\) \?\? false\}/);
    expect(src("src/components/declutter/ItemPickupBlock.tsx")).toMatch(/if \(ships\) rows\.push\(\{ way: "ship", title: t\("pb\.canShip"\)/);
  });
});

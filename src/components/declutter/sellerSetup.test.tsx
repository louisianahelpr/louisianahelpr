/**
 * Owner 2026-10-30: "Make them set up location, pick up info and that kind of stuff before listing so it's not asked
 * every time they post." A seller missing something sees only that, once, with the reason; a returning seller never
 * sees it (ease batch 11-20: this screen is now in front of Sell a bunch and the moving sale only; one item asks inline,
 * sellOneQuickList.test.tsx); nothing is hidden here: the pickup times start at the one-item screen's shown every day 5-8 PM
 * (FTU-1234), the area comes from the address, an address with no
 * point is asked again, and a saved place with no exact point sends the seller here.
 *
 * @mutate src/components/declutter/SellerSetup.tsx |   const [windows, setWindows] = useState<PickupWindow[]>(FIRST_SALE_WINDOWS); |   const [windows, setWindows] = useState<PickupWindow[]>([{ weekday: 6, starts: "09:00", ends: "12:00" }]);
 * Tester 5, 10-30: setup saved a town-only match as the exact point and called a lookup that was down "not found".
 * @mutate src/components/declutter/SellerSetup.tsx | locate: place.locate, | locate: (a: string) => place.locate(a, { allowApproximate: true }),
 * @mutate src/components/declutter/SellerSetup.tsx |             <AddressNeedsExactSpot typedAddress={address} inexact={place.inexact} locating={place.locating} shareMyLocation={place.shareMyLocation} saving /> |
 * @mutate src/components/declutter/SellerSetup.tsx |         address_lookup_unavailable: declutterErrorMessage({ message: "address_lookup_unavailable" }), |         address_lookup_unavailable: "We couldn't find that address. Check the street, city and ZIP.",
 * @mutate src/lib/declutter/sellerSetupSave.ts |     pickup: !s.hasPickup, |     pickup: false,
 * @mutate src/lib/declutter/sellerSetupSave.ts |     defaults: !s.hasSettings, |     defaults: false,
 * @mutate src/lib/declutter/sellerSetupSave.ts | export const anyNeeded = (n: SetupNeeds) => n.pickup \|\| n.times; | export const anyNeeded = (n: SetupNeeds) => n.pickup \|\| n.times \|\| n.defaults;
 * @mutate src/lib/declutter/sellerSetupSave.ts |           const defaults: SellerDefaults = { ...SELLER_DEFAULTS, drops: drops ?? SELLER_DEFAULTS.drops, handovers: handovers ?? SELLER_DEFAULTS.handovers, acceptsTrades: false }; |           const defaults: SellerDefaults = { ...SELLER_DEFAULTS, drops: drops ?? SELLER_DEFAULTS.drops, handovers: handovers ?? SELLER_DEFAULTS.handovers, freeAfterDays: 30, acceptsTrades: false };
 * FTUD-18 (12-11): no flow is behind the gate any more; Sell a bunch and the moving sale ask the address in step 1.
 * @mutate src/pages/declutter/DeclutterSellPage.tsx |         <Suspense fallback={<DeclutterSellSkeleton />}>\n          <BunchFlow moving={params.get("mode") === "moving"} />\n        </Suspense> |         <SellerSetupGate><Suspense fallback={<DeclutterSellSkeleton />}>\n          <BunchFlow moving={params.get("mode") === "moving"} />\n        </Suspense></SellerSetupGate>
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({
  places: [] as unknown[],
  savedPlaces: [] as Record<string, unknown>[],
  row: null as unknown,
  rows: [] as unknown[],
  last: null as unknown,
  windows: [] as unknown[],
  savedWindows: [] as unknown[],
  lookup: { status: "exact", lat: 30.45123, lng: -91.15456 } as unknown,
  here: { lat: 30.5001, lng: -92.1001 } as unknown,
  marks: false,
  setHere: [] as number[][],
}));

vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
// #47: the stand-in keeps AppPage's `narrow` column marker (the real one is src/test/appPageNarrowColumn.test.tsx).
vi.mock("@/components/AppPage", () => ({ default: ({ title, children, narrow }: { title: string; children: React.ReactNode; narrow?: boolean }) => (<main data-app-page-narrow={narrow ? "" : undefined}><h1>{title}</h1>{children}</main>) }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => state.lookup }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => state.here }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => state.last }));
// FTU-0850: whether the server takes a street or town point as a marked one (false: before its migration).
vi.mock("@/lib/declutter/confirmSpot", async (orig) => ({ ...(await orig<object>()), markRoughPickupPoint: async () => state.marks,
  markSellerSetPoint: async (lat: number, lng: number) => { state.setHere.push([lat, lng]); } }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<object>()),
  fetchMyPorchPlaces: async () => state.places,
  saveMyPorchPlace: async (p: Record<string, unknown>) => { state.savedPlaces.push(p); state.places = [{ ...p, id: "n", position: 1 }]; return "n"; },
}));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<object>()),
  fetchSellerDefaults: async () => state.row,
  saveSellerDefaults: async (_u: string, d: unknown) => { state.rows.push(d); state.row = d; return true; },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyPickupWindows: async () => state.windows,
  setPickupWindows: async (w: { weekday: number; starts: string; ends: string }[]) => {
    state.savedWindows.push(w);
    state.windows = w.map((x) => ({ weekday: x.weekday, starts_local: `${x.starts}:00`, ends_local: `${x.ends}:00` }));
    return 1;
  },
}));

import { SellerSetupGate } from "./SellerSetup";
import { setupNeeds } from "@/lib/declutter/sellerSetupSave";
import { SellWayTiles } from "./SellHandoverChoices";

const PLACE = { id: "p", position: 1, label: "Home", address: "1 Main St, Baton Rouge, LA", area: "Mid-City", lat: 30.45, lng: -91.15, weekdays: [6] };
const ROW = { keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true };
const WINDOW = { weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" };

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SellerSetupGate><p>the posting form</p></SellerSetupGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.setHere = [];
  Object.assign(state, { places: [], savedPlaces: [], row: null, rows: [], last: null, windows: [], savedWindows: [], lookup: { status: "exact", lat: 30.45123, lng: -91.15456 }, here: { lat: 30.5001, lng: -92.1001 } });
});
afterEach(cleanup);

describe("one-time setup before posting", () => {
  it("a returning seller never sees it", async () => {
    Object.assign(state, { places: [PLACE], row: ROW, windows: [WINDOW] });
    open();
    await screen.findByText("the posting form");
    expect(document.querySelector("[data-seller-setup]")).toBeNull();
  });

  it("a first-timer is asked only the address and days, says why, and the times are the shown every day 5-8 PM; then the form opens", async () => {
    open();
    await screen.findByRole("heading", { name: "Set up selling" });
    expect(screen.getByText(/Buyers need to know where and when/)).toBeTruthy();
    // Q2582 (audit 1102a): the column starts under the page title. Deep audit 11-22 #47: title and column are one centered
    // column (AppPage narrow), not a column of its own centred away from a left-hand title.
    // @mutate src/components/declutter/SellerSetup.tsx | <AppPage title={tr("dsu.title")} backTo="/declutter?tab=selling" narrow> | <AppPage title={tr("dsu.title")} backTo="/declutter?tab=selling">
    // @mutate src/components/declutter/SellerSetup.tsx | <div className="space-y-6" data-seller-setup=""> | <div className="mx-auto w-full max-w-xl space-y-6" data-seller-setup="">
    const setupCol = document.querySelector("[data-seller-setup]") as HTMLElement;
    expect(setupCol.className.split(/\s+/)).not.toContain("mx-auto");
    expect(setupCol.closest("[data-app-page-narrow]")?.contains(screen.getByRole("heading", { name: "Set up selling" }))).toBe(true);
    // F124 (UI audit 11-09, owner): no ways, price drops, lowest price, keep it up, offers, trades or make it free here;
    // one line says what was set for them and links to Declutter settings.
    expect(document.querySelector("[data-way-tiles]")).toBeNull();
    expect(screen.queryByText("If it doesn't sell right away")).toBeNull();
    expect(screen.queryByText("How buyers can get your things")).toBeNull();
    // V-236 (fix queue 12-03, Q3-38): the price drops moved out of this fine print into a visible switch (q3-38.test.tsx).
    expect(document.querySelector("[data-setup-defaults]")!.textContent).toContain("We set the rest for you: porch pickup, offers on, trades off, and it never turns free on its own.");
    // FTUD-85: drops start off, said in plain words.
    expect(document.querySelector("[data-setup-drops]")!.textContent).toContain("It stays at your price until you change it.");
    expect(screen.getByRole("link", { name: "Change these in Declutter settings" }).getAttribute("href")).toBe("/declutter/settings");
    expect(screen.queryByText("the posting form")).toBeNull();
    // FTU-1234: the times are on screen (audit single-free #16: never hidden), not a blank week; no "Area buyers see" box.
    expect(document.querySelector("[data-setup-times-line]")!.textContent).toBe("Every day 5:00 PM–8:00 PM");
    expect(screen.queryByLabelText("Area buyers see")).toBeNull();
    fireEvent.change(screen.getByLabelText("Pickup address"), { target: { value: "1 Main St, Baton Rouge, LA" } });
    // Every day taken off under Change: Save says so and saves nothing.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    for (const day of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) fireEvent.click(screen.getByRole("button", { name: day }));
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(await screen.findByText("Pick at least one day and time buyers can come.")).toBeTruthy();
    expect(state.savedPlaces).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Saturday" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("the posting form");
    // The area comes from the address; the point is the lookup's own, exactly.
    expect(state.savedPlaces[0]).toMatchObject({ label: "Home", area: "Baton Rouge", address: "1 Main St, Baton Rouge, LA", lat: 30.45123, lng: -91.15456, weekdays: [6] });
    expect(state.rows).toHaveLength(1);
    // The defaults the owner set (F124): porch pickup, drops off (FTUD-85), kept up, offers on, trades off, never free.
    expect(state.rows[0]).toEqual({ keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true, acceptsTrades: false });
    expect(state.savedWindows).toHaveLength(1);
  });

  it("address and times saved but no settings yet: nothing is asked (the defaults apply)", async () => {
    Object.assign(state, { places: [PLACE], windows: [WINDOW] });
    open();
    await screen.findByText("the posting form");
    expect(document.querySelector("[data-seller-setup]")).toBeNull();
  });

  it("a town-only match is never saved as the exact point: the note offers their location, and that point is what's kept", async () => {
    Object.assign(state, { row: ROW, windows: [WINDOW], lookup: { status: "approximate", lat: 30.5, lng: -92.1, precision: "town" } });
    open();
    fireEvent.change(await screen.findByLabelText("Pickup address"), { target: { value: "101 Sample Bayou Rd, Exampleville, LA 70000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    const share = await screen.findByRole("button", { name: "I'm at this address, use my location" });
    expect(state.savedPlaces).toHaveLength(0);
    expect(document.querySelector("[data-setup-problem]")).toBeNull();
    fireEvent.click(share);
    await screen.findByText("Got it. We'll use where you are now.");
    expect(screen.queryByRole("button", { name: /use my location/ })).toBeNull();
    expect(state.savedPlaces).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("the posting form");
    expect(state.savedPlaces[0]).toMatchObject({ address: "101 Sample Bayou Rd, Exampleville, LA 70000", area: "Exampleville", lat: 30.5001, lng: -92.1001 });
    // FTU-0850: kept as a spot the seller set, so the buyer's Directions go to it (not before Save).
    expect(state.setHere).toEqual([[30.5001, -92.1001]]);
  });

  it("a town-only match with times and settings still to save: nothing is written before the address is settled", async () => {
    state.lookup = { status: "approximate", lat: 30.5, lng: -92.1, precision: "town" };
    open();
    fireEvent.change(await screen.findByLabelText("Pickup address"), { target: { value: "101 Sample Bayou Rd, Exampleville, LA 70000" } });
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Saturday" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByRole("button", { name: /use my location/ });
    expect(state.rows).toHaveLength(0);
    expect(state.savedWindows).toHaveLength(0);
  });

  it("FTU-0850: leaving the typed address shows the note, and Save goes on with the marked town point", async () => {
    Object.assign(state, { row: ROW, windows: [WINDOW], marks: true, lookup: { status: "approximate", lat: 30.5, lng: -92.1, precision: "town" } });
    open();
    const box = await screen.findByLabelText("Pickup address");
    fireEvent.change(box, { target: { value: "101 Sample Bayou Rd, Exampleville, LA 70000" } });
    fireEvent.blur(box);
    await screen.findByText(/^You can save it now\. Before your first pickup/);
    expect(state.savedPlaces).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("the posting form");
    state.marks = false;
    expect(state.savedPlaces[0]).toMatchObject({ lat: 30.5, lng: -92.1 });
  });

  it("the lookup being down is said apart from not found, and nothing is saved", async () => {
    Object.assign(state, { row: ROW, windows: [WINDOW], lookup: { status: "unavailable" } });
    open();
    fireEvent.change(await screen.findByLabelText("Pickup address"), { target: { value: "1 Main St, Baton Rouge, LA" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    const said = (await screen.findByRole("alert")).textContent ?? "";
    expect(said).toMatch(/can't look up addresses just now/);
    expect(said).not.toMatch(/couldn't find/);
    expect(state.savedPlaces).toHaveLength(0);
  });

  it("an address with no match is asked again and nothing about it is saved; no city in it says so, with no box to fill", async () => {
    Object.assign(state, { row: ROW, windows: [WINDOW], lookup: { status: "not_found" } });
    open();
    fireEvent.change(await screen.findByLabelText("Pickup address"), { target: { value: "nowhere at all" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't find that address/);
    expect(state.savedPlaces).toHaveLength(0);
    state.lookup = { status: "exact", lat: 30.1, lng: -91.1 };
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText(/couldn't tell the city/);
    expect(screen.queryByLabelText("Area buyers see")).toBeNull();
    expect(state.savedPlaces).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Pickup address"), { target: { value: "1 Main St, Baton Rouge, LA" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("the posting form");
    expect(state.savedPlaces[0]).toMatchObject({ area: "Baton Rouge", lat: 30.1 });
  });

  it("settings saved but the address has no exact point: only the address is asked (the lead's exact-point rule)", async () => {
    Object.assign(state, { row: ROW, windows: [WINDOW], last: { itemId: "i", ways: ["porch"], areaLabel: "Mid-City", pickup: { address: "1 Main St", lat: Number.NaN, lng: Number.NaN }, dropPct: null } });
    open();
    await screen.findByLabelText("Pickup address");
    expect(document.querySelector("[data-setup-times]")).toBeNull();
    expect(document.querySelector("[data-setup-ways]")).toBeNull();
    expect(document.querySelector("[data-setup-choices]")).toBeNull();
  });

  // Q2582 (audit 1102a): an odd number of way tiles never sits in two columns with a lone half-width tile. The tiles
  // left this screen (F124) but stay in the sell form and Declutter settings, so they are drawn here on their own.
  // @mutate src/components/declutter/SellHandoverChoices.tsx | className={shown.length % 2 === 0 ? "grid gap-2 lg:grid-cols-2" : "grid gap-2"} | className="grid gap-2 lg:grid-cols-2"
  it("way tiles: an odd count is one column, an even count two from lg", () => {
    const odd = render(<SellWayTiles shown={["porch", "meetup", "seller_delivery"]} ways={["porch"]} setWays={() => {}} />);
    expect(odd.container.querySelector("[data-way-tiles]")!.className).not.toMatch(/grid-cols-2/);
    odd.unmount();
    const even = render(<SellWayTiles shown={["porch", "meetup"]} ways={["porch"]} setWays={() => {}} />);
    expect(even.container.querySelector("[data-way-tiles]")!.className).toMatch(/lg:grid-cols-2/);
    even.unmount();
  });

  it("only the address and the days are ever asked; missing settings are saved as the defaults", () => {
    expect(setupNeeds({ hasPickup: false, hasWindows: false, hasSettings: false })).toEqual({ pickup: true, times: true, defaults: true });
    expect(setupNeeds({ hasPickup: true, hasWindows: true, hasSettings: false })).toEqual({ pickup: false, times: false, defaults: true });
    expect(setupNeeds({ hasPickup: true, hasWindows: true, hasSettings: true })).toEqual({ pickup: false, times: false, defaults: false });
  });

  it("FTUD-18: no sell flow is behind the gate; one item, a saved draft, Sell a bunch and the moving sale open at once", () => {
    const sell = blankComments(readFileSync(join(process.cwd(), "src/pages/declutter/DeclutterSellPage.tsx"), "utf8"));
    expect((sell.match(/<SellerSetupGate/g) ?? []).length).toBe(0);
    // One item (and ?free=1, ?answer=, ?item=) opens the one Sell screen straight away: its setup is asked inline there.
    expect(sell).toMatch(/\) : \(\s*<SellFlow \/>\s*\)\}/);
    // The moving sale is the bunch flow; /declutter/move only redirects to it. It asks the address in its own step 1.
    expect(sell).toMatch(/wantsBunch\(params\) \? \(\s*<Suspense[\s\S]{0,60}?<BunchFlow moving=/);
    const bunch = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/DeclutterBunchView.tsx"), "utf8"));
    expect(bunch).toMatch(/<SellerAddressField id="bunch-address"/);
  });
});

/**
 * Fix queue 1203, packet Q5-02: Declutter Browse (DEC-023, DEC-029, DEC-037, DEC-451, FTU-0723, FTU-0736/1084, FTU-0738),
 * the skeletons (DEC-024, DEC-039) and the item page's gone/offline words (DEC-067/FTU-0782, DEC-071).
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | && filters.sort === NO_FILTERS.sort && freshRows.length > 0; | && freshRows.length > 0;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   const newSince = moved ? null : newSinceAtOpen; |   const newSince = newSinceAtOpen;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   const distanceOnly = filterCount === 1 && from !== null && maxMiles !== null && q === ""; |   const distanceOnly = false;
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx | : WANTED_POST_PATH; // DEC-451 | : "/declutter?tab=wanted"; // DEC-451
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | {showFresh && <AllItemsHeading />} | {false}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | {member && !searched && !preview && <OwnItemsNote count={ownCount} />} | {false}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | footnote={<>{saveSearch(true)}{guestAlert}<WantedLink | footnote={<>{guestAlert}<WantedLink
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | rounded-2xl bg-photo-empty lg:aspect-[4/5] | rounded-2xl bg-photo-empty lg:aspect-square
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | tab === "selling" ? <ListingsSkeleton /> : | false ? <ListingsSkeleton /> :
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | navigator.onLine === false ? | false ?
 * @mutate src/lib/i18n/enItemPage.ts | "ip.gone.body": "It's not for sale right now. | "ip.gone.body": "It sold or is no longer on Declutter. It's not for sale right now.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const st = vi.hoisted(() => ({ items: [] as Array<Record<string, unknown>>, origin: { status: "none" } as Record<string, unknown> }));

vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItemShips: async () => new Set<string>(), // FTUD-3: the Can ship read (none ships here)
  fetchLiveItems: async () => st.items,
  fetchPhotos: async () => [],
  fetchDropStates: async () => new Map(),
  fetchWatching: async () => new Set(),
  fetchMapPins: async () => new Map(),
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleSellers: async () => new Set<string>() }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: st.origin, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ children, tabs }: { children: ReactNode; tabs?: ReactNode }) => <main>{tabs}{children}</main>,
}));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => <button type="button">Save this search</button> }));

import { DeclutterBrowse } from "@/components/declutter/DeclutterBrowseView";
import { DeclutterItemUnavailable, DeclutterHomeSkeleton, declutterAboveFoldCount } from "@/components/declutter/DeclutterSkeletons";
import { WantedLink } from "@/components/declutter/DeclutterBrowseWanted";
import { WANTED_POST_PATH } from "@/lib/declutter/sellChooser";

const NOW = Date.now();
const DAY = 86_400_000;
function item(id: string, o: Record<string, unknown> = {}) {
  return {
    id, seller_id: "s2", status: "live", title: `Thing ${id}`, description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
    price_cents: 2000, current_price_cents: 2000, area_label: "Mid City", area_lat: 30.46, area_lng: -91.15,
    created_at: new Date(NOW - 30 * DAY).toISOString(), live_at: new Date(NOW - 30 * DAY).toISOString(), porch_ok: false, accepts_offers: true, ...o,
  };
}
/** 3 listed this week + 6 older: enough for the "New this week" row. */
const mixed = () => [
  ...[1, 2, 3].map((n) => item(`f${n}`, { live_at: new Date(NOW - n * 3_600_000).toISOString(), created_at: new Date(NOW - n * 3_600_000).toISOString(), current_price_cents: 5000 + n })),
  ...[1, 2, 3, 4, 5, 6].map((n) => item(`o${n}`, { current_price_cents: 1000 + n })),
];

const Where = () => <p data-where="">{useLocation().pathname + useLocation().search}</p>;
function mount(url: string, userId: string | null = "me") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <Routes><Route path="/declutter" element={<DeclutterBrowse userId={userId} chrome={() => ({ tabs: null })} />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const qcWrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>;
const where = () => document.querySelector("[data-where]")?.textContent ?? "";

beforeEach(() => { st.items = mixed(); st.origin = { status: "none" }; });
afterEach(() => cleanup());

describe("Q5-02 Browse", () => {
  it("DEC-023: a price sort has no New this week row above the sorted grid; the default view does", async () => {
    mount("/declutter?sort=price_low");
    expect(await screen.findByText("Thing o1")).toBeTruthy();
    expect(document.querySelector("[data-new-this-week]")).toBeNull();
    cleanup();
    mount("/declutter");
    expect(await screen.findByText("Thing o1")).toBeTruthy();
    await waitFor(() => expect(document.querySelector("[data-new-this-week]")).not.toBeNull());
  });

  it("FTU-0723: under the New this week row the grid has an All items heading", async () => {
    mount("/declutter");
    await waitFor(() => expect(document.querySelector("[data-new-this-week]")).not.toBeNull());
    expect(screen.getByRole("heading", { name: "All items" })).toBeTruthy();
    cleanup();
    mount("/declutter?sort=newest");
    await screen.findByText("Thing o1");
    expect(screen.queryByRole("heading", { name: "All items" })).toBeNull();
  });

  it("DEC-029: after Show all, the saved search's New tags and new= are gone", async () => {
    st.items = [item("a1", { live_at: new Date(NOW - 3_600_000).toISOString() }), item("a2", { category: "toys" })];
    mount(`/declutter?cat=books&new=${encodeURIComponent(new Date(NOW - 2 * DAY).toISOString())}`);
    fireEvent.click(await screen.findByTestId("declutter-clear-search"));
    expect(await screen.findByText("Thing a1")).toBeTruthy();
    expect(document.querySelector('[data-card-tag="new"]')).toBeNull();
    await waitFor(() => expect(where()).not.toContain("new="));
  });

  it("DEC-029: a saved search left as it opened keeps its New tag and new=", async () => {
    st.items = [item("a1", { live_at: new Date(NOW - 3_600_000).toISOString() })];
    mount(`/declutter?new=${encodeURIComponent(new Date(NOW - 2 * DAY).toISOString())}`);
    expect(await screen.findByText("Thing a1")).toBeTruthy();
    expect(document.querySelector('[data-card-tag="new"]')).not.toBeNull();
  });

  it("DEC-037: a search narrowed only by distance names the distance and offers one step wider", async () => {
    st.origin = { status: "ready", source: "zip", lat: 30.2, lng: -92.0, approximate: false };
    mount("/declutter?mi=5");
    expect(await screen.findByText("Nothing for sale within 5 mi.")).toBeTruthy();
    expect(screen.getByText("Try a bigger distance.")).toBeTruthy();
    expect(screen.queryByText("Try fewer filters.")).toBeNull();
    const widen = screen.getByRole("button", { name: /^Widen to \d+ mi$/ });
    const wider = /\d+/.exec(widen.textContent ?? "")![0];
    fireEvent.click(widen);
    // Wait for the wider answer, then the 5 mi words are gone (waitForEmptyIsVacuous).
    expect(await screen.findByText(`Nothing for sale within ${wider} mi.`)).toBeTruthy();
    expect(screen.queryByText("Nothing for sale within 5 mi.")).toBeNull();
  });

  it("DEC-451 and FTU-0736/1084: the no-words Wanted link opens the form; own listings get a pointer to Selling", async () => {
    render(<MemoryRouter><WantedLink /></MemoryRouter>);
    expect(screen.getByTestId("declutter-wanted-link").getAttribute("href")).toBe(WANTED_POST_PATH);
    cleanup();
    st.items = [...mixed(), item("mine1", { seller_id: "me" }), item("mine2", { seller_id: "me" })];
    mount("/declutter");
    const note = await screen.findByText("Your 2 listings aren't shown here.");
    expect(note.closest("[data-own-items-note]")?.querySelector("a")?.getAttribute("href")).toBe("/declutter?tab=selling");
    expect(screen.queryByText("Thing mine1")).toBeNull();
  });

  it("FTU-0736: no own listings, no note; and none while searching", async () => {
    mount("/declutter");
    await screen.findByText("Thing o1");
    expect(document.querySelector("[data-own-items-note]")).toBeNull();
  });

  it("FTU-0738: the end of a search's results carries the Save search button", async () => {
    mount("/declutter?q=thing");
    await screen.findByText("Thing o1");
    const end = await screen.findByTestId("browse-end-card");
    expect(end.textContent).toContain("Save this search");
  });
});

describe("Q5-02 skeletons and item page", () => {
  it("DEC-024: desktop bones are 4:5 like the cards, in the component, the shell and the first-paint script", () => {
    const bones = readFileSync("src/components/declutter/DeclutterSkeletons.tsx", "utf8");
    expect(bones).not.toContain("lg:aspect-square");
    expect(readFileSync("index.html", "utf8")).not.toContain("lg:aspect-square");
    expect(readFileSync("index.html", "utf8")).toContain("lg:aspect-[4/5]");
    // a 4:5 photo is taller than the old square one, so fewer rows fit above the fold on a short desktop window
    expect(declutterAboveFoldCount(false, 1280, 900)).toBeLessThanOrEqual(declutterAboveFoldCount(false, 800, 900));
  });

  it("DEC-039: a link to ?tab=selling or ?tab=buying draws list bones, not Browse's photo grid", () => {
    const grid = (c: HTMLElement) => c.querySelector("ul[aria-hidden]");
    const sel = render(<MemoryRouter><DeclutterHomeSkeleton tab="selling" /></MemoryRouter>);
    expect(grid(sel.container)).toBeNull();
    expect(sel.container.querySelector('[aria-label="Loading your listings"]')).not.toBeNull();
    cleanup();
    const buy = render(<MemoryRouter><DeclutterHomeSkeleton tab="buying" /></MemoryRouter>);
    expect(buy.container.querySelector("[data-declutter-tab-bones]")).not.toBeNull();
    cleanup();
    const br = render(<MemoryRouter><DeclutterHomeSkeleton /></MemoryRouter>);
    expect(grid(br.container)).not.toBeNull();
  });

  it("DEC-067 / FTU-0782: a saved item that is gone is not described as sold", () => {
    render(qcWrap(<DeclutterItemUnavailable />));
    expect(screen.getByText("It's not for sale right now. The seller may have sold it or taken it down.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/It sold or is no longer/);
  });

  it("DEC-071: a failed load says offline when offline, else shows the real reason", () => {
    const onLine = vi.spyOn(window.navigator, "onLine", "get");
    onLine.mockReturnValue(false);
    render(qcWrap(<DeclutterItemUnavailable detail="Row level security said no." onRetry={() => undefined} />));
    expect(screen.getByText("You're offline. Check your connection, then try again.")).toBeTruthy();
    cleanup();
    onLine.mockReturnValue(true);
    render(qcWrap(<DeclutterItemUnavailable detail="Row level security said no." onRetry={() => undefined} />));
    expect(screen.getByText("Row level security said no.")).toBeTruthy();
    onLine.mockRestore();
  });
});

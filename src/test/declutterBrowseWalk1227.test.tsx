/**
 * Declutter Browse, audit 12-27, walked as a shopper does:
 *   DBR-01 Back draws the page it left: no new "Because you looked at" row over the cards.
 *   DBR-04 a typed ZIP or town is kept for the visit, on Browse, Free, Wanted and the item page.
 *   DBR-07 Back closes Filters first, and puts back the search it was opened on.
 *   DBR-08 filters that hide every match say so and keep the words.
 *   DBR-09 a running bump leads the page, above "New this week".
 *   DBR-10 a guest's alert goes through sign-up and comes back to the filled-in Save sheet; only a tap saves it.
 *   DBR-16 a failed second read keeps the cards on screen.
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | useState(() => kept?.looked ?? readLookedCategories()) | useState(() => readLookedCategories())
 * @mutate src/lib/typedPlace.ts |     if (place) sessionStorage.setItem(TYPED_PLACE_KEY, JSON.stringify(place)); |     if (place) void 0;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   useFiltersSheetEntry(filtersOpen, JSON.stringify([query, filters, maxMiles]), () => setFiltersOpen(false), search); |
 * @mutate src/components/declutter/useBrowseUrlSync.ts | now.current.show(there); | void there;
 * @mutate src/components/declutter/DeclutterBrowseEmpty.tsx |     if (withoutFilters > 0) { |     if (false) {
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   const lead = rowIds.size > 0 ? inGrid.slice(0, Math.ceil(bumped / cols) * cols) : []; |   const lead = [] as typeof inGrid;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |     if (canAlert && asks) setAlertAsked(true); |     setAlertAsked(true);
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx | t(same.notify_enabled ? "srch.ss.findIt" : "srch.ss.alreadyOff") | t("srch.ss.findIt")
 * @mutate src/hooks/useFiltersSheetEntry.ts |       if (late) go(to, { replace: true, state: at.state }); |
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   if (items.isError && !restFailed) { |   if (items.isError) {
 * @mutate src/hooks/useFiltersSheetEntry.ts | let opened = Date.now(); | let opened = 0;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, waitForElementToBeRemoved } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const NOW = Date.now(), DAY = 864e5;
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, seller_id: "s1", status: "live", title: `Item ${id}`, description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 1000, current_price_cents: 1000, area_label: "New Iberia", area_lat: 30.0, area_lng: -91.97, porch_ok: true, accepts_offers: true, accepts_trades: false,
  created_at: new Date(NOW - 40 * DAY).toISOString(), live_at: new Date(NOW - 40 * DAY).toISOString(), ...over,
});
const s = vi.hoisted(() => ({ items: [] as unknown[], preview: null as unknown, fail: false, bumps: new Map<string, string>(), saved: [] as unknown[], created: vi.fn(), toast: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign((...m: unknown[]) => s.toast(...m), { error: (...m: unknown[]) => s.toast(...m), success: vi.fn() }) }));
vi.mock("@/hooks/useGuestPublicFrame", () => ({ useGuestPublicFrame: () => false }));
vi.mock("@/lib/declutter/saveCounts", async (o) => ({ ...(await o<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (o) => ({
  ...(await o<typeof import("@/lib/declutter/api")>()),
  fetchLiveItems: async () => { if (s.fail) throw new Error("down"); return s.items; },
  fetchPhotos: async () => [], fetchDropStates: async () => new Map(), fetchWatching: async () => new Set(), fetchMapPins: async () => new Map(),
}));
vi.mock("@/lib/declutter/bump", async (o) => ({ ...(await o<typeof import("@/lib/declutter/bump")>()), fetchBumpedUntil: async () => s.bumps }));
vi.mock("@/lib/declutter/bundle", async (o) => ({ ...(await o<typeof import("@/lib/declutter/bundle")>()), fetchBundleSellers: async () => new Set<string>() }));
vi.mock("@/lib/declutter/bootPrefetch", async (o) => ({ ...(await o<typeof import("@/lib/declutter/bootPrefetch")>()), readFirstScreenPreview: async () => s.preview }));
vi.mock("@/lib/declutter/guestBootPrefetch", async (o) => ({ ...(await o<typeof import("@/lib/declutter/guestBootPrefetch")>()), readGuestPreview: async () => null }));
vi.mock("@/lib/savedSearches", async (o) => ({ ...(await o<typeof import("@/lib/savedSearches")>()), fetchSavedSearches: async () => s.saved, createSavedSearch: s.created, fetchPaused: async () => false }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: { status: "none", zipOnFile: false }, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null, fromSavedSearch: false }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
vi.mock("@/components/sections/SectionScreen", () => ({ SectionScreen: ({ children, search }: { children: React.ReactNode; search?: React.ReactNode }) => <main>{search}{children}</main> }));

import { DeclutterBrowse } from "@/components/declutter/DeclutterBrowseView";
import { noteLookedCategory } from "@/lib/declutter/lookedCategories";
import { useShoppingOrigin } from "@/components/declutter/useTypedPlace";
import { signupSubtitle } from "@/lib/jobIntent";
import { setTypedPlace } from "@/lib/typedPlace";
import { readFileSync } from "node:fs";
import "@/lib/i18n/enSignupWhy";

let qc: QueryClient;
function open(at: string, userId: string | null = null) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Item = () => { const { origin } = useShoppingOrigin(); return <p>item page {origin.status}</p>; };
  const router = createMemoryRouter([
    { path: "/before", element: <p>the page before</p> },
    { path: "/declutter", element: <DeclutterBrowse userId={userId} chrome={(h) => ({ tabs: null, search: h.search })} /> },
    { path: "/declutter/item/:id", element: <Item /> },
  ], { initialEntries: ["/before", at], initialIndex: 1 });
  render(<QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const go = (router: ReturnType<typeof open>, to: number | string) => act(async () => { await (typeof to === "number" ? router.navigate(to) : router.navigate(to)); });
const cards = () => [...document.querySelectorAll("[data-item-card]")].map((e) => e.getAttribute("href")!.split("/").pop());
const sheet = () => document.querySelector("[data-filter-sheet-body]");
const where = (r: ReturnType<typeof open>) => r.state.location.pathname + r.state.location.search;

beforeEach(() => {
  Object.assign(s, { items: Array.from({ length: 12 }, (_, n) => item(`i${n}`)), preview: null, fail: false, bumps: new Map(), saved: [] });
  s.created.mockReset().mockResolvedValue("new"); s.toast.mockReset();
  localStorage.clear(); setTypedPlace(null);
});
afterEach(cleanup);

describe("Declutter Browse, the 12-27 walk", () => {
  it("DBR-01: Back shows the same page, with no new row over the cards", async () => {
    const router = open("/declutter");
    await waitFor(() => expect(cards().length).toBe(12));
    await go(router, "/declutter/item/i3");
    noteLookedCategory("furniture"); noteLookedCategory("furniture");
    await go(router, -1);
    await waitFor(() => expect(cards().length).toBe(12));
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    expect(document.querySelector("[data-looked-row]")).toBeNull();
    cleanup();
    open("/declutter"); // a new visit does show it: the row is there to be hidden
    await waitFor(() => expect(document.querySelector("[data-looked-row]")).not.toBeNull());
  });

  it("DBR-04: a typed town is there after an item, a refresh, and on the item page", async () => {
    const router = open("/declutter");
    fireEvent.click(await screen.findByRole("button", { name: "Add your ZIP to see what's close" }));
    fireEvent.change(await screen.findByLabelText("ZIP code or town"), { target: { value: "Houma" } });
    fireEvent.click(screen.getByRole("button", { name: "Show near" }));
    await screen.findByText("Miles from Houma");
    await go(router, "/declutter/item/i3");
    expect(screen.getByText("item page ready")).toBeInTheDocument();
    cleanup(); // a refresh: a new page, the same tab
    open("/declutter");
    expect(await screen.findByText("Miles from Houma")).toBeInTheDocument();
    for (const f of ["DeclutterFreeView", "DeclutterWantedViews", "DeclutterItemView"]) expect(readFileSync(`src/components/declutter/${f}.tsx`, "utf8"), f).toContain("useShoppingOrigin()");
  });

  it("DBR-07: Back closes Filters, undoes that visit to it, and only then leaves; after a refresh too", async () => {
    const router = open("/declutter");
    await waitFor(() => expect(cards().length).toBe(12));
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    await waitFor(() => expect(sheet()).not.toBeNull());
    fireEvent.click(document.querySelector<HTMLElement>('[data-filter-section="category"] [data-filter-row]')!);
    fireEvent.click(await screen.findByRole("button", { name: "Free" }));
    await waitFor(() => expect(where(router)).toBe("/declutter?free=1"));
    expect(sheet()).not.toBeNull(); // picking a filter never closes it
    await go(router, -1);
    await waitFor(() => { expect(where(router)).toBe("/declutter"); expect(cards().length).toBe(12); }); // the search it was opened on
    expect(sheet()).toBeNull();
    await go(router, -1);
    expect(screen.getByText("the page before")).toBeInTheDocument();
    // A refresh keeps the entry's mark (router state) and starts the count again: 3 is what a count from 0 is at here.
    cleanup();
    const again = open("/declutter");
    await act(async () => { await again.navigate("/declutter", { replace: true, state: { jobsFiltersSheet: 3 } }); });
    await waitFor(() => expect(cards().length).toBe(12));
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    await waitFor(() => expect(sheet()).not.toBeNull());
    await go(again, -1);
    await waitForElementToBeRemoved(sheet).catch(() => { /* already gone */ });
    expect(sheet()).toBeNull();
  });

  it("DBR-08: filters that hide every match say how many there are, and clear without losing the words", async () => {
    s.items = [...s.items, item("l1", { title: "Brass lamp" }), item("l2", { title: "Floor lamp" })];
    const router = open("/declutter?q=lamp&cat=kitchen");
    expect(await screen.findByText("Nothing for “lamp” in Kitchen.")).toBeInTheDocument();
    expect(screen.getByText("There are 2 without your filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("declutter-clear-filters"));
    await waitFor(() => expect(cards().sort()).toEqual(["l1", "l2"]));
    await waitFor(() => expect(where(router)).toBe("/declutter?q=lamp"));
  });

  it("DBR-09: an older bumped listing leads the page, above New this week, once", async () => {
    s.items = [...Array.from({ length: 5 }, (_, n) => item(`new${n}`, { live_at: new Date(NOW - (n + 1) * 36e5).toISOString() })), ...s.items];
    s.bumps = new Map([["i11", new Date(NOW + DAY).toISOString()]]);
    open("/declutter");
    await waitFor(() => expect(document.querySelector("[data-new-this-week]")).not.toBeNull());
    await waitFor(() => expect(cards()[0]).toBe("i11"));
    expect(cards().filter((c) => c === "i11")).toHaveLength(1);
    expect(new Set(cards()).size).toBe(17);
    expect(document.querySelector("[data-bumped-lead] li")!.textContent).toContain("Ad");
  });

  it("DBR-10: back from sign-up the Save sheet opens filled in; nothing is saved until it is tapped, on the map too", async () => {
    open("/declutter?q=crib");
    const href = (await screen.findByTestId("guest-search-alert")).getAttribute("href")!;
    const asked = new URL(href, "https://x.invalid").searchParams;
    expect(signupSubtitle(asked.get("reason"), asked.get("redirect"))).toBe("Sign up, confirm your email in this browser, and we'll bring you back to set your alert.");
    cleanup();
    localStorage.setItem("helpr.declutterPhoneView", "map"); // last seen as the map: the sheet still opens
    const router = open(asked.get("redirect")!, "me");
    expect(await screen.findByTestId("save-search-summary")).toHaveTextContent("“crib” in Declutter");
    expect(where(router)).toBe("/declutter?q=crib"); // the marker is gone, so a refresh or Back never opens it again
    expect(s.created).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save search" }));
    await waitFor(() => expect(s.created).toHaveBeenCalledTimes(1));
    expect(s.created.mock.calls[0][1]).toMatchObject({ section: "declutter", query: "crib" });
  });

  it("DBR-10: a bare ?alert=1 opens nothing, and leaving at once is never undone", async () => {
    const router = open("/declutter?alert=1", "me");
    await waitFor(() => expect(where(router)).toBe("/declutter"));
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    expect(screen.queryByTestId("save-search-sheet")).toBeNull();
    cleanup();
    const quick = open("/declutter?q=crib&alert=1", "me");
    await screen.findByTestId("save-search-summary");
    await go(quick, "/declutter/item/i3");
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(where(quick)).toBe("/declutter/item/i3");
    expect(s.created).not.toHaveBeenCalled();
  });

  it("DBR-10: the same search saved with its alerts off is never called set", async () => {
    s.saved = [{ id: "a", section: "declutter", query: "crib", category: null, min_budget: null, max_budget: null, radius_miles: null, name: "x", notify_enabled: false }];
    open("/declutter?q=crib&alert=1", "me");
    fireEvent.click(await screen.findByRole("button", { name: "Save search" }));
    await waitFor(() => expect(s.toast).toHaveBeenCalledWith("You already saved this search", expect.objectContaining({ description: "Its alerts are off. Turn them on in Saved searches." })));
    expect(s.created).not.toHaveBeenCalled();
  });

  it("DBR-07: words typed just before opening Filters are still there after closing it", async () => {
    s.items = [...s.items, item("l1", { title: "Brass lamp" })];
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let at = "";
    const Spy = () => { const l = useLocation(); at = l.pathname + l.search; return null; };
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/declutter"]}><Spy /><DeclutterBrowse userId={null} chrome={(h) => ({ tabs: null, search: h.search })} /></MemoryRouter></QueryClientProvider>);
    await waitFor(() => expect(cards().length).toBe(13));
    fireEvent.click(screen.getByRole("button", { name: /^Search/ }));
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "lamp" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Filter/ })[0]);
    await waitFor(() => expect(sheet()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitForElementToBeRemoved(sheet).catch(() => { /* already gone */ });
    expect(sheet()).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(at).toBe("/declutter?q=lamp");
    expect(cards()).toEqual(["l1"]);
  });

  it("DBR-16: when the full list fails, the first items stay, with a way to try again", async () => {
    s.preview = { items: s.items.slice(0, 6), near: null };
    s.fail = true;
    open("/declutter", "me");
    expect(await screen.findByText("We couldn't load the rest of the items.")).toBeInTheDocument();
    expect(cards().length).toBe(6);
    s.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(cards().length).toBe(12));
  });
});

/**
 * BUY-16 (audit 10-30, High). Owner 10-30: "Guests see Declutter Browse and item pages; sign up to buy or offer."
 * /declutter sent every signed-out visitor to the login wall. A guest now gets Browse alone: the listings with their
 * photos, a sign-up line on top, and none of the reads a guest is refused (watchlist hearts, saved searches, bundle
 * chips, the map's pins), nor Buying / Selling / Deliver / Wanted / Free or the settings gear.
 *
 * @mutate src/App.tsx | routeEl(<DeclutterGuestOrMember fallback={<DeclutterRouteSkeleton />}><DeclutterPage /></DeclutterGuestOrMember>, | routeEl(<ProtectedRoute fallback={<DeclutterRouteSkeleton />}><DeclutterPage /></ProtectedRoute>,
 * @mutate src/components/declutter/DeclutterHomeEntry.tsx |   if (isLoading) return <DeclutterHomeSkeleton />;\n  return <DeclutterGuestHome />; |   return null;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | queryFn: () => fetchWatching(userId ?? ""), enabled: member }); | queryFn: () => fetchWatching(userId ?? "") });
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |                   save={member ? { |                   save={true ? {
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   const mapVisible = member && mapChoice; |   const mapVisible = mapChoice;
 * @mutate src/components/declutter/DeclutterGuest.tsx |       {!barShown && <GuestBrand />}\n      <p className="min-w-0 flex-1 basis-48 text-ds-13"> |       <p className="min-w-0 flex-1 basis-48 text-ds-13">
 * Lead 10-31 (AUD31-67 follow-up): at desktop width the guest top bar carries the logo, Log in and Sign up, so the
 * Browse join line keeps only its message there. Deep audit 11-22 #11: a guest's Declutter offers "+ Sell something" (the
 * sell form, which a guest fills in first and signs up at the end), in the empty state and on the screen itself.
 * @mutate src/components/declutter/DeclutterGuest.tsx |   // AUD31-67 follow-up (lead 10-31): the desktop guest top bar has the logo; the H stays on the phone only.\n  const barShown = useIsWebDesktop(); |   const barShown = false;
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx |         primary={{ label: t("decl.sellSomething"), to: SELL_START_PATH }} |         primary={guest ? { label: t("decl.sellSomething"), to: "/signup" } : { label: t("decl.sellSomething"), to: SELL_START_PATH }}
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx |         secondary={guest ? { label | secondary={false ? { label
 * @mutate src/components/declutter/DeclutterGuestHome.tsx |   return <SectionAddLink to={SELL_START_PATH} label= |   return <SectionAddLink to="/signup" label=
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | foot={<GuestFootRow at="declutter" to={SELL_START_PATH} | foot={<GuestFootRow at="declutter" to="/signup"
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | <GuestSell />\n        {browse.end} | {browse.end}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | queryFn: () => fetchBundleSellers(sellerIds), enabled: member && sellerIds.length > 0, | queryFn: () => fetchBundleSellers(sellerIds), enabled: sellerIds.length > 0,
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";

const item = (n: number) => ({
  id: `i${n}`, seller_id: "s1", status: "live", title: `Thing ${n}`, description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 1000, current_price_cents: 1000, area_label: "Mid City", area_lat: 30.45 + n / 100, area_lng: -91.15, created_at: "2026-10-30", live_at: "2026-10-30",
  porch_ok: true, accepts_offers: true,
});
const reads: string[] = [];
const NO_PLACE: Record<string, unknown> = { status: "none", zipOnFile: false };
const state = { desktop: true, siteBar: false, items: [item(1), item(2)], origin: NO_PLACE };

// Q2784: this file covers a guest page inside AppShell (what the native app draws). On the web a guest now gets the public frame
// instead (useGuestPublicFrame), covered by src/test/guestPagesWearPublicFrame.test.tsx.
// state.siteBar: phone web (the site bar, no tab row), for the round "+" case only (owner 12-12).
vi.mock("@/hooks/useGuestPublicFrame", () => ({ useGuestPublicFrame: () => state.siteBar }));
vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchLiveItems: async () => state.items,
  fetchPhotos: async () => [],
  fetchDropStates: async () => new Map(),
  fetchWatching: async () => { reads.push("watching"); return new Set(); },
  fetchMapPins: async () => { reads.push("pins"); return new Map(); },
  setWatch: async () => "watching",
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundle")>()),
  fetchBundleSellers: async () => { reads.push("bundles"); return new Set<string>(); },
}));
vi.mock("@/lib/declutter/bootPrefetch", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bootPrefetch")>()),
  readFirstScreenPreview: async () => null,
}));
vi.mock("./useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: state.origin, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => state.desktop }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ children, tabs, fab, foot, search }: { children: React.ReactNode; tabs?: React.ReactNode; fab?: React.ReactNode; foot?: React.ReactNode; search?: React.ReactNode }) => <main>{search}{tabs}{children}{fab}{foot}</main>,
}));
vi.mock("@/components/sections/BrowseEndCard", () => ({ BrowseEndCard: () => <p>end of the list</p> }));
vi.mock("./DeclutterMap", () => ({ default: () => <p>THE MAP</p> }));

import DeclutterHome from "./DeclutterHomeEntry";
import { DeclutterBrowse } from "./DeclutterBrowseView";
import { DeclutterGuestBrowseJoin } from "./DeclutterGuest";

function show(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/declutter"]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  reads.length = 0;
  state.desktop = true;
  state.items = [item(1), item(2)];
  state.origin = NO_PLACE;
});

/**
 * GRO-17 (audit 2026-12-27): a shopper in Shreveport typed their ZIP and got 269 items about 200 miles away with no word that none are near.
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx |   if (filtered \|\| closest === null \|\| closest === undefined \|\| closest <= NEAR_MILES) return null; |   return null;
 */
describe("GRO-17: with nothing near, Browse says so before the list", () => {
  const at = (lat: number, lng: number) => { state.origin = { status: "ready", lat, lng, source: "zip", approximate: true }; };
  const line = () => document.querySelector("[data-none-near]");

  it("from Shreveport: the line, how far the closest is, and a way to ask for what they want; the list still shows", async () => {
    at(32.5776, -93.8773);
    show(<DeclutterHome />);
    expect(await screen.findByText("Thing 1")).toBeInTheDocument();
    expect(line()?.textContent).toContain("Nothing for sale within 50 miles of you yet");
    const miles = Number(line()?.textContent?.match(/about (\d+) miles away/)?.[1]);
    expect(miles).toBeGreaterThan(150);
    expect(miles).toBeLessThan(250);
    expect(document.querySelector("[data-none-near-ask]")?.getAttribute("href")).toMatch(/^\/signup\?redirect=.*wanted/);
  });

  it("nothing is said when an item is near, or when we do not know where the shopper is", async () => {
    at(30.45, -91.15);
    show(<DeclutterHome />);
    expect(await screen.findByText("Thing 1")).toBeInTheDocument();
    expect(line()).toBeNull();
    cleanup();
    state.origin = NO_PLACE;
    show(<DeclutterHome />);
    expect(await screen.findByText("Thing 1")).toBeInTheDocument();
    expect(line()).toBeNull();
  });
});

describe("BUY-16: guests browse Declutter", () => {
  it("/declutter lets a signed-out visitor through (DeclutterGate then decides), as the item page does", () => {
    const app = blankComments(readFileSync("src/App.tsx", "utf8"));
    expect(app.length).toBeGreaterThan(5000);
    const route = app.split("\n").find((l) => l.includes('path="/declutter"'));
    expect(route).toBeDefined();
    // Q2705 B: the route's own skeleton rides along as the auth wait's frame; the page is still the guest-or-member one.
    expect(route).toMatch(/<DeclutterGuestOrMember(?: fallback=\{<DeclutterRouteSkeleton \/>\})?><DeclutterPage \/><\/DeclutterGuestOrMember>/);
    expect(route).not.toContain("ProtectedRoute");
  });

  it("a guest gets Browse alone, no repeated sign-up line, and no member-only control or read", async () => {
    // Phone width. Owner 2026-11-27 ("there is a repetitive sign up"): the bar above has "Join / Log in" (the web's
    // public header, the app's guest bar), so plain Browse draws no sign-up line under it (11-25's slim line is gone).
    state.desktop = false;
    show(<DeclutterHome />);
    expect(await screen.findByText("Thing 1")).toBeInTheDocument();
    expect(screen.getByText("Thing 2")).toBeInTheDocument();
    expect(document.querySelector('[data-guest-join="browse"]')).toBeNull();
    expect(screen.queryByText(/Join to buy or sell/)).toBeNull();
    // Browse is the only tab; no gear.
    for (const tab of ["Buying", "Selling", "Deliver", "Free"]) expect(screen.queryByRole("tab", { name: new RegExp(`^${tab}`) })).toBeNull();
    expect(screen.queryByRole("link", { name: /settings/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /settings/i })).toBeNull();
    // No heart, no map, and none of their reads.
    expect(screen.queryByRole("button", { name: /^Save Thing/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /the map/ })).toBeNull();
    expect(screen.queryByText("THE MAP")).toBeNull();
    expect(reads).toEqual([]);
  });

  // Owner 11-10 (replaces F073): at desktop width the guest top bar already has Log in / Sign up, so the sign-up card is
  // not repeated above Browse (owner 2026-11-27: nor on the phone, whose bar now has "Join / Log in" too).
  // @mutate src/components/declutter/DeclutterGuest.tsx |   if (!want) return null; |   if (!want && false) return null;
  // Owner 2026-11-27 left the card for one visit only: a link to something of theirs. That is where the H lives now.
  it("a link to their order: the card carries the H on a phone, and not at desktop, whose bar has the logo", () => {
    for (const desktop of [false, true]) {
      state.desktop = desktop;
      const { unmount } = render(<MemoryRouter initialEntries={["/declutter?tab=buying&order=o1"]}><DeclutterGuestBrowseJoin /></MemoryRouter>);
      const card = document.querySelector('[data-guest-join="browse"]');
      expect(card, `desktop ${desktop}`).not.toBeNull();
      expect(card!.querySelectorAll("[data-guest-brand]"), `desktop ${desktop}`).toHaveLength(desktop ? 0 : 1);
      unmount();
    }
  });

  it("at desktop width there is no sign-up card above Browse (the top bar has Log in / Sign up)", async () => {
    show(<DeclutterHome />);
    expect(await screen.findByText("Thing 1")).toBeInTheDocument();
    expect(document.querySelector('[data-guest-join="browse"]')).toBeNull();
    // Owner 11-20 (site polish A3): Browse alone is no tab row of one; the row says "2 items" plainly, with the
    // search and Filters at its end (owner 11-21: "Use my location" moved into Filters, the search is an icon).
    // @mutate src/components/declutter/DeclutterGuestHome.tsx | {browse.count === undefined ? null : browse.count === 1 ? t("decl.results.one") : t("decl.results.many", { n: browse.count })} | {null}
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByTestId("browse-count-only").textContent).toBe("2 items");
    expect(screen.queryByRole("button", { name: "Use my location" })).toBeNull();
    expect(screen.getByRole("button", { name: "Search items" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filter" })).toBeInTheDocument();
    // Desktop draws the map beside the list for a member; a guest still gets no map and no pins read.
    expect(screen.queryByRole("button", { name: /the map/ })).toBeNull();
    expect(screen.queryByText("THE MAP")).toBeNull();
    expect(reads).toEqual([]);
  });

  it("#11: a guest's empty Browse offers Sell something (the sell form, sign-up at the end), as a member's does", async () => {
    state.items = [];
    const g = show(<DeclutterHome />);
    expect(await screen.findByText("Nothing for sale on Declutter yet.")).toBeInTheDocument();
    const empty = document.querySelector("[data-nothing-for-sale]") as HTMLElement;
    expect(within(empty).getByRole("link", { name: "Sell an item" })).toHaveAttribute("href", "/declutter/sell");
    // FTU-0705 (fix queue 1203, Q4-93): a guest gets "Post what you're looking for" too, through sign-up to the open form.
    expect(screen.getByText("New items show up here as people list them.")).toBeInTheDocument();
    expect(within(empty).getByRole("link", { name: "Post what you're looking for" })).toHaveAttribute("href", `/signup?redirect=${encodeURIComponent("/declutter?tab=wanted&post=1")}`);
    expect(screen.queryByRole("link", { name: /Sign up to sell/ })).toBeNull();
    g.unmount();
    show(<DeclutterBrowse userId="me" chrome={(h) => ({ tabs: <div>{h.end}{h.search}</div> })} />);
    expect(await screen.findByText("Nothing for sale on Declutter yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sell an item" })).toHaveAttribute("href", "/declutter/sell");
  });

  // Owner 12-21 (quiet list): the way to sell is the left half of the bottom row (GuestFootRow) on phone and desktop; no
  // floating "+". The desktop count row keeps its "+ Sell an item".
  it("#11: a guest's Declutter has a Sell something button to the sell form at desktop and phone width", async () => {
    for (const [desktop, siteBar] of [[true, false], [false, false], [false, true]] as const) {
      state.desktop = desktop;
      state.siteBar = siteBar;
      const r = show(<DeclutterHome />);
      expect(await screen.findByText("Thing 1")).toBeInTheDocument();
      const sell = document.querySelectorAll("[data-guest-sell]");
      const foot = document.querySelectorAll("[data-guest-foot-add]");
      expect(document.querySelector("[data-testid='section-create-fab']"), "no floating +").toBeNull();
      expect(foot.length, "one bottom row").toBe(1);
      expect(foot[0]).toHaveAttribute("href", "/declutter/sell");
      expect(foot[0]).toHaveTextContent(/^Sell an item$/);
      expect(sell.length, desktop ? "desktop" : "phone: no pill in the tab row").toBe(desktop ? 1 : 0);
      if (desktop) {
        expect(sell[0]).toHaveAttribute("href", "/declutter/sell");
        expect(sell[0]).toHaveTextContent("Sell an item");
      }
      r.unmount();
    }
    state.siteBar = false;
  });

  // Audit 11-30 #36 (search-after-scroll-out-375.png): a guest who scrolled down and then searched saw only the footer;
  // the shorter results sat above the screen. A change of words brings the results' top back into view, only when it
  // is out of view, and never on the first paint.
  // @mutate src/components/declutter/DeclutterBrowseView.tsx |     if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" }); |     void el;
  it("audit 11-30 #36: searching after scrolling down brings the results back into view", async () => {
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    try {
      show(<DeclutterBrowse userId={null} chrome={(h) => ({ tabs: <div>{h.end}{h.search}</div> })} />);
      expect(await screen.findByText("Thing 1")).toBeInTheDocument();
      const top = document.querySelector("[data-browse-results-top]") as HTMLElement;
      expect(top).not.toBeNull();
      const onTop = () => spy.mock.contexts.filter((c) => c === top).length;
      expect(onTop()).toBe(0);
      fireEvent.click(screen.getByRole("button", { name: "Search items" }));
      // In view: typing does not move the page.
      fireEvent.change(await screen.findByRole("searchbox", { name: "Search items" }), { target: { value: "th" } });
      expect(onTop()).toBe(0);
      // Scrolled past the results: the next change brings their top back.
      vi.spyOn(top, "getBoundingClientRect").mockReturnValue({ top: -600, bottom: -600, left: 0, right: 0, width: 0, height: 0, x: 0, y: -600, toJSON: () => ({}) });
      fireEvent.change(screen.getByRole("searchbox", { name: "Search items" }), { target: { value: "thing" } });
      expect(onTop()).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("a member still gets the hearts, the map and their reads (the same screen, so the guest test can fail)", async () => {
    show(<DeclutterBrowse userId="me" chrome={(h) => ({ tabs: <div>{h.end}{h.search}</div> })} />);
    expect(await screen.findByRole("button", { name: "Save Thing 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /the map/ })).toBeInTheDocument();
    // The map is a lazy chunk: on a loaded CI runner it can land after the first heart (#3864 shard 1).
    expect(await screen.findByText("THE MAP")).toBeInTheDocument();
    expect(reads).toEqual(expect.arrayContaining(["watching", "bundles"]));
  });
});

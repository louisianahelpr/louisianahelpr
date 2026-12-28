/**
 * Fix queue 12-03, Q4-93 (Declutter: Browse, search, filters, map and saved searches; DeclutterBrowseView).
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   if (preview && !hadPreview) setHadPreview(true); |   void setHadPreview;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | n, true)} | n)}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | item.delivery_size !== "small" && item.current_price_cents > 0 ? "delivery" | item.delivery_size !== "small" ? "delivery"
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | origin.status === "pending" \|\| (needWays && itemWays.isLoading); | origin.status === "pending";
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |       shown={listLoading \|\| preview ? null : forSaleCount(rows)} |       shown={forSaleCount(rows)}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | save={saveSearch(true)} /> | save={null} />
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | <>{!phoneResults && <DeclutterNearYou | <>{true && <DeclutterNearYou
 * @mutate src/components/declutter/DeclutterSortMenu.tsx |           <span className="truncate">{t(`decl.sort.${sort}` as MsgKey)}</span> |           <span className="truncate">{t("decl.sheet.sort")}</span>
 * @mutate src/components/savedSearches/SaveSearchButton.tsx |         {compact ? t("srch.saveShort") : t("srch.save")} |         {t("srch.save")}
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx |   if (!on && !guest) return null; |   if (!on) return null;
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx |         to={guest ? viaSignup( |         to={false ? viaSignup(
 * @mutate src/components/declutter/useTypedPlace.ts |   if (!place) return o; |   return o;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | setFilters((f) => ({ ...f, sort: "closest" })); setQuery(""); }); | setFilters((f) => ({ ...f, sort: "closest" })); });
 * @mutate src/components/declutter/useBrowsePlace.ts |       if (!place) return void toast.error(t(typedZip(text) ? "decl.zipNotFound" : "decl.place.notFound")); |       if (!place) return;
 * @mutate src/lib/louisianaPlace.ts |   if (error) throw new PlaceLookupFailedError(zip); |   if (error) return null;
 * @mutate src/components/declutter/useBrowsePlace.ts | ? "decl.zipLookupFailed" : | ? "decl.zipNotFound" :
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

type Origin = { status: "none"; zipOnFile: boolean } | { status: "ready"; lat: number; lng: number; source: "device" | "zip" | "profile"; approximate: boolean };
const state = {
  live: [] as unknown[],
  liveWait: null as Promise<unknown[]> | null,
  preview: null as { items: unknown[]; near: null } | null,
  ways: null as Promise<Map<string, string[] | null>> | null,
  feature: true,
  desktop: false,
  origin: { status: "none", zipOnFile: false } as Origin,
  // louisiana_zip_parishes' answer for a ZIP the town list does not carry.
  zipRow: { data: null, error: null } as { data: { latitude: number; longitude: number } | null; error: { message: string } | null },
};
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (m: string) => toastError(m), success: vi.fn() }) }));
vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItemShips: async () => new Set<string>(), // FTUD-3: the Can ship read (none ships here)
  fetchLiveItems: async () => (state.liveWait ? state.liveWait : state.live),
  fetchPhotos: async () => [],
  fetchDropStates: async () => new Map(),
  fetchWatching: async () => new Set(),
  fetchMapPins: async () => new Map(),
  fetchItemWays: () => state.ways ?? Promise.resolve(new Map()),
}));
vi.mock("@/lib/declutter/bootPrefetch", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bootPrefetch")>()),
  readFirstScreenPreview: async () => state.preview,
  previewIsTopOfList: () => true,
}));
vi.mock("@/lib/declutter/guestBootPrefetch", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/guestBootPrefetch")>()), readGuestPreview: async () => null }));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleSellers: async () => new Set() }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: state.origin, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null, fromSavedSearch: false }),
}));
vi.mock("@/integrations/supabase/client", async (orig) => {
  const real = await orig<typeof import("@/integrations/supabase/client")>();
  const zips = { select: () => zips, eq: () => zips, maybeSingle: async () => state.zipRow };
  return { ...real, supabase: new Proxy(real.supabase, { get: (t, k) => (k === "from" ? (table: string) => (table === "louisiana_zip_parishes" ? zips : t.from(table as never)) : Reflect.get(t, k, t)) }) };
});
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => state.desktop }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => state.feature, useFeatureStatus: () => ({ on: state.feature, settled: true }) }));
vi.mock("@/components/sections/SectionScreen", () => ({ SectionScreen: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/sections/BrowseEndCard", () => ({ BrowseEndCard: () => <p>end of the list</p> }));
// The card as Browse calls it: what it was told (tag, above the fold) is what these checks read.
vi.mock("@/components/declutter/DeclutterItemCard", async (orig) => ({
  ...(await orig<typeof import("@/components/declutter/DeclutterItemCard")>()),
  ItemCard: (p: { item: { id: string; title: string }; tag?: string | null; aboveFold?: boolean }) => (
    <div data-card={p.item.id} data-tag={p.tag ?? ""} data-above={String(!!p.aboveFold)}>{p.item.title}</div>
  ),
}));
vi.mock("@/components/declutter/DeclutterBrowseBar", async (orig) => ({
  ...(await orig<typeof import("@/components/declutter/DeclutterBrowseBar")>()),
  DeclutterFilterSheet: (p: { shown: number | null }) => <output data-sheet-shown={String(p.shown)} />,
}));

import { DeclutterBrowse } from "@/components/declutter/DeclutterBrowseView";
import { photoTagOf } from "@/components/declutter/DeclutterItemCard";
import { declutterAboveFoldCount, declutterFirstRowCount } from "@/components/declutter/DeclutterSkeletons";
import { NO_FILTERS, applyBrowseFilters } from "@/lib/declutter/browseFilters";
import { wantedAskHref } from "@/lib/declutter/sellChooser";

const NOW = Date.now();
const day = 24 * 60 * 60 * 1000;
const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id, seller_id: "s9", title: `Item ${id}`, description: null, status: "live", category: "furniture", condition_stars: 4, delivery_size: "small",
  area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, porch_ok: true, accepts_trades: false, price_cents: 2000, current_price_cents: 2000,
  created_at: new Date(NOW - 30 * day).toISOString(), live_at: new Date(NOW - 30 * day).toISOString(), is_seed: false, ...extra,
});

function show(path: string, userId: string | null = "me") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <DeclutterBrowse userId={userId} chrome={(h) => ({ tabs: <div>{h.end}</div> })} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const card = (id: string) => document.querySelector(`[data-card="${id}"]`) as HTMLElement | null;

afterEach(() => {
  cleanup();
  Object.assign(state, { live: [], liveWait: null, preview: null, ways: null, feature: true, desktop: false, origin: { status: "none", zipOnFile: false }, zipRow: { data: null, error: null } });
  sessionStorage.clear();
  toastError.mockClear();
});

// Ten listings from this week (the row) and eight older ones (the grid).
const freshAndOld = () => [
  ...Array.from({ length: 10 }, (_, n) => item(`f${n}`, { live_at: new Date(NOW - (n + 1) * 60 * 60 * 1000).toISOString() })),
  ...Array.from({ length: 8 }, (_, n) => item(`o${n}`)),
];

describe("Q4-93", () => {
  it("DEC-008: a Browse that painted the first answer never inserts New this week above the cards; without one the row shows", async () => {
    const all = freshAndOld();
    // A tall window, so the grid's fold holds more than one row (the row's off-screen cards are then told apart).
    const tall = vi.spyOn(window, "innerHeight", "get").mockReturnValue(1600);
    // Control: no first answer, so the row is there from the first paint of the list.
    state.live = all;
    const plain = show("/declutter");
    await waitFor(() => expect(document.querySelector("[data-new-this-week]")).not.toBeNull());
    // DEC-008 (scroller): only the row's first-row cards are above the fold; the ones off to the right are not.
    const firstRowN = declutterFirstRowCount(false, window.innerWidth, false); // no map beside the list here
    expect(declutterAboveFoldCount(false, window.innerWidth, window.innerHeight, false)).toBeGreaterThan(firstRowN);
    const row = document.querySelector("[data-new-this-week]") as HTMLElement;
    const rowCards = [...row.querySelectorAll<HTMLElement>("[data-card]")];
    expect(rowCards.length).toBe(10);
    rowCards.forEach((c, n) => expect(c.getAttribute("data-above"), `row slot ${n}`).toBe(String(n < firstRowN)));
    plain.unmount();

    // The capped first answer paints first, then the full list arrives.
    let finish: (rows: unknown[]) => void = () => undefined;
    state.liveWait = new Promise((r) => { finish = r; });
    state.preview = { items: all.slice(0, 6), near: null };
    show("/declutter");
    expect(await screen.findByText("Item f0")).toBeInTheDocument();
    expect(document.querySelector("[data-new-this-week]")).toBeNull();
    await act(async () => { finish(all); });
    expect(await screen.findByText("Item o7")).toBeInTheDocument();
    // Give the lazy row every chance to arrive: it must not.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(document.querySelector("[data-new-this-week]")).toBeNull();
    expect(card("f0")).not.toBeNull();
    tall.mockRestore();
  });

  it("DEC-015: a free large item wears no Helpr delivery tag; a paid large item still does", async () => {
    state.live = [item("free", { delivery_size: "large", price_cents: 0, current_price_cents: 0 }), item("paid", { delivery_size: "large" }), item("small")];
    show("/declutter");
    expect(await screen.findByText("Item free")).toBeInTheDocument();
    expect(card("free")!.getAttribute("data-tag")).toBe("");
    expect(card("paid")!.getAttribute("data-tag")).toBe("delivery");
    expect(card("small")!.getAttribute("data-tag")).toBe("");
  });

  it("DEC-016: with Meet at a safe spot on and the ways read pending, the grid shows bones (never No items match) and the sheet's count waits", async () => {
    let answer: (m: Map<string, string[] | null>) => void = () => undefined;
    state.ways = new Promise((r) => { answer = r; });
    state.live = [item("a"), item("b")];
    show("/declutter?ways=meetup");
    await waitFor(() => expect(document.querySelector("[data-sheet-shown]")).not.toBeNull());
    // Give the other reads time to land; only the ways read is still out.
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByText("Nothing matches these filters.")).toBeNull();
    expect(document.querySelector("[data-sheet-shown]")!.getAttribute("data-sheet-shown")).toBe("null");
    expect(card("a")).toBeNull();
    await act(async () => { answer(new Map([["a", ["meetup"]], ["b", []]])); });
    expect(await screen.findByText("Item a")).toBeInTheDocument();
    expect(screen.queryByText("Item b")).toBeNull();
    expect(document.querySelector("[data-sheet-shown]")!.getAttribute("data-sheet-shown")).toBe("1");
  });

  it("DEC-018: a phone search puts the query, its count and a compact Save on one row, no Near you line, and Sort names the order", async () => {
    state.origin = { status: "ready", lat: 30.45, lng: -91.15, source: "device", approximate: false };
    state.live = [item("l1", { title: "Brass lamp" }), item("l2", { title: "Floor lamp" }), item("c1", { title: "Oak chair" })];
    show("/declutter?q=lamp");
    expect(await screen.findByText("Brass lamp")).toBeInTheDocument();
    const block = document.querySelector("[data-results-block]") as HTMLElement;
    expect(block).not.toBeNull();
    const head = block.querySelector("[data-results-head]") as HTMLElement;
    const save = within(block).getByTestId("save-search");
    expect(save).toHaveTextContent(/^Alert me$/);
    expect(head.parentElement!.contains(save)).toBe(true);
    expect(block.querySelector("[data-results-bar]")).not.toBeNull();
    expect(block.className).toContain("space-y-2");
    expect(document.querySelector("[data-near-you]")).toBeNull();
    const sort = await waitFor(() => {
      const b = document.querySelector("[data-results-sort][data-sort-ready]") as HTMLElement | null;
      expect(b).not.toBeNull();
      return b!;
    });
    expect(sort).toHaveTextContent("Closest first");
    expect(sort).toHaveAttribute("aria-label", "Sort: Closest first");
  });

  it("FTU-0705: a guest's empty search offers Ask for “crib”, through sign-up back to the open Wanted form", async () => {
    state.feature = false; // useFeature is false for every signed-out viewer
    state.live = [item("a", { title: "Oak chair" })];
    show("/declutter?q=crib", null);
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    const link = screen.getByTestId("declutter-wanted-link");
    expect(link).toHaveTextContent("Can't find it? Ask for “crib”");
    expect(link).toHaveAttribute("href", `/signup?redirect=${encodeURIComponent(wantedAskHref("crib", null))}`);
    cleanup();
    // A member with the switch off still gets no link.
    show("/declutter?q=crib", "me");
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-wanted-link")).toBeNull();
  });

  it("FTU-0717: Show items near 70560 measures from that ZIP, nearest first, and clears the search; an unknown ZIP says so", async () => {
    state.live = [item("a", { title: "Oak chair" })];
    state.zipRow = { data: { latitude: 29.94, longitude: -91.86 }, error: null };
    show("/declutter?q=70560");
    expect(await screen.findByText("Looking for items near 70560?")).toBeInTheDocument();
    expect(screen.getByText("Search looks at the words in a listing. Use this ZIP code to see items near it.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("declutter-zip-near"));
    expect(await screen.findByText("Oak chair")).toBeInTheDocument();
    expect(screen.getByText("Miles from 70560")).toBeInTheDocument();
    expect(document.querySelector('[data-miles-origin="zip"]')).not.toBeNull();
    cleanup();
    sessionStorage.clear();
    state.zipRow = { data: null, error: null };
    show("/declutter?q=99999");
    fireEvent.click(await screen.findByTestId("declutter-zip-near"));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn’t find that ZIP code. Try another one."));
    expect(screen.getByText("Looking for items near 99999?")).toBeInTheDocument();
  });

  it("FTU-0717 review: when the ZIP lookup itself fails, the guest is told to try again, not that the ZIP is wrong", async () => {
    state.live = [item("a", { title: "Oak chair" })];
    state.zipRow = { data: null, error: { message: "offline" } };
    show("/declutter?q=70560");
    fireEvent.click(await screen.findByTestId("declutter-zip-near"));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn’t look up that ZIP code just now. Try again in a minute."));
    expect(toastError).not.toHaveBeenCalledWith("Couldn’t find that ZIP code. Try another one.");
    expect(screen.getByText("Looking for items near 70560?")).toBeInTheDocument();
  });

  it("FTU-1771: a claimed or held item wears On hold and sorts after the ones still available, on Browse and on Free", () => {
    expect(photoTagOf({ accepts_trades: false, status: "reserved" }, "delivery", false)).toBe("reserved");
    expect(photoTagOf({ accepts_trades: false, status: "live" }, null, false)).toBeNull();
    const rows = [item("held", { status: "reserved", price_cents: 0, current_price_cents: 0 }), item("open", { price_cents: 0, current_price_cents: 0 })].map((i, n) => ({ item: i, miles: n }));
    const free = applyBrowseFilters(rows as never, { ...NO_FILTERS, freeOnly: true }, "", undefined) as { item: { id: string } }[];
    expect(free.map((r) => r.item.id)).toEqual(["open", "held"]);
    const browse = applyBrowseFilters(rows as never, NO_FILTERS, "", undefined) as { item: { id: string } }[];
    expect(browse.map((r) => r.item.id)).toEqual(["open", "held"]);
  });
});

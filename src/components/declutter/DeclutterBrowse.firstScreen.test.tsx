/**
 * Browse with more listings than the first answer holds (declutter_first_screen): the first cards show at once ONLY when
 * they are exactly the top of the final list. Nothing moves when the rest arrive, and no screen goes back to bones.
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | const listLoading = ((items.isLoading \|\| fullListWaiting) && (!preview \|\| others.length === 0)) \|\| photos.isLoading | const listLoading = items.isLoading \|\| photos.isLoading
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   const previewFits = !!capped && origin.status !== "pending" && previewIsTopOfList(capped.near, from, defaultView); |   const previewFits = !!capped;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |     queryFn: () => fetchPhotos(others.map((i) => i.id)),\n    enabled: others.length > 0,\n    placeholderData: keepPreviousData, |     queryFn: () => fetchPhotos(others.map((i) => i.id)),\n    enabled: others.length > 0,
 * @mutate src/components/declutter/useBrowseUrlSync.ts |       if (search !== params.toString()) setParams(new URLSearchParams(search), { replace: true, preventScrollReset: true, state: entryState.current }); |
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | whenAll={preview \|\| restFailed ? undefined : ( | whenAll={(
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const HERE = { lat: 30.45, lng: -91.15 };
const item = (n: number) => ({
  id: `i${n}`, seller_id: "s1", status: "live", title: `Thing ${n}`, description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 1000, current_price_cents: 1000, area_label: "Mid City", area_lat: 30.45 + n / 100, area_lng: -91.15, created_at: "2026-10-30", live_at: "2026-10-30",
  porch_ok: true, accepts_offers: true,
});
const state: {
  origin: { status: string; lat?: number; lng?: number; approximate?: boolean };
  finishFull: (rows: unknown[]) => void;
  photoReads: string[][];
} = { origin: { status: "none", zipOnFile: false } as never, finishFull: () => undefined, photoReads: [] };

vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchLiveItems: () => new Promise((resolve) => { state.finishFull = resolve; }),
  fetchPhotos: async (ids: string[]) => { state.photoReads.push(ids); return []; },
  fetchDropStates: async () => new Map(),
  fetchWatching: async () => new Set(),
  fetchMapPins: async () => new Map(),
  fetchItemShips: async () => new Set<string>(), // FTUD-3: Browse's "Can ship" read
  setWatch: async () => "watching",
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleSellers: async () => new Set<string>() }));
vi.mock("./useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: state.origin, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ children, tabs }: { children: React.ReactNode; tabs?: React.ReactNode }) => <main>{tabs}{children}</main>,
}));
vi.mock("@/components/sections/BrowseEndCard", () => ({ BrowseEndCard: () => <p>end of the list</p> }));
vi.mock("./DeclutterSkeletons", async (orig) => ({
  ...(await orig<typeof import("./DeclutterSkeletons")>()),
  DeclutterBrowseBones: () => <p>bones</p>,
}));

import { DeclutterBrowse } from "./DeclutterBrowseView";

const capped = Array.from({ length: 24 }, (_, n) => item(n));
const full = Array.from({ length: 40 }, (_, n) => item(n));

function BackButton() {
  const go = useNavigate();
  return <button type="button" onClick={() => go(-1)}>back</button>;
}

function show(url = "/declutter") {
  (window as unknown as Record<string, unknown>).__lhDeclutterPrefetch = {
    at: Date.now(),
    userId: "me",
    answer: Promise.resolve({ switches: {}, items: capped, more: true, near: HERE, photos: [], watching: [], bundle_sellers: [] }),
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <DeclutterBrowse userId="me" chrome={() => ({ tabs: null })} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
/** Long enough for the first answer to reach the screen: the two "wait" tests must see it arrive and be refused. */
const settle = async () => {
  // Several turns: React applies updates only as each act() ends, and each one starts the next read.
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
};
const titles = () => screen.queryAllByText(/^Thing \d+$/).map((e) => e.textContent);

afterEach(() => {
  cleanup();
  (window as unknown as Record<string, unknown>).__lhDeclutterPrefetch = undefined;
  state.photoReads = [];
});

describe("Browse's first cards when the list is longer than the first answer", () => {
  it("show before the full list, and keep their places when it lands, with no bones between", async () => {
    state.origin = { status: "ready", ...HERE, approximate: false };
    show();
    await waitFor(() => expect(titles()).toHaveLength(24));
    const first = titles();
    expect(first[0]).toBe("Thing 0");
    expect(screen.queryByText("end of the list")).toBeNull();

    const seen: (string | null)[] = [];
    const watch = new MutationObserver(() => { if (screen.queryByText("bones")) seen.push("bones"); });
    watch.observe(document.body, { childList: true, subtree: true });
    await act(async () => { state.finishFull(full); });
    await waitFor(() => expect(titles()).toHaveLength(40));
    watch.disconnect();
    expect(titles().slice(0, 24)).toEqual(first);
    expect(seen).toEqual([]);
    expect(screen.getByText("end of the list")).toBeTruthy();
  });

  it("wait for the full list when the browser measures from somewhere else, since they might move", async () => {
    state.origin = { status: "ready", lat: 30.1, lng: -91.9, approximate: true };
    show();
    await settle();
    expect(titles()).toEqual([]);
    expect(screen.getByText("bones")).toBeTruthy();
    await act(async () => { state.finishFull(full); });
    await waitFor(() => expect(titles()).toHaveLength(40));
  });

  // Audit item 4 / BUY-35: Back from an item lost the search.
  it("the search stays in the URL with no new history entry, so Back from an item finds it", async () => {
    let path = "";
    const Where = () => { path = useLocation().pathname + useLocation().search; return null; };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/declutter?tab=browse"]}>
          <Where />
          <Routes>
            <Route path="/declutter" element={<><Link to="/item">to item</Link><DeclutterBrowse userId="me" chrome={(b) => ({ tabs: <>{b.end}{b.search}</> })} /></>} />
            <Route path="/item" element={<BackButton />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // Owner 11-08 (the Vinted header): a phone's search is the "Search Declutter" bar; since 11-21 it starts as its icon.
    // Coming back with ?q= opens it by itself with the words in it.
    fireEvent.click(screen.getByRole("button", { name: "Search Declutter" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Declutter" }), { target: { value: "oak chair" } });
    await waitFor(() => expect(path).toBe("/declutter?tab=browse&q=oak+chair"));
    fireEvent.click(screen.getByRole("link", { name: "to item" }));
    fireEvent.click(await screen.findByRole("button", { name: "back" }));
    expect(((await screen.findByRole("searchbox", { name: "Search Declutter" })) as HTMLInputElement).value).toBe("oak chair");
    expect(path).toBe("/declutter?tab=browse&q=oak+chair");
  });

  it("wait for the full list on a search, a filter or a distance: an answer of 24 can't serve them", async () => {
    state.origin = { status: "ready", ...HERE, approximate: false };
    for (const url of ["/declutter?q=thing", "/declutter?cat=furniture", "/declutter?mi=10", "/declutter?free=1"]) {
      show(url);
      await settle();
      expect(titles()).toEqual([]);
      expect(screen.getByText("bones")).toBeTruthy();
      cleanup();
    }
  });
});

/**
 * Fix queue 1203, packet Q3-37, FTU-0711 (review follow-up): Browse with only the Free filter on and nothing free says
 * "Check back soon, or give something away yourself", so it carries a "Give something away" button (Sell with Free
 * on), above "Show all items". Another filter or a search keeps the old way out only.
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |                 {filters.freeOnly && filterCount === 1 && !q && !zipSearch && ( |                 {false && (
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const priced = {
  id: "i1", seller_id: "s2", status: "live", title: "Oak table", description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 2000, current_price_cents: 2000, area_label: "Mid City", area_lat: 30.46, area_lng: -91.15, created_at: "2026-11-16", live_at: "2026-11-16",
  porch_ok: false, accepts_offers: true,
};

vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  // FTUD-3: Browse's "Can ship" read (declutter_items.ship_preset).
  fetchItemShips: async () => new Set<string>(),
  fetchLiveItems: async () => [priced],
  fetchPhotos: async () => [],
  fetchDropStates: async () => new Map(),
  fetchWatching: async () => new Set(),
  fetchMapPins: async () => new Map(),
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleSellers: async () => new Set<string>() }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: { status: "none" }, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ children, tabs }: { children: ReactNode; tabs?: ReactNode }) => <main>{tabs}{children}</main>,
}));
vi.mock("@/components/sections/BrowseEndCard", () => ({ BrowseEndCard: () => <p>end of the list</p> }));

import { DeclutterBrowse } from "@/components/declutter/DeclutterBrowseView";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";

const Where = () => <p data-where="">{useLocation().pathname + useLocation().search}</p>;
function mount(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}><Routes>
        <Route path="/declutter" element={<DeclutterBrowse userId="me" chrome={() => ({ tabs: null })} />} />
        <Route path="/declutter/sell" element={<Where />} />
      </Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => cleanup());

describe("Q3-37 FTU-0711: Browse's free-only empty state has Give something away", () => {
  it("FTU-0711: only Free on and nothing free: Give something away above Show all items, and it opens Sell with Free on", async () => {
    mount("/declutter?free=1");
    expect(await screen.findByText(/give something away yourself/i)).toBeTruthy();
    const give = screen.getByRole("button", { name: "Give something away" });
    const showAll = screen.getByTestId("declutter-clear-search");
    expect(give.compareDocumentPosition(showAll) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(give);
    expect((await screen.findByText(SELL_FREE_PATH)).hasAttribute("data-where")).toBe(true);
  });

  it("FTU-0711: Free plus another filter keeps only the usual way out", async () => {
    mount("/declutter?free=1&cat=furniture");
    expect(await screen.findByTestId("declutter-clear-search")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Give something away" })).toBeNull();
  });
});

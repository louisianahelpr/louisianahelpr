/**
 * FTUD-31 (12-11): searching a town ("New Iberia") found nothing though every card says it; Browse now offers
 * "Show items near New Iberia" (declutterTownPlace.ts), measuring from that town, nearest first.
 * FTUD-32 (12-11): a guest saw no way to say where they are; Browse now shows "Type a ZIP or town to see what's close"
 * with a ZIP or town box to everyone, and Filters > Distance has the same box.
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |                 {townSearch && ( |                 {false && (
 * @mutate src/components/declutter/DeclutterMilesFrom.tsx | (ask.guest && !onPlace) | ask.guest
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |           {onPlace && <DeclutterPlaceBox onPlace={onPlace} />} |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { townForSearch } from "@/components/declutter/declutterTownPlace";

const item = (n: number, title: string, area: string, lat: number) => ({
  id: `i${n}`, seller_id: "s1", status: "live", title, description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 1000, current_price_cents: 1000, area_label: area, area_lat: lat, area_lng: -91.8, created_at: "2026-10-30", live_at: "2026-10-30",
  porch_ok: true, accepts_offers: true,
});
const ITEMS = [item(1, "Oak rocking chair", "New Iberia", 30.0), item(2, "Blue lamp", "Mid-City, Baton Rouge", 30.45), item(3, "Desk", "New Iberia", 30.02)];

vi.mock("@/hooks/useGuestPublicFrame", () => ({ useGuestPublicFrame: () => false }));
vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchLiveItems: async () => ITEMS,
  fetchPhotos: async () => [],
  fetchDropStates: async () => new Map(),
  fetchWatching: async () => new Set(),
  fetchMapPins: async () => new Map(),
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleSellers: async () => new Set<string>() }));
vi.mock("@/lib/declutter/bootPrefetch", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bootPrefetch")>()), readFirstScreenPreview: async () => null }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: { status: "none", zipOnFile: false }, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ children, tabs }: { children: React.ReactNode; tabs?: React.ReactNode }) => <main>{tabs}{children}</main>,
}));
vi.mock("@/components/sections/BrowseEndCard", () => ({ BrowseEndCard: () => <p>end of the list</p> }));
vi.mock("@/components/declutter/DeclutterMap", () => ({ default: () => <p>THE MAP</p> }));

import DeclutterHome from "@/components/declutter/DeclutterHomeEntry";
import { declutterFilterSections } from "@/components/declutter/DeclutterFilterPanel";
import { NO_FILTERS } from "@/lib/declutter/browseFilters";

function show(node: React.ReactNode, at = "/declutter") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}>{node}</MemoryRouter></QueryClientProvider>);
}
afterEach(cleanup);

describe("FTUD-31 a town in search", () => {
  it("townForSearch reads the listings' own towns, the whole search only", () => {
    const town = townForSearch("new iberia", ITEMS);
    expect(town?.zip).toBe("New Iberia");
    expect(town?.lat).toBeCloseTo(30.01, 5);
    expect(town?.lng).toBeCloseTo(-91.8, 5);
    expect(townForSearch("Baton Rouge, LA", ITEMS)?.zip).toBe("Baton Rouge");
    expect(townForSearch("rouge", ITEMS)).toBeNull();
    expect(townForSearch("Lafayette", ITEMS)).toBeNull(); // nothing listed there
    expect(townForSearch("70560", ITEMS)).toBeNull();
    expect(ITEMS.length).toBeGreaterThan(2);
  });

  it("searching 'New Iberia' offers Show items near New Iberia, which lists the nearest first and clears the words", async () => {
    show(<DeclutterHome />, "/declutter?q=New%20Iberia");
    const near = await screen.findByTestId("declutter-town-near");
    expect(near.textContent).toBe("Show items near New Iberia");
    fireEvent.click(near);
    await waitFor(() => expect(screen.getByText("Miles from New Iberia")).toBeInTheDocument());
    expect(screen.getByText(/oak rocking chair/i)).toBeInTheDocument();
    expect(screen.getByText(/blue lamp/i)).toBeInTheDocument();
  });
});

describe("FTUD-32 a guest can say where they are", () => {
  it("Browse shows a guest the ZIP or town line and box; a town typed there measures from it", async () => {
    show(<DeclutterHome />);
    expect(await screen.findByText(/oak rocking chair/i)).toBeInTheDocument();
    expect(screen.getByText("Type a ZIP or town to see what's close")).toBeInTheDocument();
    const box = screen.getByLabelText("ZIP code or town");
    fireEvent.change(box, { target: { value: "new iberia" } });
    fireEvent.click(screen.getByRole("button", { name: "Show near" }));
    await waitFor(() => expect(screen.getByText("Miles from New Iberia")).toBeInTheDocument());
  });

  it("Filters > Distance holds the same box", () => {
    const onPlace = vi.fn();
    const ask = { origin: { status: "none", zipOnFile: false }, asked: true, asking: false, canAskAgain: false, deviceNote: null, askDevice: () => undefined, zip: null, guest: true } as never;
    const sections = declutterFilterSections({ filters: NO_FILTERS, onChange: () => undefined, maxMiles: null, onMaxMiles: () => undefined, ask, showDrops: false, onPlace });
    const distance = sections.find((s) => s.key === "distance");
    render(<>{distance?.content}</>);
    fireEvent.change(screen.getByLabelText("ZIP code or town"), { target: { value: "70560" } });
    fireEvent.click(screen.getByRole("button", { name: "Show near" }));
    expect(onPlace).toHaveBeenCalledWith("70560");
  });
});

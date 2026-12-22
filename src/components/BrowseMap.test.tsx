// BrowseMap — pins-only now (owner, 2026-08-30: "remove heat, pins are
// fine"). The Pins/Heat toggle and its heuristics are gone.
//
// The map now runs on Apple MapKit JS, so instead of mocking react-leaflet we
// mock `useMapKitJs` (always "ready") and install a minimal `window.mapkit`
// stub — enough for the component's imperative lifecycle (construct a map, add
// annotations/overlays, animate the region) to run in jsdom.
//
// The pin popup is no longer a React child of the map: MapKit's callout
// delegate takes DOM, so the callout body (now the SAME `<JobCard>` the feed
// renders, via `mapJobToEnrichedJob`) is rendered into a detached node by its
// own root and is asserted directly in the popup-parity block below — same
// coverage, minus the map plumbing it never depended on.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { EMPTY_VIEWER_FEED_EXCLUSIONS, type ViewerFeedExclusions } from "@/pages/home/viewerFeedExclusions";

import JobCard from "./dashboard/JobCard";
import { mapJobToEnrichedJob } from "./browseMap/mapJobToEnrichedJob";
import type { MapJob } from "./browseMap/config";

// --- Mocks ------------------------------------------------------------

// Capture the RPC resolver so individual tests can choose how many
// rows the map sees (matters for the auto-Heat-at-50 heuristic).
const rpcResolver = { value: [] as Array<Record<string, unknown>> };

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 })); // Q753: these cards now read the viewer's first-payout fee; no QueryClient here
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(() => Promise.resolve({ data: rpcResolver.value, error: null })),
    // BrowseMap also reads the total open-jobs count via
    // `supabase.from("open_jobs_browse").select(...).neq(...).then(...)`
    // to populate the "N of M" denominator. The chain returns a thenable
    // that resolves with `{ count, error }` so .then() callers don't crash.
    from: vi.fn(() => {
      const result = { count: rpcResolver.value.length, error: null };
      const chain: {
        select: () => typeof chain;
        neq: () => typeof chain;
        then: (resolve: (v: typeof result) => unknown) => Promise<unknown>;
      } = {
        select: vi.fn(() => chain),
        neq: vi.fn(() => chain),
        then: (resolve) => Promise.resolve(resolve(result)),
      };
      return chain;
    }),
  },
}));

vi.mock("@/lib/errorLogger", () => ({
  report: vi.fn(),
}));

// The my-location button (VN-11) reads the app's one location funnel. The hook
// itself is tested in useUserLocation.test.tsx; here we drive its OUTCOMES —
// a fix, and a refusal — and assert what the map does with each.
const geoState = {
  value: { status: "idle" } as
    | { status: "idle" }
    | { status: "loading" }
    | { status: "ready"; lat: number; lng: number; source: string; approximate: boolean }
    | { status: "error"; message: string },
};
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => geoState.value,
  getCachedUserLocation: () => null,
}));

const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: (...args: unknown[]) => toastError(...args) }),
}));

// MapKit always authorizes in these tests — the degraded paths are the
// hook's own concern (see useMapKitJs.test.ts).
vi.mock("@/hooks/useMapKitJs", () => ({
  useMapKitJs: () => "ready",
  useMapKitTokenSource: () => "server",
}));

/** Every MapStub the component constructs, newest last — lets a test assert
 *  what the camera was actually told to do. */
const mapInstances: Array<{
  setRegionAnimated: ReturnType<typeof vi.fn>;
  addAnnotations: ReturnType<typeof vi.fn>;
  addOverlays: ReturnType<typeof vi.fn>;
}> = [];

/** The smallest `window.mapkit` the component's lifecycle can run against. */
function installMapKitStub() {
  class Coordinate {
    constructor(public latitude: number, public longitude: number) {}
  }
  class CoordinateSpan {
    constructor(public latitudeDelta: number, public longitudeDelta: number) {}
  }
  class CoordinateRegion {
    constructor(public center: Coordinate, public span: CoordinateSpan) {}
  }
  class MapStub {
    element: HTMLElement;
    region = new CoordinateRegion(new Coordinate(31, -92), new CoordinateSpan(4, 5));
    colorScheme = "light";
    annotations: unknown[] = [];
    overlays: unknown[] = [];
    annotationForCluster?: (c: unknown) => unknown;
    constructor(el: HTMLElement) {
      this.element = el;
      mapInstances.push(this as unknown as (typeof mapInstances)[number]);
    }
    addAnnotations = vi.fn();
    removeAnnotations = vi.fn();
    addOverlays = vi.fn();
    removeOverlays = vi.fn();
    setRegionAnimated = vi.fn();
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
    destroy = vi.fn();
  }
  class Annotation {
    constructor(
      public coordinate: Coordinate,
      public factory: unknown,
      public options?: Record<string, unknown>,
    ) {}
  }
  class CircleOverlay {
    addEventListener = vi.fn();
    constructor(
      public coordinate: Coordinate,
      public radius: number,
      public options?: Record<string, unknown>,
    ) {}
  }
  (window as unknown as { mapkit: unknown }).mapkit = {
    Map: MapStub,
    Coordinate,
    CoordinateSpan,
    CoordinateRegion,
    Annotation,
    CircleOverlay,
    Style: class {
      constructor(public options: Record<string, unknown>) {}
    },
    CameraZoomRange: class {
      constructor(public min: number, public max: number) {}
    },
    FeatureVisibility: { Hidden: "hidden" },
  };
}

// --- Helpers ----------------------------------------------------------

function makeJob(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `job-${i}`,
    title: `Job ${i}`,
    category: "cleaning",
    budget: 50,
    is_urgent: false,
    latitude: 30.0 + i * 0.001,
    longitude: -91.0 + i * 0.001,
    parish: "Orleans",
    created_at: new Date().toISOString(),
    // Card-parity columns, added to get_open_jobs_for_map by migration
    // 20260823120000. `location` arrives pre-masked to "City, State".
    location: "New Orleans, LA",
    date_needed: "2099-09-19",
    start_time: "08:30:00",
    urgent_fee: 0,
    is_group_job: false,
    helpers_needed: 1,
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  rpcResolver.value = [makeJob(1), makeJob(2)];
  vi.clearAllMocks();
  mapInstances.length = 0;
  geoState.value = { status: "idle" };
  toastError.mockClear();
  installMapKitStub();
});

// --- Tests ------------------------------------------------------------

describe("BrowseMap pins", () => {
  // Owner, 2026-08-30: "remove heat, pins are fine" — the Pins/Heat toggle,
  // its localStorage persistence, and the auto-switch-at-50-jobs heuristic
  // are gone. The map always renders pins now. The floating "N Jobs" count
  // badge was later removed too (redundant with the list-view toolbar's "N
  // jobs" label) — this test now just verifies loaded RPC rows render as
  // map markers instead of an empty-state.
  //
  // THIS TEST USED TO WAIT FOR NOTHING. It was
  // `await waitFor(() => expect(screen.queryByText("Nothing posted yet."))
  // .not.toBeInTheDocument())` — and the map's FIRST paint, before the RPC has
  // resolved, has no empty-state card either (`loading` renders the surface,
  // not the card). So the callback passed on poll #1 and the assertion proved
  // only that React mounted; it was on the GRANDFATHERED list in
  // `src/test/waitForEmptyIsVacuous.test.ts` for exactly that reason.
  //
  // Wait for the DATA instead: the rows reach MapKit as annotations, and only
  // once `addAnnotations` has been handed three of them is the absence of the
  // empty state a statement about this component's behaviour.
  it("renders pins for the loaded RPC rows instead of the empty state", async () => {
    rpcResolver.value = [makeJob(1), makeJob(2), makeJob(3)];
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    await screen.findByTestId("browse-map-surface");
    await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));
    const map = mapInstances[mapInstances.length - 1];
    await waitFor(() => expect(map.addAnnotations).toHaveBeenCalled());
    const calls = map.addAnnotations.mock.calls;
    const pinned = calls[calls.length - 1]?.[0] as unknown[];
    expect(pinned).toHaveLength(3);
    expect(screen.queryByText("Nothing posted yet.")).not.toBeInTheDocument();
  });
});

// NIGHT-JOBSMA5-1 (audit 10-30 night, High): get_open_jobs_for_map rounds points to 2 decimals, so two jobs in one
// rounded square share a coordinate; pressing their cluster only zoomed, and the bubble stayed "2" at street level.
// A cluster no zoom can split now lists its jobs, each opening the job; one that can split still zooms.
// @mutate src/components/browseMap/ClusterList.tsx |   const lists = clusterCannotSplit(coords); |   const lists = false;
// @mutate src/components/browseMap/mapMarkers.ts |   return Math.max(...lats) - Math.min(...lats) < CLUSTER_SPLIT_DEG && | return false && Math.max(...lats) - Math.min(...lats) < CLUSTER_SPLIT_DEG &&
// @mutate src/components/BrowseMap.tsx | onOpen={(id) => { setClusterJobIds(null); onJobAction?.(id); }} | onOpen={() => setClusterJobIds(null)}
describe("BrowseMap clusters that can't be split (NIGHT-JOBSMA5-1)", () => {
  type Ann = { coordinate: unknown; factory: () => HTMLElement; options?: { data?: unknown } };
  async function pressCluster(onJobAction = vi.fn()) {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap onJobAction={onJobAction} />);
    await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));
    const map = mapInstances[mapInstances.length - 1] as unknown as (typeof mapInstances)[number] & { annotationForCluster?: (c: unknown) => Ann };
    await waitFor(() => expect(map.addAnnotations).toHaveBeenCalled());
    const calls = map.addAnnotations.mock.calls;
    const pins = calls[calls.length - 1]?.[0] as Ann[];
    const cluster = map.annotationForCluster!({ coordinate: pins[0].coordinate, memberAnnotations: pins.map((a) => ({ coordinate: a.coordinate, data: a.options?.data })) });
    const el = cluster.factory();
    document.body.appendChild(el);
    const zoomsBefore = map.setRegionAnimated.mock.calls.length;
    fireEvent.click(el);
    return { el, map, zoomsBefore, onJobAction };
  }

  // Q2019 (owner D7, "grouped pins"): every job pin joins the ONE MapKit cluster group, so pins close together
  // collapse into the branded count bubble instead of stacking.
  // @mutate src/components/BrowseMap.tsx |           clusteringIdentifier: "browse-job", |           clusteringIdentifier: undefined,
  it("every job pin is grouped: all pins share the browse-job cluster and the bubble counts them", async () => {
    rpcResolver.value = [makeJob(1, { latitude: 30.45, longitude: -91.17 }), makeJob(2, { latitude: 30.46, longitude: -91.18, title: "Mow the back lawn" })];
    const { el } = await pressCluster();
    const map = mapInstances[mapInstances.length - 1];
    const calls = map.addAnnotations.mock.calls;
    const pins = calls[calls.length - 1]?.[0] as Array<{ options?: { clusteringIdentifier?: string } }>;
    expect(pins.length).toBeGreaterThan(1);
    expect(pins.every((p) => p.options?.clusteringIdentifier === "browse-job")).toBe(true);
    expect(el.getAttribute("aria-label")).toMatch(/^2 jobs in this area/);
    el.remove();
  });

  it("jobs on one rounded point: the press lists them, each opens its job, and nothing zooms", async () => {
    rpcResolver.value = [makeJob(1, { latitude: 30.45, longitude: -91.17 }), makeJob(2, { latitude: 30.45, longitude: -91.17, title: "Mow the back lawn" })];
    const { el, map, zoomsBefore, onJobAction } = await pressCluster();
    expect(el.getAttribute("aria-label")).toBe("2 jobs in this area — show them");
    const list = await screen.findByTestId("browse-map-cluster-list");
    expect(list).toHaveAccessibleName("2 jobs in this area");
    expect(map.setRegionAnimated.mock.calls.length).toBe(zoomsBefore);
    fireEvent.click(screen.getByRole("button", { name: /Mow the back lawn/ }));
    expect(onJobAction).toHaveBeenCalledWith("job-2");
    expect(screen.queryByTestId("browse-map-cluster-list")).toBeNull();
    el.remove();
  });

  it("jobs that zooming can separate: the press zooms, as before, and lists nothing", async () => {
    rpcResolver.value = [makeJob(1), makeJob(2)];
    const { el, map, zoomsBefore } = await pressCluster();
    expect(el.getAttribute("aria-label")).toBe("2 jobs in this area — zoom in to see them");
    expect(map.setRegionAnimated.mock.calls.length).toBe(zoomsBefore + 1);
    expect(screen.queryByTestId("browse-map-cluster-list")).toBeNull();
    el.remove();
  });
});

// B1/B3 (owner live-QA 2026-09-15): the list feed hides jobs the viewer has
// applied to, but the map kept their pins — so an applied job pinned the map
// and its detail dialog still offered "Apply now." The map now drops applied
// pins to match the feed and the header count.
describe("BrowseMap — viewer-local exclusions (B1/B3, and 2026-09-19)", () => {
  const exclude = (over: Partial<ViewerFeedExclusions>): ViewerFeedExclusions => ({
    ...EMPTY_VIEWER_FEED_EXCLUSIONS,
    ...over,
  });

  it("drops the pin for a job the viewer has applied to", async () => {
    // Both loaded jobs are applied → the map has nothing left to show and
    // falls to its empty state, exactly as the list feed does.
    rpcResolver.value = [makeJob(1), makeJob(2)];
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap exclusions={exclude({ appliedJobIds: new Set(["job-1", "job-2"]) })} />);

    await waitFor(() => {
      expect(screen.getByText("Nothing posted yet.")).toBeInTheDocument();
    });
  });

  it("keeps pins for jobs the viewer has NOT applied to", async () => {
    rpcResolver.value = [makeJob(1), makeJob(2)];
    const { BrowseMap } = await import("./BrowseMap");
    // Only job-1 applied → job-2's pin remains, so no empty state.
    render(<BrowseMap exclusions={exclude({ appliedJobIds: new Set(["job-1"]) })} />);

    await waitFor(() => {
      expect(screen.getByTestId("browse-map-surface")).toBeInTheDocument();
    });
    expect(screen.queryByText("Nothing posted yet.")).not.toBeInTheDocument();
  });

  // Owner, 2026-09-19: "map shows 7 jobs. list shows 4." The three missing
  // cards were dismissed ("Not interested") — a cull the feed applied and the
  // map knew nothing about, so its pins over-reported the board.
  it("drops the pin for a job the viewer DISMISSED", async () => {
    rpcResolver.value = [makeJob(1), makeJob(2)];
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap exclusions={exclude({ dismissedJobIds: new Set(["job-1", "job-2"]) })} />);

    await waitFor(() => {
      expect(screen.getByText("Nothing posted yet.")).toBeInTheDocument();
    });
  });

  it("pins ONLY saved jobs while the 'Only saved' lens is on", async () => {
    rpcResolver.value = [makeJob(1), makeJob(2)];
    const { BrowseMap } = await import("./BrowseMap");
    // Lens on, nothing saved → an empty set means zero pins, NOT "no filter".
    render(<BrowseMap exclusions={exclude({ savedOnlyJobIds: new Set() })} />);

    await waitFor(() => {
      expect(screen.getByText("Nothing posted yet.")).toBeInTheDocument();
    });
  });
});

// The map surface itself: MapKit is loaded on demand and can fail to
// authorize. That must read as a stated outage with a way forward, never as a
// blank grey box.
// NIGHT-JOBSMA5-4 (audit 10-30 night): the shaded "Busy right now" circles had no label on the map. A key says what
// they are while a circle is drawn, and is absent when no pin has a parish to shade.
// @mutate src/components/BrowseMap.tsx | {!mapKitUnusable && tilesSettled && <BusyAreasMapKey busy={busyShown} clusters={clustersShown} />} | {null}
// @mutate src/components/browseMap/useMapLayersSync.ts |       setShown(overlaysRef.current.length > 0); |       setShown(true);
// Owner 2026-11-17 (signed-in tweaks, item 2): while Apple's tiles load, a flat solid "Loading map…" veil, and no
// circles on the grey grid; both lift at the map's first framing (region-change-end) or the fallback.
// @mutate src/components/BrowseMap.tsx |   const busyShown = useBusyAreaShading(mapRef, tilesSettled, visibleJobs); |   const busyShown = useBusyAreaShading(mapRef, mapReady, visibleJobs);
// @mutate src/components/BrowseMap.tsx |             opacity: tilesSettled ? 0 : 1, |             opacity: mapReady ? 0 : 1,
// @mutate src/components/BrowseMap.tsx |             background: "hsl(var(--surface-band) / 0.96)", |             background: "hsl(var(--surface-band) / 0.55)",
describe("BrowseMap loading veil (owner 11-17)", () => {
  it("holds a solid veil and draws no circles until the map's first framing ends", async () => {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);
    await screen.findByTestId("browse-map-surface");
    await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));
    const map = mapInstances[mapInstances.length - 1] as unknown as { addOverlays: ReturnType<typeof vi.fn>; addAnnotations: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn> };
    await waitFor(() => expect(map.addAnnotations).toHaveBeenCalled());
    const veil = document.querySelector("[data-map-loading]") as HTMLElement;
    expect(veil).not.toBeNull();
    expect(veil.textContent).toContain("Loading map…");
    expect(veil.style.opacity).toBe("1");
    expect(veil.style.background).toContain("0.96");
    expect(map.addOverlays).not.toHaveBeenCalled();
    expect(screen.queryByTestId("browse-map-busy-key")).toBeNull();
    act(() => map.addEventListener.mock.calls.filter((c) => c[0] === "region-change-end").forEach((c) => (c[1] as () => void)()));
    await waitFor(() => expect(map.addOverlays).toHaveBeenCalled());
    expect(document.querySelector("[data-map-loading]")).toBeNull();
    expect(await screen.findByTestId("browse-map-busy-key")).toBeTruthy();
  });
});

describe("BrowseMap busy-area key (NIGHT-JOBSMA5-4)", () => {
  it("says what the shaded circles are while one is drawn", async () => {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);
    await screen.findByTestId("browse-map-surface");
    expect(await screen.findByTestId("browse-map-busy-key", {}, { timeout: 3000 })).toHaveTextContent("Shaded areas show where jobs are waiting");
    const map = mapInstances[mapInstances.length - 1];
    expect(map.addOverlays).toHaveBeenCalled();
  });

  // @mutate src/components/busyAreas/busyAreaOverlays.ts | busyCircleOpacity(a.total, max) * (dimmed ? BUSY_DIM_FACTOR : 1) | busyCircleOpacity(a.total, max)
  // @mutate src/components/browseMap/useMapLayersSync.ts |     map.addEventListener("region-change-end", onRegion); |     void onRegion;
  it("dims the circles once the map is zoomed in to street level, and restores them zoomed out", async () => {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);
    await screen.findByTestId("browse-map-busy-key", {}, { timeout: 3000 });
    const map = mapInstances[mapInstances.length - 1] as unknown as {
      addOverlays: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn>; region?: unknown;
    };
    const fill = () => {
      const calls = map.addOverlays.mock.calls;
      const first = (calls[calls.length - 1][0] as { options: { style: { options: { fillOpacity: number } } } }[])[0];
      return first.options.style.options.fillOpacity;
    };
    const full = fill();
    expect(full).toBeGreaterThan(0);
    const regionEnd = () => map.addEventListener.mock.calls.filter((c) => c[0] === "region-change-end").forEach((c) => (c[1] as () => void)());
    map.region = { span: { latitudeDelta: 0.05, longitudeDelta: 0.05 } };
    act(() => regionEnd());
    await waitFor(() => expect(fill()).toBeCloseTo(full * 0.3, 5));
    map.region = { span: { latitudeDelta: 1.5, longitudeDelta: 1.5 } };
    act(() => regionEnd());
    await waitFor(() => expect(fill()).toBeCloseTo(full, 5));
  });

  // V-101 (fix queue 12-03 Q4-35): a numbered cluster is explained even when nothing is shaded, and the bubble sits
  // above its point (tail tip on the point) so it no longer covers the city name drawn there.
  // @mutate src/components/BrowseMap.tsx |   const clustersShown = useClustersShown(mapRef, mapReady); |   const clustersShown = false;
  // @mutate src/components/browseMap/useMapLayersSync.ts |     const check = () => setShown(el.querySelector(".browse-map-cluster") !== null); |     const check = () => setShown(false);
  // @mutate src/components/BrowseMap.tsx | { calloutEnabled: false, anchorOffset }); | { calloutEnabled: false });
  it("V-101: a cluster on a map with no shading still gets the key, and the bubble is lifted off its point", async () => {
    rpcResolver.value = [makeJob(1, { parish: null }), makeJob(2, { parish: null })];
    // jsdom ships no DOMPoint; the cluster's anchor offset is the thing under test.
    const g = globalThis as { DOMPoint?: unknown };
    const hadDOMPoint = g.DOMPoint;
    if (typeof g.DOMPoint !== "function") g.DOMPoint = class { constructor(public x: number, public y: number) {} };
    try {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);
    await screen.findByTestId("browse-map-surface");
    await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));
    const map = mapInstances[mapInstances.length - 1] as unknown as (typeof mapInstances)[number] & {
      addEventListener: ReturnType<typeof vi.fn>; element: HTMLElement; annotationForCluster?: (c: unknown) => { factory: () => HTMLElement; options?: { anchorOffset?: { y: number } } };
    };
    await waitFor(() => expect(map.addAnnotations).toHaveBeenCalled());
    // The map's first framing ends, so the tiles count as settled and a key could show.
    act(() => map.addEventListener.mock.calls.filter((c) => c[0] === "region-change-end").forEach((c) => (c[1] as () => void)()));
    expect(screen.queryByTestId("browse-map-busy-key")).toBeNull();
    const calls = map.addAnnotations.mock.calls;
    const pins = calls[calls.length - 1]?.[0] as Array<{ coordinate: unknown; options?: { data?: unknown } }>;
    const cluster = map.annotationForCluster!({ coordinate: pins[0].coordinate, memberAnnotations: pins.map((a) => ({ coordinate: a.coordinate, data: a.options?.data })) });
    // A cluster of two jobs: a 36 px bubble plus its 10 px tail, so the tail tip lands on the point.
    expect(cluster.options?.anchorOffset?.y).toBe(-28);
    const bubble = cluster.factory();
    act(() => { map.element.appendChild(bubble); });
    expect(await screen.findByTestId("browse-map-busy-key")).toHaveTextContent("A number means a few jobs close together.");
    const key = screen.getByTestId("browse-map-busy-key");
    expect(key).not.toHaveTextContent("Shaded");
    act(() => { bubble.remove(); });
    // The key that was drawn leaves (waiting on THAT node, so the wait cannot pass on a first paint).
    await waitFor(() => expect(key.isConnected).toBe(false));
    expect(screen.queryByTestId("browse-map-busy-key")).toBeNull();
    } finally {
      g.DOMPoint = hadDOMPoint;
    }
  });

  it("shows no key when no pin has a parish (nothing is shaded)", async () => {
    rpcResolver.value = [makeJob(1, { parish: null }), makeJob(2, { parish: null })];
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);
    await screen.findByTestId("browse-map-surface");
    await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));
    const map = mapInstances[mapInstances.length - 1];
    await waitFor(() => expect(map.addAnnotations).toHaveBeenCalled());
    expect(screen.queryByTestId("browse-map-busy-key")).toBeNull();
  });
});

describe("BrowseMap MapKit availability", () => {
  it("mounts a map surface and a my-location control when MapKit is ready", async () => {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    expect(await screen.findByTestId("browse-map-surface")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("browse-map-my-location")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("browse-map-unavailable")).not.toBeInTheDocument();
  });

  it("says so plainly when MapKit cannot authorize", async () => {
    vi.resetModules();
    vi.doMock("@/hooks/useMapKitJs", () => ({
      useMapKitJs: () => "missing-token",
      useMapKitTokenSource: () => "none",
    }));
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    const panel = await screen.findByTestId("browse-map-unavailable");
    expect(panel).toHaveTextContent("The map isn't available right now.");
    expect(panel).toHaveTextContent("Every open job is still on the list.");
    expect(panel).not.toHaveTextContent("switch to the list view");
    vi.doUnmock("@/hooks/useMapKitJs");
    vi.resetModules();
  });
});

// VN-11 (owner decision, 2026-09-14): the crosshair button used to fly back to
// the statewide Louisiana frame while wearing the universal "where am I" glyph.
// It now centres on the user — and when it can't, it says so instead of moving
// the camera somewhere the user didn't ask for without explanation.
describe("BrowseMap my-location button", () => {
  // The availability block above ends with `vi.doUnmock("@/hooks/useMapKitJs")`,
  // which drops the file-level `vi.mock` for that path too — so without this,
  // every test after it gets the REAL hook, no token, and a map that never
  // becomes ready. Re-assert the stub rather than depending on describe order.
  beforeEach(() => {
    vi.doMock("@/hooks/useMapKitJs", () => ({
      useMapKitJs: () => "ready",
      useMapKitTokenSource: () => "server",
    }));
    vi.resetModules();
  });

  it("is labelled for what it does", async () => {
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    const btn = await screen.findByTestId("browse-map-my-location");
    expect(btn).toHaveAccessibleName("Show my location");
  });

  it("centres the camera on the user's position when one is available", async () => {
    geoState.value = { status: "ready", lat: 30.45, lng: -91.15, source: "device", approximate: false };
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    const btn = await screen.findByTestId("browse-map-my-location");
    const map = mapInstances[mapInstances.length - 1];
    map.setRegionAnimated.mockClear();
    fireEvent.click(btn);

    await waitFor(() => expect(map.setRegionAnimated).toHaveBeenCalled());
    const calls = map.setRegionAnimated.mock.calls;
    const region = calls[calls.length - 1]?.[0];
    expect(region.center.latitude).toBeCloseTo(30.45, 5);
    expect(region.center.longitude).toBeCloseTo(-91.15, 5);
    // A device fix is framed tight; only a centroid gets the parish-wide span.
    expect(region.span.latitudeDelta).toBeLessThan(0.2);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("frames an APPROXIMATE position wider than a device fix", async () => {
    geoState.value = { status: "ready", lat: 30.45, lng: -91.15, source: "zip", approximate: true };
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    const btn = await screen.findByTestId("browse-map-my-location");
    const map = mapInstances[mapInstances.length - 1];
    map.setRegionAnimated.mockClear();
    fireEvent.click(btn);

    // Waits for the LAST framing to be the wide one, not for the first call:
    // under load an earlier 0.06 framing could be the only call when the
    // first-call wait resolved (land run 2026-10-06, "expected 0.06 to be
    // greater than 0.2"; the file passed alone). A device-fix-sized frame
    // still never passes.
    await waitFor(() => {
      const calls = map.setRegionAnimated.mock.calls;
      expect(calls[calls.length - 1]?.[0]?.span.latitudeDelta).toBeGreaterThan(0.2);
    });
  });

  it("falls back to the Louisiana view and says why when location is refused", async () => {
    geoState.value = { status: "error", message: "Location access is off. Turn it on in Settings to use your location." };
    const { BrowseMap } = await import("./BrowseMap");
    render(<BrowseMap />);

    const btn = await screen.findByTestId("browse-map-my-location");
    const map = mapInstances[mapInstances.length - 1];
    map.setRegionAnimated.mockClear();
    fireEvent.click(btn);

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Location access is off. Turn it on in Settings to use your location."));
    const calls = map.setRegionAnimated.mock.calls;
    const region = calls[calls.length - 1]?.[0];
    // The statewide frame — a span of degrees, not the tenth-of-a-degree box a
    // real fix gets.
    expect(region.span.latitudeDelta).toBeGreaterThan(1);
  });
});

// The pin popup and the browse JobCard describe the same job — literally so
// now: the map's callout renders the SAME `<JobCard>` component the feed
// does, fed through `mapJobToEnrichedJob` (owner: "its not a shared
// component its the same page the both use it"). These tests exercise that
// adapter + JobCard exactly as BrowseMap wires them, standing in for the
// detached-root render MapKit's callout delegate performs.
describe("BrowseMap pin popup — reuses JobCard via mapJobToEnrichedJob", () => {
  const renderPopup = (job: Record<string, unknown>, props: { effectiveFee?: number } = {}) =>
    render(
      <JobCard
        job={mapJobToEnrichedJob(job as unknown as MapJob)}
        effectiveFee={props.effectiveFee ?? 0}
        guestPricing={props.effectiveFee === undefined}
        onApply={vi.fn()}
        onReport={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

  /** JobPrice splits the "$" and the amount across sibling nodes, so a plain
   *  text match never finds either half — assert against the rendered
   *  container's full text content instead. */
  const hasText = (container: HTMLElement, text: string) =>
    container.textContent?.includes(text) ?? false;

  it("shows the city, date and start time the quiet row shows", async () => {
    renderPopup(
      makeJob(1, {
        title: "Haul two loads to the dump",
        category: "moving",
        location: "Lake Charles, LA",
        date_needed: "2099-09-19",
        start_time: "08:30:00",
      }),
    );

    expect(await screen.findByText("Haul two loads to the dump")).toBeInTheDocument();
    // Quiet list (owner 2026-12-21): the row's one grey line is town, day and time; no category.
    const meta = document.querySelector("[data-job-row-meta]")!;
    expect(meta.textContent).toContain("Lake Charles");
    expect(meta.textContent).toMatch(/Sep 19/);
    expect(meta.textContent).toContain("8:30 AM");
    // Tapping the reused card opens the job — no separate Apply button.
    expect(screen.getByRole("button", { name: /Haul two loads to the dump/ })).toBeInTheDocument();
  });

  it("prints the helper's NET take-home when a fee is supplied, like the card", async () => {
    const { container } = renderPopup(makeJob(1, { budget: 110 }), { effectiveFee: 12 });

    // $110 gross − 12% = $96.80, floored to $96 — exactly what JobPrice renders
    // in the feed for the same job.
    await waitFor(() => expect(hasText(container, "96")).toBe(true));
    expect(hasText(container, "110")).toBe(false);
  });

  it("falls back to the gross budget when no fee is supplied", async () => {
    const { container } = renderPopup(makeJob(1, { budget: 110 }));

    await waitFor(() => expect(hasText(container, "110")).toBe(true));
  });

  it("degrades to the parish when the RPC predates the card-fields migration", async () => {
    // The old nine-column row: the new keys are ABSENT, not null.
    renderPopup({
      id: "job-legacy",
      title: "Job legacy",
      category: "cleaning",
      budget: 50,
      is_urgent: false,
      latitude: 30.0,
      longitude: -91.0,
      parish: "Calcasieu",
      created_at: new Date().toISOString(),
    });

    expect(await screen.findByText(/Calcasieu/)).toBeInTheDocument();
  });

  it('renders "Flexible" when the job has no date or start time', async () => {
    renderPopup(makeJob(1, { date_needed: null, start_time: null }));

    expect(await screen.findByText("Flexible")).toBeInTheDocument();
  });

  it("shows the urgent bonus the card shows", async () => {
    renderPopup(makeJob(1, { is_urgent: true, urgent_fee: 12 }));

    expect(await screen.findByText("Urgent")).toBeInTheDocument();
  });
});

// B1/B3 + 2026-09-19: the map's viewer-local cull. Drop it and applied,
// dismissed and not-saved jobs pin the board again while the list hides them —
// "map shows 7 jobs. list shows 4."
// @mutate src/components/BrowseMap.tsx | return filtered.filter((j) => !isJobExcludedForViewer(j, exclusions)); | return filtered;

// NIGHT-JOBSMA5-3 (audit 10-30 night): at 375 Apple's "Maps" logo and "Legal" link sat under the dock. MapKit's own
// padding lifts them (measured 10-31, B37: padding bottom 112 moved both up by exactly 112 CSS px; shots in
// ~/.lh-shots/b37-1031/map/), and it frames every region inside the padded area, so the fit must not inset the band
// a second time.
// @mutate src/components/browseMap/useMapLayersSync.ts |       map.padding = new mk.Padding!(MAP_EDGE_PAD_PX, MAP_EDGE_PAD_PX, band, MAP_EDGE_PAD_PX); |       map.padding = new mk.Padding!(MAP_EDGE_PAD_PX, MAP_EDGE_PAD_PX, 0, MAP_EDGE_PAD_PX);
// @mutate src/components/browseMap/useMapLayersSync.ts |     const band = padded.current ? 0 : clearanceProbeRef.current?.offsetHeight ?? 0; |     const band = clearanceProbeRef.current?.offsetHeight ?? 0;
describe("BrowseMap keeps Apple's logo and Legal above the dock (NIGHT-JOBSMA5-3)", () => {
  it("pads the map by the dock band once, and the fit does not inset it again", async () => {
    class Padding {
      constructor(public top: number, public right: number, public bottom: number, public left: number) {}
    }
    (window as unknown as { mapkit: Record<string, unknown> }).mapkit.Padding = Padding;
    const offset = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(112);
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    try {
      rpcResolver.value = [makeJob(1), makeJob(40)];
      const { BrowseMap } = await import("./BrowseMap");
      render(<BrowseMap />);
      await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));
      const map = mapInstances[mapInstances.length - 1] as unknown as { padding?: Padding; setRegionAnimated: ReturnType<typeof vi.fn> };
      await waitFor(() => expect(map.padding).toBeInstanceOf(Padding));
      expect([map.padding!.top, map.padding!.right, map.padding!.bottom, map.padding!.left]).toEqual([48, 48, 112, 48]); // V-101 (Q4-35) added the 48 px edge pad on the other three sides

      // The same two pins framed with no inset, and with the 112 px band inset by hand (the old way).
      const { fitToPins } = await import("./browseMap/MapLayers");
      const { busyAreaCircles, busyAreas } = await import("@/lib/busyAreas");
      const pins = [makeJob(1), makeJob(40)];
      const mk = (window as unknown as { mapkit: Parameters<typeof fitToPins>[0] }).mapkit;
      const framed = (inset: number) => {
        const fake = { element: { clientHeight: 600 }, setRegionAnimated: vi.fn() };
        fitToPins(mk, fake as unknown as Parameters<typeof fitToPins>[1], pins, false, inset, busyAreaCircles(busyAreas(pins as never, []).areas));
        return (fake.setRegionAnimated.mock.calls[0][0] as { span: { latitudeDelta: number } }).span.latitudeDelta;
      };
      expect(framed(112)).toBeGreaterThan(framed(0)); // the inset is real, so the check below can fail
      await waitFor(() => {
        const calls = map.setRegionAnimated.mock.calls;
        const spans = calls.map((c) => (c[0] as { span: { latitudeDelta: number } }).span.latitudeDelta);
        expect(spans).toContain(framed(0));
        expect(spans).not.toContain(framed(112));
      });
    } finally {
      offset.mockRestore();
      client.mockRestore();
    }
  });
});

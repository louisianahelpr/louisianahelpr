/**
 * DBR-02 (audit 2026-12-27): 268 of 269 items shared one rough point (on purpose: the seller's address stays private), and
 * their map bubble only zoomed. It lists its items now; a bubble that can spread still zooms.
 * DBR-06: a long title no longer pushes a Wanted card off the phone. DBR-17: "Give" fits the round button.
 *
 * @mutate src/components/declutter/DeclutterMap.tsx |             if (clusterCannotSplit(coords)) { |             if (false) {
 * @mutate src/components/declutter/DeclutterWantedViews.tsx | <ul className="grid grid-cols-[minmax(0,1fr)] items-start | <ul className="grid items-start
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const m = vi.hoisted(() => ({ map: null as null | { annotationForCluster?: (c: unknown) => { el: HTMLElement } }, zoomed: vi.fn() }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "ready" }));
vi.mock("@/components/browseMap/MapLayers", () => ({ fitToPins: vi.fn(), laRegion: () => ({}) }));
vi.mock("@/components/browseMap/useMapLayersSync", () => ({ useMapFollowsTheme: () => undefined }));
vi.mock("@/components/browseMap/mapkitRuntime", () => ({
  colorSchemeFor: () => "light", regionFromBounds: () => ({}),
  getMapKit: () => ({
    Map: class { element = document.createElement("div"); addEventListener() { /* no camera here */ } removeEventListener() { /* no camera here */ } constructor() { m.map = this as never; } addAnnotations() { /* drawn by MapKit */ } removeAnnotations() { /* drawn by MapKit */ } setRegionAnimated = m.zoomed; },
    Annotation: class { el: HTMLElement; constructor(public coordinate: unknown, make: () => HTMLElement, o: { data?: unknown }) { this.el = make(); Object.assign(this, o); } },
    Coordinate: class { constructor(public latitude: number, public longitude: number) { /* a point */ } },
  }),
}));
import DeclutterMap from "@/components/declutter/DeclutterMap";
import { MAP_LIST_PAGE } from "@/components/declutter/DeclutterMapList";
import { enDeclutter } from "@/lib/i18n/enDeclutter";

const rows = Array.from({ length: 30 }, (_, n) => ({ miles: 9, item: { id: `i${n}`, title: `Lamp ${n}`, category: "home_decor", area_label: "New Iberia", current_price_cents: 1000 } }));
const member = (id: string, latitude: number) => ({ coordinate: { latitude, longitude: -91.97 }, data: { itemId: id } });
const press = (members: unknown[]) => act(async () => { m.map!.annotationForCluster!({ coordinate: {}, memberAnnotations: members }).el.click(); });
afterEach(() => { cleanup(); m.zoomed.mockReset(); });

describe("the map's bubble", () => {
  it("lists the items that share one spot, a page at a time, each a link; Close and Back put the map back", async () => {
    render(<MemoryRouter><DeclutterMap rows={rows as never} pins={new Map(rows.map((r) => [r.item.id, { lat: 30, lng: -91.97 }])) as never} pinsLoading={false} pinsError={false} onRetry={() => undefined} cover={new Map()} approximate={false} /></MemoryRouter>);
    await press(rows.map((r) => member(r.item.id, 30)));
    expect(m.zoomed).not.toHaveBeenCalled();
    expect(screen.getByText("30 items in this area")).toBeInTheDocument();
    const links = () => [...document.querySelectorAll('[data-map-list] a[href^="/declutter/item/"]')];
    expect(links()).toHaveLength(MAP_LIST_PAGE);
    fireEvent.click(document.querySelector("[data-map-list-more]")!);
    expect(links()).toHaveLength(30);
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); }); // the phone's Back
    expect(document.querySelector("[data-map-list]")).toBeNull();
    await press([member("i0", 30), member("i1", 30.4)]);
    expect(m.zoomed).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-map-list]")).toBeNull();
  });
});

it("DBR-06, DBR-17: the Wanted list cannot be pushed wider than the phone, and the round button's word fits", () => {
  const src = readFileSync("src/components/declutter/DeclutterWantedViews.tsx", "utf8");
  expect(src).toContain('<ul className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-2 xl:grid-cols-3" data-wanted-mine-list="">');
  expect(enDeclutter["decl.fv.giveAwayFab"].length).toBeLessThanOrEqual(5);
});

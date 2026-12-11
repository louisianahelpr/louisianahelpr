/**
 * FTU-0850 (DEC-310, owner yes Fri Dec 11 2026): a seller whose house the map can't find posts from anywhere; they
 * confirm the spot from home before the first pickup. Until then the buyer gets no map point, Helpr delivery isn't
 * priced and the pickup can't be marked ready. The database side runs for real in
 * src/test/pglite/declutterRoughPickupSpot.pglite.mjs (3x; NEW_MIGRATION=skip and eight planted defects red).
 *
 * @mutate src/components/declutter/useExactAddressPoint.ts |         if (await markRoughPickupPoint(found.lat, found.lng)) { |         if (true) {
 * @mutate src/components/declutter/useExactAddressPoint.ts |     if (opts?.forPickup && rough.current?.address === address) return { ...rough.current, approximate: true }; |
 * @mutate src/components/declutter/AddressNeedsExactSpot.tsx | t(saving ? "dsl.exactSpot.saveNow" : "dsl.exactSpot.postNow") | t("dsl.exactSpot.whoSees")
 * @mutate src/components/declutter/ConfirmPickupSpot.tsx |   if (!spot) return null; |   if (!spot \|\| orderId) return null;
 * @mutate src/components/declutter/DeclutterPorchPlaces.tsx |   return useUnconfirmedSpot({ orderId }) ? null : <>{children}</>; |   return <>{children}</>;
 * @mutate src/components/declutter/DeclutterPickupDayCard.tsx |     const unconfirmed = !!r?.pickup_address && (r.pickup_lat == null \|\| r.pickup_lng == null); |     const unconfirmed = false;
 * @mutate src/components/declutter/useSellFlowState.ts | place.locate(form.pickupAddress, { forPickup: true }) | place.locate(form.pickupAddress)
 * @mutate src/lib/declutter/sellerSetupSave.ts | locate(address, { forPickup: true }) | locate(address)
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql |   IF v_side = 'seller' AND EXISTS (SELECT 1 FROM public.declutter_order_rough_spots(o.id)) THEN |   IF false THEN
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql |   PERFORM public.declutter_refuse_rough_delivery(v_uid, p_seller_id, NULL); |
 */
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  lookUp: vi.fn(),
  position: vi.fn(),
  rpc: vi.fn(),
  spots: [] as { address: string; order_ids: string[] }[],
  point: { pickup_lat: null as number | null, pickup_lng: null as number | null },
}));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: h.lookUp }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: h.position }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async (id: string) => ({ order_id: id, set_out_at: null }),
  onMyWay: async () => "on_way",
  fetchItemAddress: async () => ({ pickup_address: "12 Bayou Rd", ...h.point }),
}));

import { AddressNeedsExactSpot } from "@/components/declutter/AddressNeedsExactSpot";
import { ConfirmPickupSpot } from "@/components/declutter/ConfirmPickupSpot";
import { AfterSpotConfirmed } from "@/components/declutter/DeclutterPorchPlaces";
import { PickupDayCard } from "@/components/declutter/DeclutterPickupDayCard";
import { useExactAddressPoint } from "@/components/declutter/useExactAddressPoint";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { esPorchPlaces } from "@/lib/i18n/esPorchPlaces";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { newestFunction } from "@/test/helpers/parityReaders";

const TYPED = "12 Bayou Rd, Exampleville, LA 70000";
const AREA = { status: "approximate", lat: 30.5, lng: -92.1, precision: "town" };
const calls = (name: string) => h.rpc.mock.calls.filter((c) => c[0] === name);
const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  h.spots = [{ address: TYPED, order_ids: ["o1"] }];
  h.point = { pickup_lat: null, pickup_lng: null };
  h.lookUp.mockReset().mockResolvedValue(AREA);
  h.position.mockReset().mockResolvedValue({ lat: 30.56, lng: -92.15 });
  h.rpc.mockReset().mockImplementation(async (name: string) => {
    if (name === "declutter_my_unconfirmed_spots") return { data: h.spots, error: null };
    if (name === "declutter_confirm_pickup_spot") h.spots = [];
    return { data: null, error: null };
  });
});
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("FTU-0850: posting when the map can't find the house", () => {
  it("FTU-0850: Post goes on with the area's point, marked on the server first, and looks it up once", async () => {
    const { result } = renderHook(() => useExactAddressPoint());
    await act(async () => {
      expect(await result.current.locate(TYPED, { forPickup: true })).toEqual({ lat: 30.5, lng: -92.1, address: TYPED, approximate: true });
    });
    expect(calls("declutter_mark_rough_pickup_point")).toEqual([["declutter_mark_rough_pickup_point", { p_lat: 30.5, p_lng: -92.1 }]]);
    await act(async () => { await result.current.locate(TYPED, { forPickup: true }); });
    expect(h.lookUp).toHaveBeenCalledTimes(1);
    // Never kept as the address's real point.
    expect(result.current.point).toBeNull();
    expect(result.current.inexact?.address).toBe(TYPED);
  });

  it("FTU-0850: a rough point the server can't mark is never posted, and any other lookup still refuses it", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.declutter_mark_rough_pickup_point" } });
    const { result } = renderHook(() => useExactAddressPoint());
    await act(async () => { await expect(result.current.locate(TYPED, { forPickup: true })).rejects.toThrow("address_not_exact"); });
    h.rpc.mockClear();
    await act(async () => { await expect(result.current.locate(TYPED)).rejects.toThrow("address_not_exact"); });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("FTU-0850: the note at posting says the owner's sentence, in both languages", async () => {
    const note = (saving = false) => wrap(<AddressNeedsExactSpot typedAddress={TYPED} inexact={{ address: TYPED }} locating={false} shareMyLocation={async () => null} saving={saving} />);
    note();
    expect(screen.getByText("You can post now. Before your first pickup we'll ask you to confirm the spot from home.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/come back to this when you're home/);
    cleanup();
    note(true);
    expect(screen.getByText(/^You can save it now\./)).toBeInTheDocument();
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    note();
    expect(screen.getByText(esDeclSell["dsl.exactSpot.postNow"])).toBeInTheDocument();
  });

  it("FTU-0850: every place that saves a pickup address asks for it that way", () => {
    const sites: [string, string][] = [
      ["src/components/declutter/useSellFlowState.ts", "place.locate(form.pickupAddress, { forPickup: true })"],
      ["src/components/declutter/DeclutterBunchView.tsx", "place.locate(pickupAddress, { forPickup: true })"],
      ["src/components/declutter/SellPorchPlaces.tsx", "place.locate(address, { forPickup: true })"],
      ["src/lib/declutter/sellerSetupSave.ts", "locate(address, { forPickup: true })"],
    ];
    for (const [file, call] of sites) expect(blankComments(readFileSync(file, "utf8")), file).toContain(call);
    expect(sites.length).toBe(4);
    // A public meeting spot is a pin buyers drive to: never rough.
    expect(readFileSync("src/components/declutter/SellMeetupSpots.tsx", "utf8")).not.toContain("forPickup");
  });
});

describe("FTU-0850: confirming before the first pickup", () => {
  it("FTU-0850: the sale card asks, takes the seller's position, and says it is done", async () => {
    wrap(<ConfirmPickupSpot orderId="o1" />);
    expect(await screen.findByText("Confirm your pickup spot")).toBeInTheDocument();
    expect(document.body.textContent).toContain(TYPED);
    fireEvent.click(screen.getByRole("button", { name: "I'm at this address, use my location" }));
    expect(await screen.findByText("Got it. Your pickup spot is confirmed.")).toBeInTheDocument();
    expect(calls("declutter_confirm_pickup_spot")).toEqual([["declutter_confirm_pickup_spot", { p_address: TYPED, p_lat: 30.56, p_lng: -92.15 }]]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("FTU-0850: too far away or location off is said on the card, and the button stays", async () => {
    h.rpc.mockImplementation(async (name: string) => (name === "declutter_my_unconfirmed_spots"
      ? { data: h.spots, error: null } : { data: null, error: { code: "22023", message: "spot_far_from_address" } }));
    wrap(<ConfirmPickupSpot orderId="o1" />);
    fireEvent.click(await screen.findByRole("button", { name: /I'm at this address/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You look far from this address. Try again when you're there.");
    expect(screen.getByRole("button", { name: /I'm at this address/ })).toBeEnabled();
    h.position.mockRejectedValue(new Error("location_required"));
    fireEvent.click(screen.getByRole("button", { name: /I'm at this address/ }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Turn on location/));
  });

  it("FTU-0850: another sale asks nothing, and a saved place asks however its address is spaced", async () => {
    wrap(<><ConfirmPickupSpot orderId="o2" /><ConfirmPickupSpot address={` ${TYPED.toUpperCase().replace("BAYOU", " BAYOU")} `} quiet /></>);
    await screen.findByText("Confirm your pickup spot");
    expect(screen.getAllByText("Confirm your pickup spot")).toHaveLength(1);
  });

  it("FTU-0850: the porch photo step waits for the spot", async () => {
    wrap(<><AfterSpotConfirmed orderId="o1"><p>photo one</p></AfterSpotConfirmed><AfterSpotConfirmed orderId="o2"><p>photo two</p></AfterSpotConfirmed></>);
    await waitFor(() => expect(screen.queryByText("photo one")).toBeNull());
    expect(screen.getByText("photo two")).toBeInTheDocument();
    const view = blankComments(readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8"));
    expect(view).toMatch(/<AfterSpotConfirmed orderId=\{order\.orderId\}><PorchPanel /);
  });

  it("FTU-0850: the card and the reminder read in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<ConfirmPickupSpot orderId="o1" />);
    expect(await screen.findByText(esPorchPlaces["ppk.spot.head"])).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Confirm your|The map|I'm at/);
    const sql = readFileSync(`supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql`, "utf8");
    const body = /format\('(The map couldn''t find your house[^\n]*)',\n/.exec(sql)?.[1].replace(/''/g, "'").replace("%s", '"Oak chair"') ?? "";
    expect(noticeInSpanish(body)).toContain('un comprador viene por "Oak chair"');
    expect(noticeInSpanish("Confirm your pickup spot")).toBe("Confirme su lugar de recogida");
  });
});

describe("FTU-0850: until it is confirmed", () => {
  const today = () => { const d = new Date(); d.setHours(14, 0, 0, 0); return d.toISOString(); };
  const card = () => wrap(<PickupDayCard orders={[{ orderId: "o1", handover: "pickup_home", status: "paid", lines: [{ item_id: "i1", item_title: "Chair" }] }]}
    bookings={[{ order_id: "o1", slot_start: today(), slot_end: today(), porch_mode: null, porch_until: null }]} />);

  it("FTU-0850: the buyer gets the address, why there is no map yet, and no Directions", async () => {
    card();
    expect(await screen.findByText(/has to confirm the exact spot/)).toBeInTheDocument();
    expect(screen.getByText("12 Bayou Rd")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("FTU-0850: once confirmed, Directions go to the point, not to a search of an address the map can't find", async () => {
    h.point = { pickup_lat: 30.56, pickup_lng: -92.15 };
    card();
    expect((await screen.findByRole("link", { name: "Directions" })).getAttribute("href")).toBe("https://maps.apple.com/?ll=30.56,-92.15&q=12%20Bayou%20Rd");
    expect(screen.queryByText(/confirm the exact spot/)).toBeNull();
  });

  it("FTU-0850: the server holds the point, the delivery price and the ready step back", () => {
    const body = (n: string) => blankSqlComments(newestFunction(n).body);
    expect(body("declutter_order_place")).toContain("(v_side = 'seller' OR k.lat IS NULL) THEN pp.lat::numeric");
    expect(body("declutter_item_address")).toMatch(/declutter_rough_pickup_points/);
    expect(body("declutter_delivery_quote")).toContain("declutter_refuse_rough_delivery(v_uid, p_seller_id, NULL)");
    for (const n of ["declutter_porch_photo", "declutter_seller_picked_up"]) expect(body(n), n).toContain("pickup_spot_needed");
    const photo = body("declutter_porch_photo");
    expect(photo).toContain("IF v_side = 'seller' AND EXISTS (SELECT 1 FROM public.declutter_order_rough_spots(o.id)) THEN");
    // Payouts and holds: nothing here touches them.
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql", "utf8"));
    expect(sql).not.toMatch(/FUNCTION public\.declutter_(complete_handover|delivery_compute|start_checkout|close_paid_order)\(/);
  });
});

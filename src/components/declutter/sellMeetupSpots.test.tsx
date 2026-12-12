/**
 * B110 (owner 11-01 1:00 PM): the seller's own meet spots in Declutter settings (20261101194608). A police safe spot
 * is a one-tap suggestion that fills the form with its name, address and point; Save sends the point and the days and
 * times; Cancel sits left of the primary Save (app-wide rule, owner 11-01); a saved spot can be removed. At checkout a
 * seller spot reads "Seller's spot · public place" (A3-52: never "checked"), and its own days and times drive the meetup time chips.
 *
 * @mutate src/components/declutter/SellMeetupSpots.tsx |       const point = d.point && d.point.address.trim() === address ? d.point : await place.locate(address); |       const point = await place.locate(address);
 * @mutate src/components/declutter/SellMeetupSpots.tsx |       return saveMyMeetupSpot({ id: null, name: d.name.trim(), address, area: d.area.trim(), lat: point.lat, lng: point.lng, windows: d.windows }); |       return saveMyMeetupSpot({ id: null, name: d.name.trim(), address, area: d.area.trim(), lat: point.lat, lng: point.lng, windows: null });
 * @mutate src/components/declutter/SellMeetupSpots.tsx |   if (q.data === MEETUP_SPOTS_NOT_DEPLOYED) return null; |
 * @mutate src/components/declutter/SellMeetupSpots.tsx | disabled={remove.isPending} onClick={() => setAsking(true)} | disabled={remove.isPending} onClick={() => remove.mutate()}
 * @mutate src/components/declutter/DeclutterMeetup.tsx |     default: return wordInLang("decl.mk.seller", "Seller's spot · public place"); |     default: return wordInLang("decl.mk.other", "Public place · Louisiana Helpr checked");
 * @mutate src/components/declutter/handoverCopy.ts |   meetup: "Meet at a public place: the seller's own spot, or a police safe exchange spot Louisiana Helpr checked. No home address is shared.", |   meetup: "Meet at a public place Louisiana Helpr checked, like a police safe exchange spot. No address is shared.",
 * @mutate src/components/declutter/DeclutterMeetup.tsx | {spots.every((s) => s.kind !== "seller") | {true
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | porchPlaces.places.find((p) => p.chosen)?.windows : spotHours.data; | porchPlaces.places.find((p) => p.chosen)?.windows : null;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ rpc: vi.fn(), lookup: vi.fn() }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: h.lookup }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

import { SellMeetupSpots } from "./SellMeetupSpots";
import { HANDOVER_WORDS } from "./handoverCopy";
import { MeetupSpotPicker } from "./DeclutterMeetup";

const SPOT = { id: "m1", name: "Walmart parking lot", address: "1205 E Admiral Doyle Dr, New Iberia, LA", area: "New Iberia", lat: 30.0, lng: -91.8,
  windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }] };
const POLICE = { id: "p1", name: "Iberia Sheriff Safe Zone", address: "300 Iberia St, New Iberia, LA", area: "New Iberia", lat: 30.01, lng: -91.81 };
const state = { mine: [] as unknown[], missing: false };

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  state.mine = [];
  state.missing = false;
  h.rpc.mockReset();
  h.rpc.mockImplementation(async (fn: string) => {
    if (fn === "declutter_my_meetup_spots") {
      return state.missing ? { data: null, error: { code: "PGRST202", message: "Could not find the function public.declutter_my_meetup_spots" } } : { data: state.mine, error: null };
    }
    if (fn === "declutter_meetup_spot_suggestions") return { data: [POLICE], error: null };
    if (fn === "declutter_save_my_meetup_spot") return { data: "new-id", error: null };
    if (fn === "declutter_remove_my_meetup_spot") return { data: true, error: null };
    return { data: null, error: null };
  });
});

describe("SellMeetupSpots", () => {
  it("lists the seller's spots with their days and times; Remove switches one off", async () => {
    state.mine = [SPOT];
    wrap(<SellMeetupSpots />);
    expect(await screen.findByText("Walmart parking lot")).toBeInTheDocument();
    expect(screen.getByText(SPOT.address)).toBeInTheDocument();
    // Q2570 (audit 1102a): the way is named as its tile names it (Safe meeting spot), never a third name "Meet up".
    // @mutate src/lib/i18n/enListingParts.ts | Buyers choosing a safe meeting spot pick one and a time. | Buyers choosing Meet up pick one and a time.
    const intro = screen.getByTestId("sell-meetup-spots").textContent ?? "";
    expect(intro).toContain("Buyers choosing a safe meeting spot pick one and a time.");
    expect(intro).not.toMatch(/Meet up/);
    fireEvent.click(screen.getByRole("button", { name: "Remove Walmart parking lot" }));
    // FTUD-339: the bin asks first; nothing is removed until "Remove spot".
    expect(await screen.findByText("Remove Walmart parking lot?")).toBeInTheDocument();
    expect(h.rpc.mock.calls.some((c) => c[0] === "declutter_remove_my_meetup_spot")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove spot" }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("declutter_remove_my_meetup_spot", { p_id: "m1" }));
  });

  it("FTUD-339: Keep it closes the question and the spot stays", async () => {
    state.mine = [SPOT];
    wrap(<SellMeetupSpots />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Walmart parking lot" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
    expect(screen.queryByText("Remove Walmart parking lot?")).toBeNull();
    expect(screen.getByText("Walmart parking lot")).toBeInTheDocument();
    expect(h.rpc.mock.calls.some((c) => c[0] === "declutter_remove_my_meetup_spot")).toBe(false);
  });

  it("a police spot suggestion fills the form; Save sends its point and the days and times; Cancel sits left of Save", async () => {
    wrap(<SellMeetupSpots />);
    fireEvent.click(await screen.findByRole("button", { name: "Add Iberia Sheriff Safe Zone" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Iberia Sheriff Safe Zone");
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const save = screen.getByRole("button", { name: "Save spot" });
    expect(cancel.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(save);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("declutter_save_my_meetup_spot", expect.objectContaining({
      p_id: null, p_name: "Iberia Sheriff Safe Zone", p_address: POLICE.address, p_area: "New Iberia", p_lat: POLICE.lat, p_lng: POLICE.lng,
      p_windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }],
    })));
    expect(h.lookup).not.toHaveBeenCalled();
  });

  it("stays hidden until the server has the meet spots (PGRST202)", async () => {
    state.missing = true;
    const { container } = wrap(<SellMeetupSpots />);
    await waitFor(() => expect(h.rpc.mock.calls.some((c) => c[0] === "declutter_my_meetup_spots")).toBe(true));
    // The read has answered (above); let its rejection settle, then the section must still be absent.
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector("[data-testid=sell-meetup-spots]")).toBeNull();
  });
});

describe("checkout: a seller's spot", () => {
  it("reads as the seller's spot, never 'checked', and its own days and times drive the meetup chips (A3-52)", () => {
    const { container, unmount } = wrap(<MeetupSpotPicker sellerId="s1" spots={[{ id: "m1", name: "Walmart parking lot", address: SPOT.address, parish: "New Iberia", kind: "seller", note: null, miles: 3, chosen: true },
      { id: "p1", name: "Police Dept", address: "731 Jefferson St", parish: "Lafayette", kind: "police", note: null, miles: 1, chosen: false }]} onChosen={() => {}} />);
    expect(screen.getByText(/Seller's spot · public place · 1205 E Admiral/)).toBeInTheDocument();
    expect(screen.getByText(/Police safe exchange spot · Louisiana Helpr checked · 731 Jefferson/)).toBeInTheDocument();
    expect(screen.getByText("Public places to meet. Nobody's home address is shared.")).toBeInTheDocument();
    // "checked" is said only of the curated spot, never of the seller's own.
    expect(container.textContent!.match(/checked/g)?.length).toBe(1);
    expect(HANDOVER_WORDS.meetup).not.toMatch(/public place Louisiana Helpr checked/);
    unmount();
    const src = readFileSync("src/components/declutter/DeclutterPayForSeller.tsx", "utf8"); // moved out of DeclutterTradeViews
    expect(src).toContain('porchPlaces.places.find((p) => p.chosen)?.windows : spotHours.data;');
  });
});

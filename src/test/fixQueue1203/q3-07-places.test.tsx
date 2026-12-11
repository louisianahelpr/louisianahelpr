/**
 * Q3-07 V-242 (visual audit 12-3, Declutter settings): the page said "Pickup places" and "Meet spots", while the ways
 * buyers get an item are called "Porch pickup" and "Safe meeting spot", so a newcomer saw two names for each idea.
 * And it asked her to add meet spots while Safe meeting spot was not ticked. Now each card is named after its way, and
 * the add button and police-spot suggestions show only while Safe meeting spot is ticked (the note under the card says
 * how to turn it on).
 * Review 12-10: the pickup places are also where a Helpr picks up for Helpr delivery (the sell form shows them with
 * porch unticked, helprOnly), so their card is "Your pickup addresses", not "Porch pickup places".
 *
 * @mutate src/lib/i18n/enListingParts.ts | "lp.pp.title": "Your pickup addresses", | "lp.pp.title": "Your porch pickup addresses",
 * @mutate src/components/declutter/SellMeetupSpots.tsx |   const meetOff = defaults.isSuccess && !(defaults.data ?? SELLER_DEFAULTS).handovers.includes("meetup"); |   const meetOff = false;
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ rpc: vi.fn(), defaults: vi.fn() }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u-seller" }, profile: null }) }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()), fetchSellerDefaults: h.defaults }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()), fetchMyPorchPlaces: async () => [] }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyPickupWindows: async () => [] }));

import { SellMeetupSpots } from "@/components/declutter/SellMeetupSpots";
import { SellPorchPlaces } from "@/components/declutter/SellPorchPlaces";
import { SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { MEETUP_ERROR_COPY } from "@/lib/declutter/meetupErrors";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";

const POLICE = { id: "p1", name: "Iberia Sheriff Safe Zone", address: "300 Iberia St, New Iberia, LA", area: "New Iberia", lat: 30.01, lng: -91.81 };

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  h.rpc.mockReset();
  h.rpc.mockImplementation(async (fn: string) => {
    if (fn === "declutter_my_meetup_spots") return { data: [], error: null };
    if (fn === "declutter_meetup_spot_suggestions") return { data: [POLICE], error: null };
    return { data: null, error: null };
  });
  h.defaults.mockReset();
});

describe("Q3-07 V-242: one name per idea on Declutter settings", () => {
  it("V-242: the place cards carry the names of the ways they belong to, in English and Spanish", () => {
    expect(enListingParts["lp.pp.title"]).toBe("Your pickup addresses");
    expect(enListingParts["lp.ms.title"]).toBe("Safe meeting spots");
    expect(enListingParts["lp.ms.add"]).toBe("Add a safe meeting spot");
    expect(enListingParts["lp.ms.title"].toLowerCase()).toContain(enListingParts["lp.way.meetup"].toLowerCase());
    expect(esListingParts["lp.pp.title"]).toBe("Sus direcciones de recogida");
    expect(esListingParts["lp.ms.title"]).toBe("Lugares de encuentro seguros");
    expect(esListingParts["lp.ms.add"]).toBe("Agregar un lugar de encuentro seguro");
    for (const k of ["lp.pp.title", "lp.ms.title", "lp.ms.add"] as const) {
      expect(enListingParts[k]).not.toMatch(/—/);
      expect(esListingParts[k]).not.toMatch(/—/);
    }
  });

  it("V-242: the seller's address card uses one word, address, in the title, button, hints and errors (English and Spanish)", async () => {
    wrap(<SellPorchPlaces />);
    await waitFor(() => expect(document.querySelector("[data-porch-places]")).not.toBeNull());
    const box = document.querySelector("[data-porch-places]");
    expect(box?.textContent).toContain("Your pickup addresses");
    expect(box?.textContent ?? "").not.toMatch(/pickup place|save place|remove place/i);
    expect(screen.getByRole("button", { name: "Add a pickup address" })).toBeTruthy();
    cleanup();
    for (const k of Object.keys(enListingParts).filter((x) => x.startsWith("lp.pp.") || x.startsWith("lp.placesFirst"))) {
      expect((enListingParts as Record<string, string>)[k]).not.toMatch(/pickup place|\bplace\b/i);
    }
    for (const k of ["lp.pp.add", "lp.pp.save", "lp.pp.removeBtn", "lp.pp.loadFail", "lp.pp.addToChange"] as const) {
      expect((esListingParts as Record<string, string>)[k]).toMatch(/direcci/i);
      expect((esListingParts as Record<string, string>)[k]).not.toMatch(/lugar/i);
    }
    expect(esListingParts["lp.pp.paidHas"]).toMatch(/una de estas direcciones/);
    expect(enListingParts["lp.ms.saved"]).toBe("Safe meeting spot saved.");
    expect(enListingParts["lp.ms.loadFail"]).toBe("We couldn't load your safe meeting spots.");
    expect(esListingParts["lp.ms.loadFail"]).toMatch(/lugares de encuentro seguros/);
  });

  it("V-242: the other places the seller reads (meetup times help, sell form notes, limit errors) use the same names", () => {
    expect(enDeclSell["dsl.mt.help"]).toContain("one of your safe meeting spots");
    expect(esDeclSell["dsl.mt.help"]).toContain("lugares de encuentro seguros");
    for (const k of ["sf.wy.privPlaces", "sf.wy.privFreePlaces"] as const) {
      expect(enSellForm[k]).toContain("saved pickup addresses");
      expect(esSellForm[k]).toContain("direcciones de recogida guardadas");
    }
    expect(enDeclErrors["de.porch_places_full"]).toBe("You can save up to 5 pickup addresses.");
    expect(esDeclErrors["de.porch_places_full"]).toBe("Puede guardar hasta 5 direcciones de recogida.");
    expect(DECLUTTER_ERROR_COPY.porch_places_full).toBe("You can save up to 5 pickup addresses.");
    expect(MEETUP_ERROR_COPY.too_many_meetup_spots).toBe("You can save up to 10 safe meeting spots.");
  });

  it("V-242: on the sell form with porch unticked (Helpr delivery only), the places card does not say Porch", async () => {
    wrap(<SellPorchPlaces helprOnly />);
    await waitFor(() => expect(document.querySelector("[data-porch-places]")).not.toBeNull());
    const box = document.querySelector("[data-porch-places]");
    expect(box?.textContent).toContain(enListingParts["lp.pp.title"]);
    expect(box?.textContent).toContain(enListingParts["lp.pp.helprNone"]);
    expect(box?.textContent ?? "").not.toMatch(/porch/i);
    cleanup();
  });

  it("V-242: with Safe meeting spot not ticked, the card asks for no meet spots (no add button, no police list)", async () => {
    h.defaults.mockResolvedValue({ ...SELLER_DEFAULTS, handovers: ["porch"] });
    wrap(<SellMeetupSpots />);
    expect(await screen.findByRole("heading", { name: "Safe meeting spots" })).toBeTruthy();
    await waitFor(() => expect(h.defaults).toHaveBeenCalledWith("u-seller"));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("declutter_meetup_spot_suggestions"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "Add a safe meeting spot" })).toBeNull();
    expect(document.querySelector("[data-meetup-suggestions]")).toBeNull();
    cleanup();
  });

  it("V-242: a first-time seller with no saved defaults (porch only) is not asked for meet spots either", async () => {
    h.defaults.mockResolvedValue(null);
    wrap(<SellMeetupSpots />);
    await waitFor(() => expect(h.defaults).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "Add a safe meeting spot" })).toBeNull();
    cleanup();
  });

  it("V-242: with Safe meeting spot ticked, the add button and police spots show", async () => {
    h.defaults.mockResolvedValue({ ...SELLER_DEFAULTS, handovers: ["porch", "meetup"] });
    wrap(<SellMeetupSpots />);
    expect(await screen.findByRole("button", { name: "Add a safe meeting spot" })).toBeTruthy();
    expect(await screen.findByText("Iberia Sheriff Safe Zone")).toBeTruthy();
    cleanup();
  });

  it("V-242: seller-side error and times copy say 'pickup address', not 'place'", () => {
    const en = [enSellForm["sf.wy.timesFreePlaces"], DECLUTTER_ERROR_COPY.invalid_porch_place, DECLUTTER_ERROR_COPY.porch_place_not_found, enDeclErrors["de.invalid_porch_place"], enDeclErrors["de.porch_place_not_found"]];
    for (const t of en) {
      expect(t).toMatch(/pickup address/);
      expect(t).not.toMatch(/\bplace\b/i);
    }
    const es = [esSellForm["sf.wy.timesFreePlaces"], esDeclErrors["de.invalid_porch_place"], esDeclErrors["de.porch_place_not_found"]];
    for (const t of es) {
      expect(t).toMatch(/dirección de recogida/);
      expect(t).not.toMatch(/\blugar\b/i);
    }
  });
});

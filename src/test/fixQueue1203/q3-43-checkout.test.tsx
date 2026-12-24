/**
 * Fix queue 12-03 Q3-43, FTU-0776: a Spanish reader got English across the Declutter checkout. The earlier packets
 * moved most of it to the dictionaries; what was still written in English at 2026-12-09 was checkout's "Seller
 * delivers" picker (address check, out of range, no times, Pick a day / Pick a time, the hold line, the door choice),
 * the Deliver to box's label and hint, the item page's loading frames and page titles, and the photo gallery's labels.
 * Each now reads wordInLang("dck.*" / existing key, "English") with Spanish in esCheckoutLang.ts, and the screens
 * named in the finding are in spanishScreensUseDictionary's CONVERTED list.
 *
 * Red on the old source: the rendered picker said "Pick a day", "Leave it at my door" and "Times are Louisiana time."
 * in Spanish, the price and terms words were English, and the guard failed 8 cases.
 *
 * @mutate src/components/declutter/SellerDeliveryChoice.tsx | {wordInLang("dck.sd.pickDay", "Pick a day")} | Pick a day
 * @mutate src/components/declutter/SellerDeliveryChoice.tsx | words: wordInLang("dck.sd.leaveWords", "The seller leaves it and takes a photo. You don't need to be home.") | words: "The seller leaves it and takes a photo. You don't need to be home."
 * @mutate src/components/declutter/SellerDeliveryChoice.tsx |   if (offer?.rate_cents === 0) return wordInLang("dbuy.sum.free", "Free"); |   if (offer?.rate_cents === 0) return "Free";
 * @mutate src/components/declutter/DropoffAddressField.tsx | placeholder={wordInLang("dck.addr.placeholder", "Delivery address")} | placeholder="Delivery address"
 * @mutate src/components/declutter/DeclutterGallery.tsx | aria-label={wordInLang("dck.gal.photosOf", `Photos of ${title}`, { title })} | aria-label={`Photos of ${title}`}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enCheckoutLang } from "@/lib/i18n/enCheckoutLang";
import { esCheckoutLang } from "@/lib/i18n/esCheckoutLang";
import type { SellerDeliveryOffer } from "@/lib/declutter/sellerDelivery";

vi.mock("@/components/postjob/AddressAutocomplete", () => ({
  AddressAutocomplete: ({ id, value, ariaLabel, placeholder }: { id: string; value: string; ariaLabel?: string; placeholder?: string }) => (
    <input id={id} value={value} aria-label={ariaLabel} placeholder={placeholder} readOnly />
  ),
}));
vi.mock("@/components/postjob/CurrentLocationPill", () => ({ CurrentLocationPill: () => null }));

import { SellerDeliveryPicker, sellerDeliveryPriceWords, sellerDeliveryTermsLine } from "@/components/declutter/SellerDeliveryChoice";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (f: string) => readFileSync(resolve(ROOT, f), "utf8");

const SLOTS = ["2030-10-28T19:00:00Z", "2030-10-28T20:00:00Z"];
const OFFER: SellerDeliveryOffer = {
  available: true, reason: null, rate_cents: 0, base_rate_cents: 1000, free_over_cents: 5000, items_cents: 5200,
  radius_miles: 10, dropoff_area: "Mid-City", slot_minutes: 60, slots: SLOTS, held_slot: null,
};

function picker(over: Partial<Parameters<typeof SellerDeliveryPicker>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SellerDeliveryPicker sellerId="s1" offer={OFFER} state="pick" slot={null} onSlot={() => {}} onOffer={() => {}}
        handoff={null} onHandoff={() => {}} checked="123 Example St, New Iberia, LA 70560" onChecked={() => {}} {...over} />
    </QueryClientProvider>,
  );
}

async function spanish() {
  await act(async () => {
    setLang("es");
    await ensureLangLoaded();
  });
}

const ENGLISH = [
  "Pick a day", "Pick a time", "Times are Louisiana time.", "Leave it at my door", "Hand it to me",
  "The seller leaves it", "Delivering to", "The seller sees this address", "Your order is", "Delivery address", "Check",
];

describe("FTU-0776: the Declutter checkout's seller delivery picker in Spanish", () => {
  afterEach(() => {
    cleanup();
    act(() => setLang("en"));
    __resetLangForTests();
  });

  it("FTU-0776: English keeps its words (the Spanish case reads a real picker)", () => {
    const { container } = picker();
    const text = container.textContent ?? "";
    for (const w of ["Pick a day", "Pick a time", "Times are Louisiana time.", "Leave it at my door", "Delivering to"]) expect(text).toContain(w);
    expect(container.querySelector('[role="radiogroup"][aria-label="Delivery day"]')).not.toBeNull();
    expect(container.querySelector('input[placeholder="Delivery address"]')).not.toBeNull();
    expect(sellerDeliveryPriceWords(OFFER, "pick")).toBe("Free");
    expect(sellerDeliveryTermsLine(OFFER)).toBe("Free delivery on $50+, otherwise $10. Your order is $52, so delivery is free.");
  });

  it("FTU-0776: in Spanish the picker, its labels, the price and the terms line have no English left", async () => {
    await spanish();
    const { container } = picker();
    const text = container.textContent ?? "";
    for (const w of ENGLISH) expect(text, w).not.toContain(w);
    for (const w of ["Elija un día", "Elija una hora", "Las horas son de Louisiana.", "Déjelo en mi puerta", "Se entrega en", "Revisar"]) expect(text).toContain(w);
    expect(container.querySelector('[role="radiogroup"][aria-label="Día de entrega"]')).not.toBeNull();
    expect(container.querySelector('[role="radiogroup"][aria-label="Cuando llegue el vendedor"]')).not.toBeNull();
    expect(container.querySelector('input[placeholder="Dirección de entrega"][aria-label="Entregar en"]')).not.toBeNull();
    expect(sellerDeliveryPriceWords(OFFER, "pick")).toBe("Gratis");
    expect(sellerDeliveryPriceWords(OFFER, "no_times")).toBe("No hay horas de entrega libres");
    expect(sellerDeliveryTermsLine(OFFER)).toContain("Su pedido es de $52, así que la entrega es gratis.");
  });

  it("FTU-0776: the out-of-range, no-times and address-needed lines are Spanish too", async () => {
    await spanish();
    const far = picker({ state: "out_of_range", checked: null });
    expect(far.container.textContent).toContain("El vendedor no entrega tan lejos.");
    expect(far.container.textContent).toContain("Escriba la dirección completa y toque Revisar");
    cleanup();
    const none = picker({ state: "no_times" });
    expect(none.container.textContent).toContain("No hay horas de entrega libres en las próximas dos semanas.");
  });

  it("FTU-0776: every new English key has its Spanish, and no new line is written like AI copy", () => {
    expect(Object.keys(enCheckoutLang).length).toBeGreaterThan(30);
    expect(Object.keys(esCheckoutLang).sort()).toEqual(Object.keys(enCheckoutLang).sort());
    for (const [k, v] of Object.entries(esCheckoutLang)) expect(v.trim(), k).not.toBe("");
    // The two page titles keep the app's existing "X — Helpr" title shape; no other line has a dash or an exclamation.
    for (const [k, v] of Object.entries(enCheckoutLang)) if (!k.endsWith("Title")) expect(v, k).not.toMatch(/[—!]/);
  });

  it("FTU-0776: the skeletons, gallery and item view read their words from the dictionary", () => {
    const sk = code("src/components/declutter/DeclutterSkeletons.tsx");
    for (const lit of ['aria-label="Loading items"', 'title="Item"', '>Loading the form<', 'usePageTitle(notFound ? "Not found', '>Loading your settings<', 'aria-label="Loading your listings"']) {
      expect(sk, lit).not.toContain(lit);
    }
    const gallery = code("src/components/declutter/DeclutterGallery.tsx");
    expect(gallery).not.toContain("aria-label={`");
    expect(gallery).toContain('aria-label={wordInLang("dck.gal.photosOf",');
    expect(gallery).toContain('aria-label={wordInLang("dck.gal.openPhoto",');
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toContain('{wordInLang("nav.declutter", "Declutter")}');
    const guard = code("src/test/spanishScreensUseDictionary.test.ts");
    for (const f of ["DeclutterYourOffer", "OfferSuggestion", "DeclutterItemRows", "DeclutterMeetup", "SellerDeliveryChoice", "DropoffAddressField", "BoughtWhatNext", "DeclutterPaySettling", "DeclutterSkeletons", "DeclutterGallery", "DeclutterGuest", "DeclutterItemView"]) {
      expect(guard, f).toContain(`"src/components/declutter/${f}.tsx",`);
    }
  });
});

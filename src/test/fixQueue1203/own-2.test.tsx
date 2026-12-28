/**
 * OWN-5 (owner, Fri Dec 11 2026, the same day as OWN-2's $5 near by, which it replaces): a Declutter Helpr delivery is $5
 * per checkout to one door, $50 when any item is large or extra large, at any distance.
 * V-215: the item page says what delivering THIS item costs in one line; the list sits behind a link.
 * The SQL is run by src/test/pglite/declutterDeliveryFlat.pglite.mjs.
 *
 * @mutate src/lib/declutter/delivery.ts | = { small: 500, large: 5000, xl: 5000 }; | = { small: 500, large: 5000, xl: 9000 };
 * @mutate src/components/declutter/DeliveryEstimateLine.tsx | deliveryPriceCents([size]) | deliveryPriceCents([])
 * @mutate src/components/declutter/DeclutterItemView.tsx | <DeliveryEstimateLine size={it.delivery_size} miles={miles} /> | <DeliveryEstimateLine size="small" />
 * @mutate src/components/declutter/DeliveryEstimateLine.tsx | miles !== null && miles > LONG_TRIP_MILES | false
 * @mutate src/components/declutter/DeliveryPriceList.tsx | formatPrice(quote.delivery_cents) | formatPrice(DELIVERY_PRICE_CENTS.small)
 * @mutate src/lib/i18n/enDeclBuy.ts | It's $5, or $50 if any item is large, at any distance. | The price is set by road miles and size.
 * @mutate src/lib/i18n/esDeclPanels.ts | Entrega con Helpr: $5 hasta su puerta ($50 si el artículo es grande) | Precio según el tamaño y las millas por carretera.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DeliveryEstimateLine } from "@/components/declutter/DeliveryEstimateLine";
import { HANDOVER_WORDS } from "@/components/declutter/handoverCopy";
import { DeliveryPriceList } from "@/components/declutter/DeliveryPriceList";
import { DELIVERY_PRICE_CENTS, deliveryPriceCents, helprTakeHomeCents } from "@/lib/declutter/delivery";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { formatPrice } from "@/lib/declutter/distance";
import { SUMMARY_TIPS } from "@/components/declutter/DeclutterCheckoutSummary";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankComments } from "@/test/helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const flat = (s: string) => s.replace(/\s+/g, " ");
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("OWN-5: the owner's price", () => {
  it("OWN-5: $5 a checkout, $50 with a large or extra large item, once however many", () => {
    expect((["small", "large", "xl"] as const).map((z) => deliveryPriceCents([z]))).toEqual([500, 5000, 5000]);
    expect(deliveryPriceCents(["small", "small", "small"])).toBe(500);
    expect(deliveryPriceCents(["small", "large", "xl"])).toBe(5000);
    // The fee rule is untouched: 5% + 70c, to the cent (FTU-0805).
    expect([500, 5000].map(helprTakeHomeCents)).toEqual([405, 4680]);
  });

  it("OWN-5: the server prices Declutter with it, all of it as the base, and Shops keeps its own numbers", () => {
    const compute = flat(newestFunction("declutter_delivery_compute").body);
    expect(compute).toContain("v_cents := public.declutter_helpr_delivery_cents(v_miles, v_sizes);");
    expect(compute).toContain("v_cents, v_cents, 0, 0,"); // delivery = base + miles part + size part
    for (const fn of ["shop_helpr_delivery_quote", "shop_set_order_helpr_delivery"]) {
      expect(newestFunction(fn).body, fn).not.toContain("declutter_helpr_delivery_cents");
    }
    // The function Shops and its stored CHECK read is still the per-mile price.
    expect(newestFunction("declutter_delivery_price_cents").body).toContain("SELECT 600 + 150 * greatest(COALESCE(p_miles, 1), 1)");
  });

  it("OWN-5: no sentence says miles change the price, and the two typed figures are the real ones", () => {
    const { small, large } = DELIVERY_PRICE_CENTS;
    const price = [
      SUMMARY_TIPS.delivery, enDeclBuy["dbuy.tip.delivery"], enDeclPanels["dp.note"], enDeclPanels["pb.deliveryPriced"],
      enDeclutter["decl.item.deliveredAlone"], enDeclSell["ddv.payA"], enDeclSell["ddv.payLarge"],
      esDeclPanels["dbuy.tip.delivery"], esDeclPanels["dp.note"], esDeclPanels["pb.deliveryPriced"],
      esDeclutter["decl.item.deliveredAlone"], esDeclSell["ddv.payA"], esDeclSell["ddv.payLarge"],
    ];
    expect(price.filter(Boolean).length).toBeGreaterThan(11);
    expect(price.filter((w) => !w || /\bmiles?\b|\bmillas?\b/i.test(w))).toEqual([]);
    for (const tip of [SUMMARY_TIPS.delivery, enDeclBuy["dbuy.tip.delivery"], esDeclPanels["dbuy.tip.delivery"]]) {
      expect(tip.match(/\$\d+/g)).toEqual([formatPrice(small), formatPrice(large)]);
    }
  });
});

describe("V-215: one line on the item page", () => {
  const line = () => document.querySelector("[data-item-delivered] > p")?.textContent;
  const marked = () => [...document.querySelectorAll("[data-delivery-size][aria-current='true']")].map((r) => r.textContent);

  it("V-215: the line names this item's price", () => {
    const show = (size: "small" | "large" | "xl") => {
      cleanup();
      render(<DeliveryEstimateLine size={size} />);
      return line();
    };
    expect(show("small")).toBe("Want it delivered? Ask for a local Helpr at checkout, $5.");
    expect(show("large")).toBe("Want it delivered? Ask for a local Helpr at checkout, $50.");
    expect(show("xl")).toBe("Want it delivered? Ask for a local Helpr at checkout, $50.");
  });

  it("GRO-08: past 60 miles the line says it is far, not what it costs; near, or not known, it stays the ask", () => {
    const show = (miles: number | null) => {
      cleanup();
      render(<DeliveryEstimateLine size="small" miles={miles} />);
      return line() ?? "";
    };
    expect(show(211)).toBe(enDeclutter["decl.item.deliveredFar"]);
    expect(show(211)).not.toContain("$");
    for (const near of [null, 0, 12, 60]) expect(show(near)).toMatch(/^Want it delivered\?/);
    // No Declutter delivery has been made (2026-12-27), so no sentence says how long one usually takes.
    for (const w of [HANDOVER_WORDS.delivery, enDeclPanels["ho.words.delivery"], esDeclPanels["ho.words.delivery"]]) {
      expect(w).not.toMatch(/usually|por lo general|2 days|2 días/i);
    }
    // Members cannot ship yet, so the long-trip line at checkout does not offer it.
    expect(enDeclBuy["dbuy.co.longTrip"]).not.toMatch(/shipping|rarely/i);
    expect(esDeclPanels["dbuy.co.longTrip"]).not.toMatch(/envío/i);
  });

  it("V-215: the whole list is closed behind 'How delivery pricing works', this item's row marked", () => {
    render(<DeliveryEstimateLine size="small" />);
    const how = document.querySelector("details[data-delivery-how]") as HTMLDetailsElement;
    expect(how.open).toBe(false);
    expect(how.querySelector("summary")?.textContent).toBe("How delivery pricing works");
    expect([...how.querySelectorAll("[data-delivery-size]")].map((r) => r.textContent)).toEqual(["Small or medium (fits in a car)$5", "Large (needs a truck)$50", "Extra large (truck and two people)$50"]);
    expect(marked()).toEqual(["Small or medium (fits in a car)$5"]);
  });

  it("V-215: at checkout the server's quote marks the row and is the total", () => {
    render(<DeliveryPriceList size="small" quote={{ road_miles: 40, size: "large", delivery_cents: 5000, base_cents: 5000, per_mile_cents: 0, size_cents: 0, dropoff_area: "Baker" }} />);
    expect(marked()).toEqual(["Large (needs a truck)$50"]);
    expect(document.querySelector("[data-delivery-total]")?.textContent).toBe("Delivery: $50");
  });

  it("V-215: the item page passes the item's size", () => {
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toContain("<DeliveryEstimateLine size={it.delivery_size} miles={miles} />");
  });

  it("V-215: in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<DeliveryEstimateLine size="small" />);
    expect(line()).toBe("¿Lo quiere a domicilio? Pida un Helpr local al pagar, $5.");
    expect(document.querySelector("summary")?.textContent).toBe("Cómo se calcula el precio de la entrega");
  });
});

/**
 * OWN-2 (owner, Fri Dec 11 2026): Declutter Helpr delivery is $5 for small and medium items within 5 road miles, per
 * checkout to one door; past that, or with a large or extra large item, the price stays $6 + $1.50 a mile (+$20, +$40).
 * V-215: the item page says what delivering THIS item costs in one line; the list sits behind a link.
 * The SQL is run by src/test/pglite/declutterDelivery5Near.pglite.mjs.
 *
 * @mutate src/lib/declutter/delivery.ts |   if (miles <= DELIVERY_NEAR_MILES && |   if (miles < DELIVERY_NEAR_MILES &&
 * @mutate src/components/declutter/DeliveryEstimateLine.tsx | road === null ? "decl.item.deliveredAlone" | road !== null ? "decl.item.deliveredAlone"
 * @mutate src/components/declutter/DeclutterItemView.tsx | miles={away ? miles : null} /> | miles={null} />
 * @mutate src/components/declutter/DeliveryPriceList.tsx | near === null \|\| r.near === near) | near === null \|\| r.near !== near)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DeliveryEstimateLine } from "@/components/declutter/DeliveryEstimateLine";
import { DeliveryPriceList } from "@/components/declutter/DeliveryPriceList";
import { deliveryPriceCents, estimatedRoadMiles, helprTakeHomeCents } from "@/lib/declutter/delivery";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankComments } from "@/test/helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const flat = (s: string) => s.replace(/\s+/g, " ");
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("OWN-2: the owner's price", () => {
  it("OWN-2: $5 for small items up to 5 road miles, once per checkout; everything else as before", () => {
    expect([1, 5, 6].map((m) => deliveryPriceCents(m, ["small"]))).toEqual([500, 500, 1500]);
    expect([1, 5, 6].map((m) => deliveryPriceCents(m, ["large"]))).toEqual([2750, 3350, 3500]);
    expect([1, 5, 6].map((m) => deliveryPriceCents(m, ["xl"]))).toEqual([4750, 5350, 5500]);
    expect(deliveryPriceCents(5, ["small", "small", "small"])).toBe(500);
    expect(deliveryPriceCents(5, ["small", "large"])).toBe(3350);
    expect(helprTakeHomeCents(500)).toBe(400); // the fee rule is untouched: 5% + 70c, rounded down
  });

  it("OWN-2: the server prices Declutter with it, and Shops keeps its own numbers", () => {
    const compute = flat(newestFunction("declutter_delivery_compute").body);
    expect(compute).toContain("v_cents := public.declutter_helpr_delivery_cents(v_miles, v_sizes);");
    for (const fn of ["shop_helpr_delivery_quote", "shop_set_order_helpr_delivery"]) {
      expect(newestFunction(fn).body, fn).not.toContain("declutter_helpr_delivery_cents");
    }
    // The function Shops and its stored CHECK read is still the per-mile price.
    expect(newestFunction("declutter_delivery_price_cents").body).toContain("SELECT 600 + 150 * greatest(COALESCE(p_miles, 1), 1)");
  });
});

describe("V-215: one line on the item page", () => {
  const line = () => document.querySelector("[data-item-delivered] > p")?.textContent;
  const marked = () => [...document.querySelectorAll("[data-delivery-size][aria-current='true']")].map((r) => r.textContent);

  it("V-215: a known distance gives this item's price, an unknown one where it starts", () => {
    // Road miles as declutter_road_miles estimates them: times 1.3, rounded up, at least 1.
    expect([0, 3, 3.9, 5].map(estimatedRoadMiles)).toEqual([1, 4, 6, 7]);
    const show = (size: "small" | "large" | "xl", miles: number | null) => {
      cleanup();
      render(<DeliveryEstimateLine size={size} miles={miles} />);
      return line();
    };
    expect(show("small", 3)).toBe("Want it delivered? A local driver can bring it to you for about $5.");
    expect(show("small", 5)).toBe("Want it delivered? A local driver can bring it to you for about $16.50.");
    expect(show("large", 3)).toBe("Want it delivered? A local driver can bring it to you for about $32.");
    expect(show("small", null)).toBe("Want it delivered? A local driver can bring it to you, from $5.");
    expect(show("large", null)).toBe("Want it delivered? A local driver can bring it to you, from $27.50.");
    expect(show("xl", null)).toBe("Want it delivered? A local driver can bring it to you, from $47.50.");
  });

  it("V-215: the whole list is closed behind 'How delivery pricing works', this item's row marked", () => {
    render(<DeliveryEstimateLine size="small" miles={5} />);
    const how = document.querySelector("details[data-delivery-how]") as HTMLDetailsElement;
    expect(how.open).toBe(false);
    expect(how.querySelector("summary")?.textContent).toBe("How delivery pricing works");
    expect(how.querySelectorAll("[data-delivery-size]").length).toBe(4);
    expect(marked()).toEqual(["Small or medium, over 5 miles$6 + $1.50 a mile"]);
  });

  it("V-215: at checkout the server's quote marks the near row", () => {
    render(<DeliveryPriceList size="small" quote={{ road_miles: 5, size: "small", delivery_cents: 500, base_cents: 500, per_mile_cents: 0, size_cents: 0, dropoff_area: "Baker" }} />);
    expect(marked()).toEqual(["Small or medium, up to 5 miles$5"]);
    expect(document.querySelector("[data-delivery-total]")?.textContent).toBe("About 5 miles · $5");
  });

  it("V-215: the item page passes the miles it shows", () => {
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toContain("<DeliveryEstimateLine size={it.delivery_size} miles={away ? miles : null} />");
  });

  it("V-215: in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<DeliveryEstimateLine size="small" miles={3} />);
    expect(line()).toBe("¿Lo quiere a domicilio? Un conductor de la zona se lo puede llevar por unos $5.");
    expect(document.querySelector("summary")?.textContent).toBe("Cómo se calcula el precio de la entrega");
    cleanup();
    render(<DeliveryEstimateLine size="small" miles={null} />);
    expect(line()).toBe("¿Lo quiere a domicilio? Un conductor de la zona se lo puede llevar, desde $5.");
  });
});

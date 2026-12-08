/**
 * Exec review 12-07 E9: a visitor with no location saw cards with no place at all ("Vintage Duck Touch Lamp / Lightly
 * used / $89.95"). With no distance the card shows the item's town (area_label, already in the browse columns), on the
 * desktop condition line and at the end of the phone price line. A known distance still wins.
 *
 * @mutate src/components/declutter/DeclutterItemCard.tsx |   const town = away ? null : item.area_label?.trim() \|\| null; |   const town = null as string \| null;
 */
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { ItemCard } from "./DeclutterItemCard";

afterEach(cleanup);

const item = (area_label: string | null) => ({
  id: "i9", seller_id: "u2", status: "live", title: "Vintage duck touch lamp", category: "home", condition_stars: 3,
  price_cents: 4000, current_price_cents: 4000, area_label, area_lat: 30.22, area_lng: -92.02,
}) as never;

const card = (area_label: string | null, miles: number | null) =>
  render(<MemoryRouter><ItemCard item={item(area_label)} photoPath={undefined} miles={miles} approximate={false} /></MemoryRouter>).container;

describe("E9 a Declutter card says where the item is", () => {
  it("no distance: the town shows on the desktop line and the phone price line", () => {
    const c = card("Lafayette", null);
    const desk = c.querySelector("[data-card-place]");
    expect(desk?.querySelector("[data-card-town]")?.textContent).toBe("Lafayette");
    expect(desk?.textContent).toContain(" · Lafayette");
    expect(c.querySelector("[data-card-town-phone]")?.textContent).toBe("Lafayette");
    expect(c.querySelector("[data-card-away]")).toBeNull();
    // A long town truncates instead of pushing the price line wide.
    expect((c.querySelector("[data-card-town]")?.getAttribute("class") ?? "").split(/\s+/)).toContain("truncate");
  });

  it("a known distance wins over the town", () => {
    const c = card("Lafayette", 3);
    expect(c.querySelector("[data-card-away]")?.textContent).toBe("3 mi");
    expect(c.querySelector("[data-card-away-phone]")?.textContent).toBe("3 mi");
    expect(c.querySelector("[data-card-town]")).toBeNull();
    expect(c.querySelector("[data-card-town-phone]")).toBeNull();
    expect(c.textContent).not.toContain("Lafayette");
  });

  it("no distance and no town: the slot stays empty", () => {
    const c = card("  ", null);
    expect(c.querySelectorAll("[data-card-town], [data-card-town-phone], [data-card-away], [data-card-away-phone]").length).toBe(0);
    expect(c.querySelectorAll("[data-card-price]").length).toBeGreaterThan(0);
  });
});

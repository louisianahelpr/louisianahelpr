/**
 * Owner 2026-10-30, on their own listing: "Don't show the next possible drops ... I put it should never drop"; "I would
 * also rather my listing be on the high end" (superseded 2026-11-01: AI prices are GARAGE SALE prices); the four
 * statements "only need to be 1 check box".
 *
 * The class, not just the screen:
 *   - a listing whose lowest price is its price is saved as drops off (buyers read drop_pct, never the lowest price);
 *   - what the form says before Post is what it saves;
 *   - "Never" under make-it-free says it is about free only;
 *   - every sell form takes the four statements through the ONE shared box (inventory: every source file naming them);
 *   - the suggested price is a garage-sale price (owner 2026-11-01), and the sold-price range only bounds it.
 *
 * @mutate src/components/declutter/sellForm.ts | return { floorCents: floor, dropPct: floor === price ? 0 : f.dropPct }; | return { floorCents: floor, dropPct: f.dropPct };
 * @mutate src/lib/declutter/priceDrop.ts |   return state.drops_stopped \|\| state.floor_price_cents >= currentCents; |   return state.drops_stopped;
 * @mutate src/lib/i18n/enListingParts.ts |   "lp.afNever": "It won't become free on its own.", |   "lp.afNever": "It stays at your price until it sells or you change it.",
 * @mutate supabase/functions/declutter-ai-draft/index.ts | Price it like a local Louisiana garage or yard sale: | Buyers here offer less, so pick the HIGH end of the fair range:
 * @mutate src/components/declutter/useSavedPickup.ts |     .filter((p) => p.address.trim() && p.area.trim() && Number.isFinite(p.lat) && Number.isFinite(p.lng)); |     .filter((p) => p.address.trim() && p.area.trim());
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "./helpers/blankNonCode";
import { DROPS_SWITCH_LABEL, priceChoiceToSave } from "@/components/declutter/sellForm";
import { dropsValue, makeFreeValue } from "@/components/declutter/SellingSettingsRows";
import { pickupFromPlaces } from "@/components/declutter/useSavedPickup";
import { TAX_STATEMENTS, TAX_TICK_LABEL } from "@/components/declutter/TaxStatements";
import { sellerStateStopsDrops } from "@/lib/declutter/priceDrop";
import { AUTO_FREE_OPTIONS, autoFreeExplainer, autoFreeSaved } from "@/lib/declutter/autoFree";
import { groundPrice, sanitizeDraft } from "../../supabase/functions/declutter-ai-draft/sanitize";

const form = (over: Partial<Parameters<typeof priceChoiceToSave>[0]>) => ({ free: false, price: "45", floor: "35", drops: true, dropPct: 5, ...over });
const code = (rel: string) => blankComments(readFileSync(join(process.cwd(), rel), "utf8"));

describe("a listing that can't drop says nothing about drops", () => {
  it("a lowest price at the price is saved as off, whatever the switch says", () => {
    expect(priceChoiceToSave(form({ floor: "45" }))).toEqual({ floorCents: 4500, dropPct: 0 });
    expect(priceChoiceToSave(form({ drops: false }))).toEqual({ floorCents: 4500, dropPct: 0 });
    expect(priceChoiceToSave(form({}))).toEqual({ floorCents: 3500, dropPct: 5 });
  });

  it("the seller's own read: stopped, or at the lowest price, can't drop", () => {
    expect(sellerStateStopsDrops({ floor_price_cents: 4500, drops_stopped: false }, 4500)).toBe(true);
    expect(sellerStateStopsDrops({ floor_price_cents: 3500, drops_stopped: true }, 4500)).toBe(true);
    expect(sellerStateStopsDrops({ floor_price_cents: 3500, drops_stopped: false }, 4500)).toBe(false);
  });
});

describe("the form can't be misread as never-drop", () => {
  it("names the switch plainly and says what will be saved", () => {
    expect(DROPS_SWITCH_LABEL).toBe("Lower the price each night if it doesn't sell");
    // The Price drops row before Post (owner 2026-11-01: "5% each evening, lowest $8", or "Off").
    expect(dropsValue(form({}))).toBe("Lowers 5% each evening until it sells, never below $35");
    expect(dropsValue(form({ drops: false }))).toBe("Off");
    expect(dropsValue(form({ floor: "45" }))).toBe("Off");
    expect(dropsValue(form({ price: "1", floor: "" }))).toBe("Off");
    expect(dropsValue(form({ free: true }))).toBeNull();
  });

  it("Never under make-it-free is about free, never about the price", () => {
    expect(AUTO_FREE_OPTIONS[0].label).toBe("Never");
    // The owner's listing: this line said "It stays at your price" while its drops were on.
    expect(autoFreeExplainer(null)).not.toMatch(/stays at your price/i);
    // F125 (UI audit 11-09): the extra "nothing to do with price drops" sentence confused more than it helped.
    // V-250 (12-3): no line under "Never make it free" at all; the toast after saving still says it.
    expect(autoFreeExplainer(null)).toBe("");
    expect(autoFreeSaved(null)).toBe("It won't become free on its own.");
    expect(makeFreeValue(null)).toBe("Never goes free"); // design audit 11-17 #21
    expect(makeFreeValue(14)).toBe("Free after 14 days");
  });
});

describe("the four statements, one box, on every sell form", () => {
  const dir = "src/components/declutter";
  const files = readdirSync(join(process.cwd(), dir)).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));

  it("no form lists them with a box each: only the shared component reads the statements", () => {
    const readers = files.filter((f) => /\bTAX_STATEMENTS\b/.test(code(`${dir}/${f}`)));
    expect(readers).toEqual(["TaxStatements.tsx"]);
  });

  it("every sell form uses the shared box", () => {
    const users = files.filter((f) => /<TaxStatementsCheck\b/.test(code(`${dir}/${f}`))).sort();
    expect(users.length).toBeGreaterThan(3);
    // ManagerWaitingForOk: the seller's OK on a listing a manager wrote for them (manager mode) is a sell form too.
    // Q3-37 (DEC-537): ListedForYouCard and ManagerWaitingForOk share ApprovalStatements, which holds the box.
    expect(users).toEqual(["ApprovalStatements.tsx", "BunchDraftsSection.tsx", "DeclutterBunchListStep.tsx", "DeclutterEditListing.tsx", "SellFormParts.tsx"]);
    for (const f of ["ListedForYouCard.tsx", "ManagerWaitingForOk.tsx"]) expect(code(`${dir}/${f}`), f).toMatch(/<ApprovalStatements\b/);
  });

  // DEC-343 (owner Q20 pick A, 12-15): statement 1 covers gifts and hand-me-downs, not only bought items.
  it("all four statements stay, word for word, above one tick", () => {
    expect(TAX_STATEMENTS).toEqual([
      "I got this item for my own personal or household use (bought, gifted or handed down), not to resell.",
      "I'm not in the business of selling items like this.",
      "I don't sell things often. This is an occasional sale.",
      "I'll keep the item until I hand it over to the buyer.",
    ]);
    expect(TAX_TICK_LABEL).toBe("All of this is true for what I'm listing");
  });
});

describe("saved pickup places", () => {
  const place = (over: object) => ({ id: "a", position: 1, label: "Home", address: "1 Main St", area: "Mid-City", lat: 30.45123, lng: -91.15456, weekdays: [6], ...over });

  it("uses the first in the seller's order, with its exact point, and says which", () => {
    const p = pickupFromPlaces([place({ id: "b", position: 2, label: "Mom's", address: "2 Oak St" }), place({})]);
    expect(p).toEqual({ areaLabel: "Mid-City", address: "1 Main St", lat: 30.45123, lng: -91.15456, line: "Pickup at Home, Mom's. Buyers pick one." });
    expect(pickupFromPlaces([place({})])?.line).toBe("Pickup at Home");
  });

  it("a place with no real point is never used: no approximate points", () => {
    expect(pickupFromPlaces([place({ lat: Number.NaN })])).toBeNull();
    expect(pickupFromPlaces([])).toBeNull();
  });
});

describe("the suggested price is a garage-sale price (owner 2026-11-01)", () => {
  const edge = readFileSync(join(process.cwd(), "supabase/functions/declutter-ai-draft/index.ts"), "utf8");
  const rule = /const PRICE_RULE = `([^`]*)`/.exec(edge)?.[1] ?? "";

  it("the prompt asks for a local garage or yard sale price, honest to condition, never the high end; one item and a bunch share it", () => {
    expect(rule.length).toBeGreaterThan(200);
    expect(rule).toMatch(/local Louisiana garage or yard sale/);
    expect(rule).toMatch(/quick-sale price/);
    expect(rule).toMatch(/honest to its condition/);
    expect(rule).toMatch(/Never mention retail, new, original or store prices/);
    expect(rule).toMatch(/whole US dollars/);
    expect(rule).not.toMatch(/high end|near the top|offer less/i);
    // The bunch's prompt is built on the single item's.
    expect(edge).toMatch(/const systemPrompt = `\$\{ITEM_SYSTEM_PROMPT\}/);
  });

  it("our sold range only bounds it: a figure inside the range stays, one above is held to the top, never moved to the middle", () => {
    const d = sanitizeDraft(JSON.parse(JSON.stringify({ title: "Oak dresser", description: "Six drawers.", category: "furniture", delivery_size: "large", condition_stars: 4, possibly_banned: false, price_dollars: 70 })))!;
    const hint = { low_cents: 4000, high_cents: 7500, sales: 20 };
    expect(groundPrice(d, hint).priceDollars).toBe(70);
    expect(groundPrice({ ...d, priceDollars: 500 }, hint).priceDollars).toBe(75);
    expect(groundPrice({ ...d, priceDollars: 75 }, hint).priceDollars).toBe(75);
  });
});

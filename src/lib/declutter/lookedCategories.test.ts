/**
 * Vinted vs Declutter part 2 #10: Browse's "Because you looked at <category>" row, from categories viewed on this
 * device or hearted.
 *
 * @mutate src/lib/declutter/lookedCategories.ts |       && i.seller_id !== viewerId && !exclude.has(i.id)); |       && !exclude.has(i.id));
 * @mutate src/lib/declutter/lookedCategories.ts |     if (row.length >= LOOKED_ROW_MIN) return |     if (row.length >= 1) return
 * @mutate src/lib/declutter/lookedCategories.ts | const HEART_WEIGHT = 2; | const HEART_WEIGHT = 0;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { becauseYouLooked, LOOKED_ROW_MIN, noteLookedCategory, readLookedCategories } from "./lookedCategories";

const it_ = (id: string, category: string, seller = "s1", status = "live") => ({ id, category, seller_id: seller, status });
const ITEMS = [
  it_("a1", "furniture"), it_("a2", "furniture"), it_("a3", "furniture"), it_("a4", "furniture", "me"),
  it_("b1", "toys"), it_("b2", "toys"), it_("b3", "toys"), it_("b4", "toys", "s1", "reserved"),
];

beforeEach(() => localStorage.clear());

describe("becauseYouLooked", () => {
  it("picks the most-looked category with enough listings, leaving out the viewer's own", () => {
    const row = becauseYouLooked(ITEMS, { furniture: 3, toys: 1 }, new Set(), "me");
    expect(row?.category).toBe("furniture");
    expect(row?.items.map((i) => i.id)).toEqual(["a1", "a2", "a3"]);
    expect(row!.items.length).toBeGreaterThanOrEqual(LOOKED_ROW_MIN);
  });
  it("counts hearts, two to a heart", () => {
    const row = becauseYouLooked(ITEMS, { furniture: 1 }, new Set(["b1"]), "me");
    expect(row?.category).toBe("toys");
  });
  it("is null with no looks or hearts, and skips a category too thin to fill a row", () => {
    expect(becauseYouLooked(ITEMS, {}, new Set(), "me")).toBeNull();
    expect(becauseYouLooked(ITEMS, { toys: 5 }, new Set(), "me", new Set(["b1"]))).toBeNull();
  });
});

describe("noteLookedCategory", () => {
  it("counts looks on this device and reads them back", () => {
    noteLookedCategory("toys");
    noteLookedCategory("toys");
    noteLookedCategory(null);
    expect(readLookedCategories()).toEqual({ toys: 2 });
  });
});

/**
 * FTUD-141/142/143 (Declutter first-time-user audit 12-11): Browse search finds everyday words.
 * @mutate src/lib/declutter/searchMatch.ts |     if (synonymsOf(w).some((v) => itemWords.some((iw) => iw.startsWith(v)))) continue; |
 * @mutate src/lib/declutter/searchMatch.ts |     out.add(`${w.slice(0, -2)}f`); |
 * @mutate src/lib/declutter/browseFilters.ts |   const freeOnly = f.freeOnly \|\| freeSplit.free; |   const freeOnly = f.freeOnly;
 * @mutate src/lib/declutter/browseFilters.ts |   const minStrength = rows.some(({ item }) => strength.get(item) === 2 && passesOther(item)) ? 2 : 1; |   const minStrength = 1;
 * @mutate src/lib/declutter/searchMatch.ts |       ?? (w.length >= 6 ? [...vocab].find((v) => twoEditsApart(w, v)) : undefined); |       ?? undefined;
 */
import { describe, expect, it } from "vitest";
import { NO_FILTERS, applyBrowseFilters } from "./browseFilters";
import { closeSearch } from "./searchMatch";
import { splitFreeWords } from "./freeWords";

const item = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id, title, description: null, status: "live", category: "furniture", condition_stars: 4, current_price_cents: 4000,
  porch_ok: true, live_at: "2026-10-10T12:00:00Z", created_at: "2026-10-10T12:00:00Z", ...over,
});
const ids = (items: ReturnType<typeof item>[], q: string) =>
  applyBrowseFilters(items.map((i) => ({ item: i, miles: null })), NO_FILTERS, q, undefined).map((r) => r.item.id);

describe("FTUD-141 synonyms, ves plurals, typos", () => {
  const items = [item("couch", "Gray couch"), item("tv", "Samsung television 40in", { category: "electronics" }),
    item("shelf", "Wood shelf"), item("knife", "Kitchen knife set", { category: "kitchen" }), item("lamp", "Desk lamp")];
  it("sofa finds a couch, tv finds a television", () => {
    expect(ids(items, "sofa")).toEqual(["couch"]);
    expect(ids(items, "tv")).toEqual(["tv"]);
  });
  it("shelves and knives find shelf and knife", () => {
    expect(ids(items, "shelves")).toEqual(["shelf"]);
    expect(ids(items, "knives")).toEqual(["knife"]);
  });
  it("a long word with two typos gets a suggestion", () => {
    expect(closeSearch("televisoin", items)).toBe("television");
    expect(closeSearch("telivisoin", items)).toBe("television");
  });
});

describe("FTUD-142 whole words first", () => {
  const items = [item("party", "Party favors"), item("start", "Starter kit"), item("art", "Art print, framed")];
  it("'art' shows the art print, not party or starter", () => {
    expect(ids(items, "art")).toEqual(["art"]);
  });
  it("falls back to inside-word matches when nothing starts with the word", () => {
    expect(ids(items.slice(0, 2), "art")).toEqual(["party", "start"]);
  });
  it("a half-typed word still finds the start of a word", () => {
    expect(ids([item("lamp", "Desk lamp"), item("clam", "Clam shell")], "lam")).toEqual(["lamp"]);
  });
});

describe("FTUD-143 'free' turns on the Free filter", () => {
  const items = [item("paid", "Couch"), item("free", "Old couch", { current_price_cents: 0 }), item("other", "Free weights")];
  it("free couch shows only the free couch", () => {
    expect(ids(items, "free couch")).toEqual(["free"]);
  });
  it("free alone shows every free item, gratis too", () => {
    expect(ids(items, "free")).toEqual(["free"]);
    expect(ids(items, "Gratis")).toEqual(["free"]);
    expect(splitFreeWords("free couch")).toEqual({ query: "couch", free: true });
    expect(splitFreeWords("couch")).toEqual({ query: "couch", free: false });
  });
});

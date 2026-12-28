/**
 * JFI-07 (Jobs find audit 12-27): "clean garage" missed "Clean out a garage" and "mowing" missed "Mow my yard": the whole
 * phrase had to appear as typed. Every word counts on its own now, in any order and form, in English and Spanish, by one
 * set of expressions the list, the map, the count, /search and the saved-search alerts all use.
 *
 * @mutate src/lib/browseSearch.ts |   return tests.every((t) => fields.some((f) => t.test(f))); |   return fields.some((f) => f.toLowerCase().includes(query.trim().toLowerCase()));
 * @mutate src/lib/jobSearchWords.ts |   ["mow", "mower", "lawn", "grass", "cesped", "zacate", "pasto"], |   ["mow"],
 * @mutate src/lib/jobSearchWords.ts |   if (w.endsWith("ing") && w.length > 5 && VOWEL.test(w.slice(0, -3))) return undouble(w.slice(0, -3)); |
 * @mutate src/lib/jobSearchWords.ts | const MAX_LETTERS = 40; | const MAX_LETTERS = 40000;
 * @mutate src/lib/jobSearchWords.ts | const MAX_QUERY = 200; | const MAX_QUERY = 200000;
 */
import { describe, expect, it } from "vitest";
import { browseSearchMatches, jobSearchOr } from "@/lib/browseSearch";
import { jobSearchPatterns, jobSearchStem, SAME_WORDS } from "@/lib/jobSearchWords";

const job = (title: string, category = "other", more: Partial<{ description: string; location: string; parish: string }> = {}) =>
  ({ title, category, description: "", location: "Lafayette, LA", parish: "Lafayette", ...more });
const GARAGE = job("Clean out a garage", "cleaning");
const YARD = job("Mow my yard and trim the hedges", "yard_work");
const COUCH = job("Help moving a couch and two dressers", "moving");

describe("a Jobs search finds ordinary words, in any order and form", () => {
  it.each([
    ["clean garage", GARAGE], ["garage cleaning", GARAGE], ["cleaned garages", GARAGE], ["the garage", GARAGE],
    ["mowing", YARD], ["yard mow", YARD], ["lawn", YARD], ["mower", YARD], ["hedge trimming", YARD], ["mowi", job("Mowing")],
    ["couch moving", COUCH], ["sofa", COUCH], ["move couch", COUCH], ["dresser", COUCH], ["movers", COUCH],
    // Spanish, with and without accents.
    ["limpiar garaje", GARAGE], ["cortar césped", job("Cortar el césped")], ["cesped", YARD], ["jardín", YARD], ["mudanza", COUCH],
    ["limpieza", GARAGE], ["pintar", job("Paint a fence", "painting")], ["cocina", job("Limpiar la cocina")],
    ["jardin", job("Cuidar el jardín")],
    // The town and the parish on the card, and the category's name.
    ["lafayette", GARAGE], ["mow lafayette", YARD], ["New Orleans", job("Haul", "moving", { location: "New Orleans, LA" })],
    ["yard", job("Weed eat", "yard_work")],
    // Half-typed, and inside a longer word.
    ["gar", GARAGE], ["yard", job("Backyard help")],
  ])("%s", (query, target) => {
    expect(browseSearchMatches(target, query)).toBe(true);
  });

  it.each([
    ["clean couch", GARAGE], ["mowing", GARAGE], ["moving", job("Remove a stump")], ["caring", job("Lay carpet")],
    ["cat", job("Vacation help", "other")], ["roof", YARD], ["!!", GARAGE], ["houma", YARD],
  ])("%s does not find it", (query, target) => {
    expect(browseSearchMatches(target, query)).toBe(false);
  });

  it("an empty search shows everything", () => {
    expect(browseSearchMatches(GARAGE, "  ")).toBe(true);
    expect(jobSearchOr("  ")).toBeNull();
  });

  it("the database is asked the same expressions, over every field, whatever is typed", () => {
    const typed = "clean, garage) \"or(id.not.is.null) %*\\";
    const or = jobSearchOr(typed)!;
    for (const p of jobSearchPatterns(typed)) {
      expect(p).toMatch(/^[a-zñáéíóúüà0-9()[\]^$|?-]+$/);
      for (const f of ["title", "description", "location", "parish"]) expect(or).toContain(`${f}.imatch."${p}"`);
    }
    expect(jobSearchOr("yard")).toMatch(/category\.in\.\([^)]*yard_work/);
    expect(jobSearchOr("!!")).toBe("id.is.null");
    expect(jobSearchPatterns(Array.from({ length: 60 }, (_, i) => `word${i}`).join(" "))).toHaveLength(6);
  });

  it("stays short enough for a web address, even for six words that each have a group", () => {
    expect(encodeURIComponent(jobSearchOr("trash house pressure bathroom refrigerator storm")!).length).toBeLessThan(7000);
  });

  it("reads the first 200 characters and 40 letters of a word, so nothing typed or saved can make a slow search", () => {
    expect(jobSearchPatterns("x".repeat(10_000))).toEqual(jobSearchPatterns("x".repeat(40)));
    expect(jobSearchPatterns(`${"-".repeat(200)}garage`)).toEqual([]);
  });

  it("an accent of any kind never splits a word", () => {
    expect(jobSearchPatterns("dọn dẹp")).toEqual(jobSearchPatterns("don dep"));
    expect(jobSearchPatterns("ce\u0301sped")).toEqual(jobSearchPatterns("cesped"));
  });

  it("the word groups are plain folded words, each in one group only", () => {
    const all = SAME_WORDS.flat();
    expect(all.length).toBeGreaterThan(100);
    for (const w of all) expect(w).toMatch(/^[a-z]+$/);
    expect(new Set(all.map(jobSearchStem)).size).toBeGreaterThan(all.length - 12);
    expect(new Set(all).size).toBe(all.length);
  });
});

/**
 * Cowork design audit 2026-10-20:
 *  J10: a typed search with no hits read "No jobs match your filters." with a
 *       "Clear filters" button, though no filter was set.
 *  J8:  the empty feed offered "Post Your First Job" to members who had posted,
 *       in Title Case.
 * The class: the Browse empty state names what is actually narrowing the feed
 * (the search word, the radius, or filters), the same way on the signed-in and
 * guest feeds (both read browseFilteredEmptyCopy), and its buttons never
 * presume a history the person may not have.
 *
 * Walk 12-1 (FINDINGS.md:235): in Spanish every branch answered in English. Each branch now reads Spanish, and
 * English stays word for word.
 *
 * @mutate src/lib/browseEmptyCopy.ts |   const searchOnly = !!q && i.activeFilterCount <= 1; |   const searchOnly = false;
 * @mutate src/lib/browseEmptyCopy.ts |       clearLabel: wordInLang("pub.browse.clearSearch", "Clear search"), |       clearLabel: "Clear search",
 * @mutate src/lib/browseEmptyCopy.ts |   return wordInLang("pub.browse.groupTitle", `No ${i.groupLabel} jobs right now.`, { group }); |   return `No ${i.groupLabel} jobs right now.`;
 * @mutate src/components/dashboard/EmptyFeedActions.tsx | label: wordInLang("jh.empty.postJob", "Post a job") | label: wordInLang("jh.empty.postJob", "Post Your First Job")
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { browseFilteredEmptyCopy, browseGroupEmptyTitle } from "./browseEmptyCopy";

const base = { nearbyActive: false, currentMiles: 0, nextMiles: 10 };
const ROOT = resolve(__dirname, "../..");

describe("J10: a search miss is named as a search", () => {
  it("search only: the word, and 'Clear search'", () => {
    const c = browseFilteredEmptyCopy({ ...base, searchQuery: "  bookshelf ", activeFilterCount: 1 });
    expect(c.title).toBe("No jobs match “bookshelf”.");
    expect(c.clearLabel).toBe("Clear search");
    expect(`${c.title} ${c.body}`).not.toMatch(/filters?\b/i);
  });
  it("search plus a filter: both named, 'Clear filters'", () => {
    const c = browseFilteredEmptyCopy({ ...base, searchQuery: "bookshelf", activeFilterCount: 2 });
    expect(c.title).toBe("No jobs match “bookshelf” with your filters.");
    expect(c.clearLabel).toBe("Clear filters");
  });
  it("filters only: unchanged sentence; radius only: the radius", () => {
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1 }).title).toBe("No jobs match your filters.");
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1, nearbyActive: true, currentMiles: 10, nextMiles: 25 }).title).toBe("No jobs within 10 mi of you.");
  });
  it("both Browse feeds read it (no hand-written filtered title left)", () => {
    for (const f of ["src/components/dashboard/BrowseTasksFeed.tsx", "src/pages/home/DashboardGuest.tsx"]) {
      const src = blankComments(readFileSync(resolve(ROOT, f), "utf8"));
      expect(src, f).toMatch(/browseFilteredEmptyCopy\(/);
      expect(src, f).not.toMatch(/"No jobs match your filters\."/);
      expect(src, f).not.toMatch(/>\s*Clear filters\s*</);
    }
  });
});

describe("J8: the empty feed's buttons presume nothing", () => {
  it("'Post a job', sentence case, never 'your first'", () => {
    const src = blankComments(readFileSync(resolve(ROOT, "src/components/dashboard/EmptyFeedActions.tsx"), "utf8"));
    expect(src).toMatch(/label: wordInLang\("jh\.empty\.postJob", "Post a job"\)/); // Q3-23 review: Spanish too
    expect(src).toMatch(/Get job alerts/);
    expect(src).not.toMatch(/[Yy]our [Ff]irst/);
  });
});

describe("FINDINGS.md:235: the Browse empty state speaks Spanish in Spanish", () => {
  beforeEach(async () => {
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
  });
  afterEach(() => __resetLangForTests());

  it("search only", () => {
    const c = browseFilteredEmptyCopy({ ...base, searchQuery: "estante", activeFilterCount: 1 });
    expect(c).toEqual({
      title: "Ningún trabajo coincide con “estante”.",
      body: "Pruebe otra palabra, o borre la búsqueda para ver todo el trabajo disponible.",
      clearLabel: "Borrar la búsqueda",
    });
  });
  it("nearby radius", () => {
    const c = browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1, nearbyActive: true, currentMiles: 10, nextMiles: 25 });
    expect(c.title).toBe("No hay trabajos a menos de 10 millas de usted.");
    expect(c.body).toContain("25 millas");
    expect(c.clearLabel).toBe("Quitar filtros");
  });
  it("filters (with and without a word)", () => {
    const f = browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 2 });
    expect(f.title).toBe("Ningún trabajo coincide con sus filtros.");
    expect(f.body).toBe("Pruebe otra categoría, un plazo más amplio, o quite un filtro.");
    expect(f.clearLabel).toBe("Quitar filtros");
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "estante", activeFilterCount: 2 }).title).toBe("Ningún trabajo coincide con “estante” y sus filtros.");
  });
  it("one group chip: the group in Post a job's Spanish", () => {
    expect(browseGroupEmptyTitle({ groupLabel: "Yard", groupId: "yard", activeFilterCount: 1, searchQuery: "" })).toBe("No hay trabajos de “Jardín” ahora.");
  });
  it("no English left in any branch", () => {
    const all = [
      browseFilteredEmptyCopy({ ...base, searchQuery: "x", activeFilterCount: 1 }),
      browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1, nearbyActive: true, currentMiles: 5, nextMiles: 10 }),
      browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1 }),
    ].flatMap((c) => [c.title, c.body, c.clearLabel]);
    expect(all.filter(Boolean).length).toBeGreaterThan(8);
    for (const line of all) expect(line).not.toMatch(/\b(No jobs|Try|Clear|filters)\b/);
  });
});

describe("English stays word for word", () => {
  it("every branch, and the group title", () => {
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1, nearbyActive: true, currentMiles: 10, nextMiles: 25 })).toEqual({
      title: "No jobs within 10 mi of you.",
      body: "Try 25 mi, or show every distance.",
      clearLabel: "Clear filters",
    });
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1 }).body).toBe("Try a different category, a wider time window, or clearing a filter.");
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "rake", activeFilterCount: 1 }).body).toBe("Try another word, or clear the search to see all open work.");
    expect(browseGroupEmptyTitle({ groupLabel: "Yard", groupId: "yard", activeFilterCount: 1, searchQuery: "" })).toBe("No Yard jobs right now.");
  });
});

describe("JOB-039: past 50 mi the next step is every distance", () => {
  it("offers the chip rungs only, then every distance", async () => {
    const { nextRadiusRung } = await import("@/lib/browseEmptyCopy");
    expect([5, 10, 25, 50, 100].map(nextRadiusRung)).toEqual([10, 25, 50, null, null]);
    expect(browseFilteredEmptyCopy({ ...base, searchQuery: "", activeFilterCount: 1, nearbyActive: true, currentMiles: 50, nextMiles: null }).body)
      .toBe("Show every distance to see every open job.");
  });
});

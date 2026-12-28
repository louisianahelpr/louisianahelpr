/**
 * Vinted vs Declutter part 2 #7: search suggestions as you type, phrases from live Declutter titles.
 *
 * @mutate src/lib/declutter/titleSuggest.ts |       if (!w[i].startsWith(last)) continue; |       if (w[i] !== last) continue;
 * @mutate src/lib/declutter/titleSuggest.ts |     .filter(([p]) => p !== q) |     .filter(() => true)
 */
import { describe, expect, it } from "vitest";
import { SUGGEST_MAX, titleSuggestions } from "./titleSuggest";

const TITLES = ["Oak dresser with 6 drawers", "Solid oak dresser", "Oak desk", "Blue lamp", "Oak dresser, mirror"];

describe("titleSuggestions", () => {
  it("finishes a half-typed word from live titles, most-listed first", () => {
    const s = titleSuggestions("oak dre", TITLES);
    expect(s[0]).toBe("oak dresser");
    expect(s).not.toContain("oak dresser with"); // DBR-13: never half a phrase
    expect(s).toContain("oak dresser mirror");
    expect(s).not.toContain("oak desk");
  });
  it("matches a word anywhere in the title", () => {
    expect(titleSuggestions("lam", TITLES)).toEqual(["lamp"]);
  });
  it("never offers the query itself, and nothing for an empty or one-letter query", () => {
    expect(titleSuggestions("blue lamp", TITLES)).toEqual([]);
    expect(titleSuggestions("", TITLES)).toEqual([]);
    expect(titleSuggestions("o", TITLES)).toEqual([]);
  });
  it("keeps typed words in order and caps the list", () => {
    expect(titleSuggestions("dresser oak", TITLES)).toEqual([]);
    const many = Array.from({ length: 20 }, (_, n) => `Chair ${String.fromCharCode(97 + n)}x`);
    const s = titleSuggestions("chair", many);
    expect(s.length).toBe(SUGGEST_MAX);
    expect(s.length).toBeGreaterThan(3);
  });
});

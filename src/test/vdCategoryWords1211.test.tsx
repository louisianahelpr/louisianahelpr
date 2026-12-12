/**
 * VD-2 (owner 12-11, Vinted vs Declutter item 2): the Sell form's category search finds everyday words, not only the
 * category names. "tissue box" and "towel bar" used to say "No match"; now they list Bedding and bath. Spanish words
 * work too, and every category has its own words in both languages.
 *
 * @mutate src/components/declutter/CategoryDrillDown.tsx | .includes(q) \|\| categoryWordsMatch(k, q)) | .includes(q))
 * @mutate src/lib/declutter/categoryWords.ts | return (` ${f}`).includes(` ${q}`) \|\| | return false &&
 */
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CategoryDrillDown } from "@/components/declutter/CategoryDrillDown";
import { CATEGORIES, CATEGORY_GROUPS } from "@/lib/declutter/categoryIcons";
import { CATEGORY_WORDS, categoryWordsMatch, searchWords } from "@/lib/declutter/categoryWords";

function Harness() {
  const [v, setV] = useState("other");
  return <CategoryDrillDown label="Category" groups={CATEGORY_GROUPS} value={v} onChange={setV} />;
}

const found = (query: string) => {
  const { container, unmount } = render(<Harness />);
  fireEvent.change(screen.getByRole("searchbox", { name: "Search categories" }), { target: { value: query } });
  const keys = [...container.querySelectorAll("[data-category-leaf]")].map((e) => e.getAttribute("data-category-leaf"));
  unmount();
  return keys;
};

describe("VD-2: category search matches everyday words", () => {
  it("every category has words in English and Spanish, and no list names a missing category", () => {
    expect(CATEGORIES.length).toBeGreaterThan(30);
    for (const c of CATEGORIES) {
      expect(CATEGORY_WORDS[c.key]?.en.length, `${c.key} en`).toBeGreaterThan(0);
      expect(CATEGORY_WORDS[c.key]?.es.length, `${c.key} es`).toBeGreaterThan(0);
    }
    expect(Object.keys(CATEGORY_WORDS).sort()).toEqual(CATEGORIES.map((c) => c.key).sort());
  });

  it("everyday words find the right category", () => {
    expect(found("tissue box")).toContain("bedding_bath");
    expect(found("towel bar")).toContain("bedding_bath");
    expect(found("tiss")).toContain("bedding_bath");
    expect(found("crawfish pot")).toContain("kitchen");
    expect(found("stroller")).toContain("baby_kids");
    expect(found("my old dog crate")).toContain("pets");
  });

  it("Spanish words find it too, with or without accents", () => {
    expect(found("toallero")).toContain("bedding_bath");
    expect(found("carriola")).toContain("baby_kids");
    expect(found("caña de pescar")).toContain("hunting_fishing");
    expect(found("cana de pescar")).toContain("hunting_fishing");
  });

  it("nonsense still finds nothing", () => {
    expect(found("zzqx")).toEqual([]);
    expect(categoryWordsMatch("kitchen", searchWords("zz"))).toBe(false);
  });
});

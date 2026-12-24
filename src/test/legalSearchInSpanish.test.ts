/**
 * FTU-1555: the Legal page's tabs and footer were translated (audit 11-30), but its search field and no-results text
 * stayed English for a Spanish reader. They now go through the dictionary (legal.search*, legal.noMatches*, enPublic/esPublic; train merge with FTU-0955).
 * @mutate src/pages/info/Legal.tsx | placeholder={t("legal.searchAll")} | placeholder="Search"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enPublic";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const src = readFileSync(resolve(__dirname, "../pages/info/Legal.tsx"), "utf8");

describe("FTU-1555: Legal search speaks Spanish", () => {
  afterEach(() => __resetLangForTests());

  it("no hard-coded English search words left in Legal.tsx", () => {
    expect(src).not.toMatch(/placeholder="Search"/);
    expect(src).not.toMatch(/aria-label="Search all policies"/);
    expect(src).not.toMatch(/^\s*No matches for “\{query/m);
    expect(src).not.toMatch(/^\s*Try a different term or clear the search\.$/m);
  });

  it("English stays English, with the query filled in", () => {
    expect(wordInLang("legal.noMatches", "No matches for “tax”", { query: "tax" })).toBe("No matches for “tax”");
  });

  it("Spanish gets the Spanish words", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(wordInLang("legal.search", "Search")).toBe("Buscar");
    expect(wordInLang("legal.searchAll", "Search all policies")).toBe("Buscar en todas las políticas");
    expect(wordInLang("legal.noMatches", "No matches for “x”", { query: "impuesto" })).toBe("No hay resultados para “impuesto”");
    expect(wordInLang("legal.noMatchesHint", "x")).toBe("Pruebe otra palabra o borre la búsqueda.");
  });
});

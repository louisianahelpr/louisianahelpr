/**
 * HOM-12 (owner yes 2026-12-30): the phrases the fair housing check answers are the ones the editor can say, in both
 * languages, and the check reads Spanish and knows a white family room. The phrases themselves are proven on a real
 * database: src/test/pglite/homesLaw1230.pglite.mjs, HOM-12.
 *
 * @mutate src/lib/rentals/wordingFlags.ts |   no_military: "no military",\n | \n
 * @mutate src/components/rentals/listings/ListingEditor.tsx | words: wordingFlagWords(flags) | words: flags.join(", ")
 * @mutate src/lib/rentals/wordingFlags.ts | return key in WORDING_FLAG_LABEL ? wordInLang(`hm.flag.${key}`, WORDING_FLAG_LABEL[key]) : f; | return f;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { WORDING_FLAG_LABEL, wordingFlagWords } from "@/lib/rentals/wordingFlags";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

const DEFS = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
const rows = (fn: string) => [...blankSqlComments(DEFS.get(fn)?.stmt ?? "").matchAll(/\(\d+,\s+'([a-z ]+)',\s+'/g)].map((m) => m[1]);

afterEach(() => setLang("en"));

describe("the fair housing word check and the words that explain it", () => {
  it("every phrase the server can answer has a word here, and no more", () => {
    const rent = rows("rentals_listing_wording_flags");
    const sale = rows("homes_sale_wording_flags");
    expect(rent.length).toBeGreaterThan(35);
    expect(sale.length).toBe(3);
    expect(Object.values(WORDING_FLAG_LABEL).sort()).toEqual([...new Set([...rent, ...sale])].sort());
  });

  it("both editors show them in the reader's language", async () => {
    expect(wordingFlagWords(["no kids", "race or origin"])).toBe("no kids, race or origin");
    for (const f of ["ListingEditor", "SaleListingEditor"]) {
      expect(readFileSync(resolve(process.cwd(), `src/components/rentals/listings/${f}.tsx`), "utf8"), f).toContain("words: wordingFlagWords(flags)");
    }
    setLang("es");
    await ensureLangLoaded();
    expect(wordingFlagWords(["no kids", "race or origin", "something newer"])).toBe("sin niños, raza u origen, something newer");
  });
});

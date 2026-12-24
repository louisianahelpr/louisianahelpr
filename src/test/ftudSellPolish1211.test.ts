/**
 * FTUD-222/225/226/227 (first-time-user Declutter audit 12-11): sell form wording and polish, in English and Spanish.
 * The size, category, bunch, drafts and results items are checked in sellSizeRowStays1201, q5-28, q5-139 and
 * bunchResultsInSpanish.
 *
 * @mutate src/components/declutter/SellFormParts.tsx | placeholder={t("sf.priceHint")} | placeholder="0"
 * @mutate src/components/declutter/SellFormParts.tsx | <span className="block text-ds-13 font-semibold text-muted-foreground" data-sell-offers-label=""> | <span className="block text-ds-15 font-semibold text-foreground" data-sell-offers-label="">
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";

const code = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const es = esSellForm as Record<string, string>;

describe("FTUD sell form polish", () => {
  it("FTUD-222: the guest note names what comes after sign-up", () => {
    expect(enSellForm["sf.gu.keepNote"]).toBe("We'll keep your photos and details. Sign up takes about a minute. Then add your pickup address and times, and post.");
    expect(es["sf.gu.keepNote"]).toMatch(/dirección y horarios de recogida/);
  });

  it("FTUD-225: the price box opens empty with a light 'e.g. 25' hint, never a big $0", () => {
    const parts = code("src/components/declutter/SellFormParts.tsx");
    expect(parts).toContain('placeholder={t("sf.priceHint")}');
    expect(parts).not.toContain('placeholder="0"');
    expect(parts).toContain("placeholder:font-normal placeholder:text-muted-foreground"); // full muted ink (31367142a9: contrast), still light against the bold price
    expect(enSellForm["sf.priceHint"]).toBe("e.g. 25");
    expect(es["sf.priceHint"]).toBe("ej. 25");
  });

  it("FTUD-226: porch pickup says to put it out during pickup times, the buyer has paid; never 'leave it outside'", () => {
    for (const k of ["sf.fs.porchMeans", "sf.fs.porchMeansShort", "sf.fs.porchMeansSaved"] as const) {
      expect(enSellForm[k], k).toMatch(/during your pickup times\. The buyer has already paid\./);
      expect(enSellForm[k], k).not.toMatch(/leave it outside/);
      expect(es[k], k).toMatch(/El comprador ya pagó\./);
      expect(es[k], k).not.toMatch(/lo deja afuera/);
    }
  });

  it("FTUD-227: Accept offers is a small grey label like the other rows", () => {
    const parts = code("src/components/declutter/SellFormParts.tsx");
    expect(parts).toContain('<span className="block text-ds-13 font-semibold text-muted-foreground" data-sell-offers-label="">{t("sf.offersTitle")}</span>');
  });

  it("no em dashes in the new words", () => {
    for (const k of ["sf.gu.keepNote", "sf.priceHint", "sf.fs.porchMeans", "sf.fs.porchMeansShort", "sf.fs.porchMeansSaved"] as const) {
      expect(enSellForm[k]).not.toMatch(/—/);
      expect(es[k].length, k).toBeGreaterThan(4);
      expect(es[k]).not.toMatch(/—/);
    }
  });
});

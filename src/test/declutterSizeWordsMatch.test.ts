/**
 * FTU-1297 (first-time user audit 12-03): the buyer's delivery price list said "Small or medium / Large / Extra large"
 * while the Helpr's cards said "Small (fits in a car) / Large (needs a truck) / Extra large (truck and two people)".
 * Same three sizes, two vocabularies. The price list now uses the Helpr's words, in English and Spanish.
 *
 * @mutate src/lib/i18n/enDeclPanels.ts |   "dp.sizeLarge": "Large (needs a truck)", |   "dp.sizeLarge": "Large",
 * @mutate src/lib/i18n/esDeclPanels.ts |   "dp.sizeXl": "Extra grande (camioneta y dos personas)", |   "dp.sizeXl": "Muy grande",
 * @mutate src/lib/i18n/enDeclPanels.ts |   "dp.sizeSmall": "Small or medium (fits in a car)", |   "dp.sizeSmall": "Small or medium",
 */
import { describe, expect, it } from "vitest";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

describe("the buyer's price list and the Helpr's cards name sizes the same way (FTU-1297)", () => {
  it("large and extra large read word for word the same; small or medium keeps the Helpr's 'fits in a car'", () => {
    const pairs = [
      [enDeclPanels["dp.sizeLarge"], enDeclutter["decl.size.large"]],
      [enDeclPanels["dp.sizeXl"], enDeclutter["decl.size.xl"]],
      [esDeclPanels["dp.sizeLarge"], esDeclutter["decl.size.large"]],
      [esDeclPanels["dp.sizeXl"], esDeclutter["decl.size.xl"]],
    ];
    expect(pairs.length).toBeGreaterThan(3);
    for (const [buyer, helpr] of pairs) expect(buyer).toBe(helpr);
    expect(enDeclPanels["dp.sizeSmall"]).toContain("(fits in a car)");
    expect(esDeclPanels["dp.sizeSmall"]).toContain("(cabe en un carro)");
  });
});

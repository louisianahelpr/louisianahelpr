/**
 * Fix queue 1203 Q5-25 (Declutter: listing an item). One test per finding, named with its id.
 *
 * @mutate src/components/declutter/sellForm.ts | title.trim() !== "" && title !== writerTitle; | title.trim() !== "";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { formProblemCode, titleIsSellers, type FormState } from "@/components/declutter/sellForm";
import { postStepOf } from "@/components/declutter/SellProgress";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enAiDraft } from "@/lib/i18n/enAiDraft";
import { esAiDraft } from "@/lib/i18n/esAiDraft";
import { enSuggest } from "@/lib/i18n/enSuggest";
import { esSuggest } from "@/lib/i18n/esSuggest";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { blankComments } from "@/test/helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const ok: FormState = { title: "Oak chair", description: "", category: "furniture", conditionStars: 4, deliverySize: "large", price: "40", floor: "20", drops: true, dropPct: 5, free: false, areaLabel: "Mid-City", pickupAddress: "1234 Example St, Baton Rouge" } as FormState;

describe("Q5-25", () => {
  it("DEC-326: a title the seller typed is never called a note about the photo; the writer's own untouched title still is", () => {
    const typed = "Blackout curtains - too dark for nursery";
    expect(formProblemCode({ ...ok, title: typed }, true)).toBeNull();
    expect(formProblemCode({ ...ok, title: "Night light, cord not visible in pic" }, titleIsSellers("Night light, cord not visible in pic", "Night light"))).toBeNull();
    expect(formProblemCode({ ...ok, title: "Item photo unclear - please retake photos" }, titleIsSellers("Item photo unclear - please retake photos", "Item photo unclear - please retake photos"))).toBe("writerNote");
    expect(titleIsSellers("Oak chair", undefined)).toBe(true);
    expect(titleIsSellers("", undefined)).toBe(false);
  });

  it("DEC-337: 'Putting it up' is still the checking step, never 'Live'", () => {
    expect(postStepOf("sf.ps.puttingUp")).toBe("checking");
    expect(postStepOf("sf.ps.saving")).toBe("checking");
  });

  it("DEC-334 / FTU-0861 / FTU-1247: the photo line says at least 1, up to the max", () => {
    // V-232: says what "we" fill in, and that the seller can change it.
    expect(enSellForm["sf.photosSubOne"]).toBe("Add at least 1 photo, up to {max}. We fill in the title and details from them, and you can change anything.");
    expect(enSellForm["sf.gu.photosSub"]).toMatch(/^Add at least 1 photo, up to \{max\}\./);
    expect(esSellForm["sf.photosSubOne"]).toContain("al menos 1");
    expect(esSellForm["sf.gu.photosSub"]).toContain("al menos 1");
    expect(enSellForm["sf.photosSubOne"]).not.toContain("1 to 3");
  });

  it("DEC-340: the guest sign-up step says what is left after coming back", () => {
    for (const k of ["sf.gu.body", "sf.gu.body2"] as const) {
      expect(enSellForm[k]).toContain("pickup address, tick one box, and post");
      expect(esSellForm[k]).toContain("dirección de recogida");
    }
  });

  it("DEC-341 / FTU-0881 / FTU-1247: AI panel words end in a period, name the price, and read right", () => {
    expect(enAiDraft["aid.done"]).toBe("We wrote your listing. Check it before you post.");
    expect(esAiDraft["aid.done"].endsWith(".")).toBe(true);
    expect(enAiDraft["aid.idle"]).toContain("condition and a fair price");
    expect(esAiDraft["aid.idle"]).toContain("precio");
    expect(enAiDraft["aid.busyBodyFree"]).toContain("size and condition.");
  });

  it("V-240: the address placeholder is short enough for a phone", () => {
    expect(enDeclSell["dad.placeholder"]).toBe("Type your address");
    expect(esDeclSell["dad.placeholder"].length).toBeLessThan(28);
  });

  it("DEC-323: the suggest sheet uses a plain toast and Declutter's own words (Other, Fishing gear)", () => {
    const src = code("src/components/SuggestCategory.tsx");
    expect(src).not.toContain("toast.success");
    // Shops train (12-16): Shops shares Declutter's "Other" words (otherIsOther covers both areas).
    expect(src).toContain('const otherIsOther = area === "declutter" || area === "shops";');
    expect(src).toContain('otherIsOther ? "sug.thanksDeclutter"');
    expect(src).toContain('"sug.placeholderDeclutter"');
    expect(enSuggest["sug.placeholderDeclutter"]).toBe("e.g. Fishing gear");
    expect(enSuggest["sug.bodyDeclutter"]).not.toContain("Something else");
    expect(esSuggest["sug.bodyDeclutter"]).toContain("Otro");
  });

  it("FTU-0860: 'suggest one below' shows only when the Suggest link does", () => {
    const src = code("src/components/declutter/CategoryDrillDown.tsx");
    expect(src.length).toBeGreaterThan(5000);
    for (const f of ["DeclutterEditListing", "SellSummaryCard"]) expect(code(`src/components/declutter/${f}.tsx`)).toContain("suggestBelow={suggestOn}");
    expect(src).toContain('suggestBelow ? "sf.catNoMatch" : "sf.catNoMatchPlain"');
    expect(enSellForm["sf.catNoMatchPlain"]).not.toContain("suggest");
    expect(esSellForm["sf.catNoMatchPlain"]).not.toContain("sugiera");
  });

  it("DEC-339: a first-time seller is told a Helpr may come for delivery", () => {
    expect(enSellForm["sf.fs.helprMay"]).toContain("local Helpr");
    expect(esSellForm["sf.fs.helprMay"]).toContain("Helpr");
    expect(code("src/components/declutter/FirstSalePickup.tsx")).toContain('tr("sf.fs.helprMay")');
  });
});

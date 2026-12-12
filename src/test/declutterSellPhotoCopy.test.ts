/**
 * V-232 (visual audit 12-03, the sell form): the photo line said "We write the listing from them" (who is "we", and
 * what is written?), and the "Your listing" card under it said the same thing again ("Add photos and we'll write it
 * for you"). The photo line now says what is filled in and that the seller can change it; the card no longer repeats it.
 *
 * @mutate src/lib/i18n/enSellSummary.ts | "No photos yet? You can fill it in yourself." | "Add photos and we'll write it for you, or fill it in yourself."
 * @mutate src/lib/i18n/enSellForm.ts | "Add at least {n} photos, up to {max}. We fill in the title and details from them, and you can change anything." | "Add at least {n} photos, up to {max}. We write the listing from them."
 */
import { describe, expect, it } from "vitest";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { enSellSummary } from "@/lib/i18n/enSellSummary";

describe("the sell form's photo words say it once, plainly (V-232)", () => {
  it("the photo line names what is filled in; the listing card does not repeat it", () => {
    const lines = [enSellForm["sf.photosSubOne"], enSellForm["sf.photosSub"]];
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) {
      expect(l).toContain("title and details");
      expect(l).toContain("you can change anything");
    }
    expect(enSellSummary["sell.addPhotos"]).not.toMatch(/write it for you|add photos/i);
  });
});

/**
 * Holiday Deals verify 2026-12-01 (each store's own site read Dec 1, 2:15-2:55 PM CT): the page shows only deals still
 * running, with the store's own words and its real last day.
 *   - Ended, off now: the Rails and Glow Recipe cards, the Kevin Murphy 20% and Ulta "400+ deals" sales, and Bon
 *     Wellness LEXI20 (superseded by LEXILOMBAS20).
 *   - Corrected: Muck Boot CYBER is 25%; Kiehl's HOLIDAY35 stops 2 AM CT Dec 2, so its last day is Dec 1; Ulta HG duo
 *     ends Dec 12 and Dashing Diva Dec 26 with a $15 purchase; Kids Foot Locker 25% Nike Tech Fleece; Neiman Marcus up to
 *     60%; no Black Friday / Cyber Monday words on CB2 or Ring Concierge; Durango has no dated doorbuster text; Bonheur
 *     BLKFRIDAY35 ends Nov 30; YVO Warrior's no-code 15% leads its card (LEXI15 can't be combined).
 *   - Added: Club Recess 12 Days of Gifting (one row a day), Oak Essentials 25% (to Dec 2), Athleta PLUS15 (Dec 1).
 *   - A one-day deal reads "Dec 2 only", not "Dec 2 – Dec 2".
 *
 * @mutate src/lib/giftGuideOfferCopy.mjs | "https://mavely.app.link/ZQy0exBQa8b": "2026-11-30", | "https://mavely.app.link/ZQy0exBQa8b": "2026-12-01",
 * @mutate src/lib/giftGuideOfferCopy.mjs | "21% off Tech Fleece": "25% off Nike Tech Fleece", | "21% off Tech Fleece": "21% off Tech Fleece",
 * @mutate src/content/giftGuideDeals.mjs | start === end ? `${shortDay(start)} only` : | start === end ? `${shortDay(start)} – ${shortDay(end)}` :
 */
import { describe, expect, it } from "vitest";
import dealsJson from "@/content/giftGuideDeals.json";
import { DEALS_WORDS, dealsIn, liveDeals, type Deal } from "@/content/giftGuideDeals.mjs";
import { codesOn, salesOn } from "@/content/giftGuideDealCounts";
import { storePhoto } from "@/content/giftGuideStorePhotos";

const DAY = "2026-12-01";
const cards = dealsIn(liveDeals(dealsJson as Deal[], DAY), "cyber-monday");
const card = (brand: string) => cards.find((d) => d.brand === brand);
const codesOf = (day: string, store: string) => codesOn(day, day).filter((c) => c.store === store);
const salesOf = (day: string, store: string) => salesOn(day).find((s) => s.store === store)?.sales ?? [];

describe("Holiday Deals verify 12-01", () => {
  it("takes the ended deals off now", () => {
    expect(card("Rails")).toBeUndefined();
    expect(card("Glow Recipe")).toBeUndefined();
    expect(salesOf("2026-11-30", "Kevin Murphy").some((x) => /20% off sitewide/i.test(x.offer))).toBe(true);
    expect(salesOf(DAY, "Kevin Murphy").some((x) => /20% off sitewide/i.test(x.offer))).toBe(false);
    expect(salesOf("2026-11-30", "Ulta Beauty").some((x) => /400\+ deals/.test(x.offer))).toBe(true);
    expect(salesOf(DAY, "Ulta Beauty").some((x) => /400\+ deals/.test(x.offer))).toBe(false);
    expect(codesOf(DAY, "Bon Wellness").map((c) => c.code)).toEqual(["LEXILOMBAS20"]);
  });

  it("corrects offers and last days to the store's own words", () => {
    expect(card("Muck Boot")?.deal).toBe("25% off sitewide, exclusions apply");
    expect(codesOf(DAY, "Muck Boot").find((c) => c.code === "CYBER")?.offer).toMatch(/^25% off sitewide/);
    expect(codesOf(DAY, "Kiehl's").find((c) => c.code === "HOLIDAY35")?.expires).toBe("2026-12-01");
    expect(codesOf("2026-12-02", "Kiehl's").some((c) => c.code === "HOLIDAY35")).toBe(false);
    expect(codesOf(DAY, "Durango Boots").find((c) => c.code === "TAKE30")?.offer).not.toMatch(/Dec \d|doorbuster/);
    const ulta = salesOf(DAY, "Ulta Beauty");
    expect(ulta.find((x) => /Sachet Duo/.test(x.offer))?.ends).toBe("2026-12-12");
    expect(ulta.find((x) => /Dashing Diva/.test(x.offer))).toMatchObject({ offer: "Free Magic Pick nail art stickers with a $15 Dashing Diva purchase", ends: "2026-12-26" });
    expect(salesOf(DAY, "Kids Foot Locker").map((x) => x.offer)).toContain("25% off Nike Tech Fleece");
    expect(salesOf(DAY, "Neiman Marcus").map((x) => x.offer)).toContain("Designer sale: up to 60% off");
    for (const store of ["CB2", "Ring Concierge", "Bloomingdale's"]) expect(salesOf(DAY, store).length, store).toBeGreaterThan(0);
    for (const store of ["CB2", "Ring Concierge", "Bloomingdale's"]) for (const x of salesOf(DAY, store)) expect(x.offer, store).not.toMatch(/black friday|cyber monday|save 20% off/i);
    expect(codesOf("2026-12-01", "Bonheur Jewelry").some((c) => c.code === "BLKFRIDAY35")).toBe(false);
    expect(codesOf(DAY, "YVO Warrior")[0]).toMatchObject({ code: "", expires: "2026-12-02" });
  });

  it("adds Club Recess's 12 days, Oak Essentials and Athleta, each with a store photo", () => {
    expect(codesOf("2026-12-02", "Club Recess").map((c) => c.offer)).toContain("30% off all dresses; you can still use LEXI5");
    expect(codesOf("2026-12-12", "Club Recess").map((c) => c.offer)).toContain("Free expedited shipping; you can still use LEXI5");
    expect(codesOf("2026-12-03", "Club Recess").some((c) => /dresses/.test(c.offer))).toBe(false);
    expect(codesOf(DAY, "Oak Essentials")[0]?.expires).toBe("2026-12-02");
    expect(codesOf("2026-12-03", "Oak Essentials")).toEqual([]);
    expect(codesOf(DAY, "Athleta").map((c) => c.code)).toEqual(["PLUS15"]);
    expect(codesOf("2026-12-02", "Athleta")).toEqual([]);
    for (const s of ["Oak Essentials", "Athleta"]) expect(storePhoto(s), s).toBeTruthy();
  });

  it("a one-day deal reads \"Dec 2 only\"", () => {
    expect(DEALS_WORDS.runs("2026-12-02", "2026-12-02", DAY)).toBe("Dec 2 only");
    expect(DEALS_WORDS.runs("2026-12-01", "2026-12-06", DAY)).toBe("Dec 1 – Dec 6");
  });
});

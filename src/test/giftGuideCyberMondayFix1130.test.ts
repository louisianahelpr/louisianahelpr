/**
 * Cyber Monday page fixes 2026-11-30 (cm-fix-1130, from the cm-check-1130 read of every store's own site that day,
 * ~/.lh-shots/cm-check-1130.md): 13 cards were wrong and 7 queued deals were missing.
 *   - Ninja's Crispi Pro was $299.99 with no deal on Amazon: no Ninja card on the Cyber Monday page.
 *   - Keurig's WINTERBREW is gone from keurig.com: the feed code is retired (giftGuideOfferCopy.mjs RETIRED_CODES) and
 *     MERRY33 (3 boxes of K-Cup pods for $33, to Dec 2) shows instead.
 *   - Cards that end tonight say so (ELEMIS, Summer Fridays, HEYDUDE, Sephora, UGG, DSW); ELEMIS is 35%, Sonos up to
 *     30%, Olive & June 5 free gifts, Sephora today only, Club Recess up to 45%.
 *   - Added: XTRATUF CYBER20 (to Dec 6, a code IS needed), Durango doorbusters beside TAKE30, Georgia Boot 30% (Nov 30
 *     only), Hatch 25% (to Nov 30), Kiehl's HOLIDAY35 (to Dec 2), Solid & Striped dress event (Nov 30 only), Camp Snap's
 *     last sale day.
 * Reads the shipped data the page draws (giftGuideDeals.json through dealsIn/liveDeals, the codes through codesOn).
 *
 * @mutate src/content/giftGuideDealCounts.ts | shown.has(`${c.store.toLowerCase()}\|${c.code.toUpperCase()}`) | [...shown].some((k) => k.endsWith(`\|${c.code.toUpperCase()}`))
 * @mutate src/lib/giftGuideOfferCopy.mjs | export const RETIRED_CODES = new Set(["WINTERBREW"]); | export const RETIRED_CODES = new Set([]);
 */
import { describe, expect, it } from "vitest";
import dealsJson from "@/content/giftGuideDeals.json";
import { dealsIn, liveDeals, type Deal } from "@/content/giftGuideDeals.mjs";
import { codesOn, dealDayLists } from "@/content/giftGuideDealCounts";

const DAY = "2026-11-30";
const cards = dealsIn(liveDeals(dealsJson as Deal[], DAY), "cyber-monday");
const card = (brand: string) => cards.find((d) => d.brand === brand);
const codes = codesOn(DAY, DAY);
const codesOf = (store: string) => codes.filter((c) => c.store === store);

describe("Cyber Monday fixes 11-30", () => {
  it("the page still has its cards and codes (inventory floor)", () => {
    expect(cards.length).toBeGreaterThan(25);
    expect(codes.length).toBeGreaterThan(20);
  });

  it("drops the Ninja card that had no deal", () => {
    expect(card("Ninja")).toBeUndefined();
  });

  it("shows Keurig's live MERRY33, never the retired WINTERBREW", () => {
    const k = codesOf("Keurig").map((c) => c.code);
    expect(k).toContain("MERRY33");
    expect(k).not.toContain("WINTERBREW");
    expect(codesOf("Keurig").find((c) => c.code === "MERRY33")?.expires).toBe("2026-12-02");
  });

  it("cards that end tonight end on Nov 30, with the right words", () => {
    for (const b of ["ELEMIS", "Summer Fridays", "HEYDUDE", "Sephora", "UGG", "Hatch"]) expect(card(b)?.ends, b).toBe(DAY);
    expect(card("ELEMIS")?.deal).toMatch(/^35% off/);
    expect(card("Sonos")?.deal).toMatch(/up to 30% off/i);
    expect(card("Olive & June")?.deal).toMatch(/5 free gifts/);
    expect(card("Sephora")?.deal).toMatch(/today only/);
    expect(codesOf("DSW").find((c) => c.code === "CYBERDEAL")?.expires).toBe(DAY);
    expect(codesOf("Club Recess").some((c) => /45% off sitewide/.test(c.offer))).toBe(true);
  });

  it("adds the queued deals", () => {
    const xt = codesOf("XTRATUF").find((c) => c.code === "CYBER20");
    expect(xt?.expires).toBe("2026-12-06");
    expect(codesOf("Durango Boots").find((c) => c.code === "TAKE30")?.offer).toMatch(/doorbusters up to 60% off/);
    expect(codesOf("Georgia Boot").some((c) => /30% off sitewide/.test(c.offer) && c.expires === DAY)).toBe(true);
    expect(codesOf("Kiehl's").find((c) => c.code === "HOLIDAY35")?.expires).toBe("2026-12-02");
    expect(codesOf("Solid & Striped").some((c) => /Dress Event/.test(c.offer) && c.expires === DAY)).toBe(true);
    expect(codesOf("Camp Snap").some((c) => /Last day/.test(c.offer) && c.expires === DAY)).toBe(true);
    expect(card("Hatch")?.deal).toMatch(/25% off Restore 3/);
  });

  it("Brooklinen's Cyber Monday card (lead 11-30) stays up after tonight, through Dec 2", () => {
    expect(card("Brooklinen")?.ends).toBe("2026-12-02");
    expect(dealsIn(liveDeals(dealsJson as Deal[], "2026-12-02"), "cyber-monday").some((d) => d.brand === "Brooklinen")).toBe(true);
    expect(dealsIn(liveDeals(dealsJson as Deal[], "2026-12-03"), "cyber-monday").some((d) => d.brand === "Brooklinen")).toBe(false);
  });

  it("Ring Concierge, Monica Vinader and Divi (lead 11-30) carry their site's offer, end day and our ShopMy pin", () => {
    expect(card("Ring Concierge")).toMatchObject({ deal: "30% off everything", ends: "2026-12-01", href: "https://go.shopmy.us/p-113839210" });
    expect(card("Monica Vinader")).toMatchObject({ ends: DAY, href: "https://go.shopmy.us/p-113839703" });
    expect(card("Divi")).toMatchObject({ deal: "Up to 40% off sitewide", ends: "2026-12-04", href: "https://go.shopmy.us/p-113839931" });
    const dec2 = dealsIn(liveDeals(dealsJson as Deal[], "2026-12-02"), "cyber-monday").map((d) => d.brand);
    expect(dec2).toContain("Divi");
    expect(dec2).not.toContain("Ring Concierge");
  });

  it("XTRATUF's CYBER20 card is listed although Revision's deal card shows a CYBER20 of its own (codes are per store)", () => {
    const listed = dealDayLists("cyber-monday", dealsJson as Deal[], DAY).codes;
    expect(listed.some((c) => c.store === "XTRATUF" && c.code === "CYBER20")).toBe(true);
    expect(cards.some((d) => d.brand === "Revision Skincare" && d.code === "CYBER20")).toBe(true);
    expect(listed.some((c) => c.store === "Muck Boot" && c.code === "CYBER")).toBe(false); // on Muck Boot's own card
  });
});

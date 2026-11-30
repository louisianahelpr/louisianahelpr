// @mutate src/content/sponsorPage.ts |           { brand: "Olivia Grace Photography", prize: "One-hour photo session, up to 2 outfits, 30+ edited images" }, |           { brand: "K18 Hair", prize: "One-hour photo session, up to 2 outfits, 30+ edited images" },
// @mutate src/content/sponsorPage.ts |       "Dansko": "https://www.facebook.com/Dansko", |       "Dansko": "https://www.facebook.com/Dansko",\n      "K18 Hair": "https://www.facebook.com/k18hair",
// @mutate src/content/giftGuides.ts | export const NATIONAL_SPONSOR_SITES = [ | export const NATIONAL_SPONSOR_SITES = ["arey.com",
// @mutate src/content/giftGuideSponsorGiftTypes.ts |   "Mary Kay": "Gift set", |   "Mary Kay": "Gift set",\n  Hilma: "Gift set",
/**
 * 25 Days lineup sync, Mon 2026-11-30 (lineup-1130). Two owner decisions:
 *  - The public lineup (src/content/sponsorPage.ts lineup.days) is exactly the Desktop tracker
 *    (~/Desktop/Louisiana Helpr Tracker/data/sponsors.js calendar). The tracker is not in the repo, so its public day
 *    lists are committed as src/test/fixtures/25days-tracker-snapshot.json
 *    (`npx tsx scripts/check-25days-lineup.mjs --snapshot --tracker <sponsors.js>`), and this file holds the page to it.
 *    Before this sync the page was days behind (Day 22 still listed Botanical and Escape My Room, Day 23 Faith & Fire).
 *  - Owner 11-30: she KEEPS the three personal ShopMy gifts (K18, Hilma, Arey); they are not 25 Days sponsors any more,
 *    so none of them is in the lineup, its links, the sponsors guide, the logo row, the gift types or the national
 *    sponsor sites. Hilma's 0% Home & Kitchen pick existed only as a sponsor spot, so it is gone too (lead 2026-11-30:
 *    the owner's rule, no 0% pick but a sponsor's).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sponsorPage } from "@/content/sponsorPage";
import { BRAND_SITES, NATIONAL_SPONSOR_SITES, SPONSOR_SITES } from "@/content/giftGuides";
import { SPONSOR_GIFT_TYPES } from "@/content/giftGuideSponsorGiftTypes";

const ROOT = resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const SNAP = JSON.parse(read("src/test/fixtures/25days-tracker-snapshot.json")) as { trackerUpdatedAt: string; days: Record<string, string[]> };
const KEPT_BY_OWNER = /^(K18|Hilma|Arey)\b/i;
const KEPT_HOSTS = /(^|\.)(k18hair\.com|arey\.com|hilma\.co)$/i;

describe("25 Days lineup matches the tracker snapshot of 2026-11-30", () => {
  it("every day 1-25 lists exactly the tracker's brands and prizes, in order (inventory floor)", () => {
    const days = sponsorPage.lineup.days;
    expect(Object.keys(SNAP.days).length).toBe(25);
    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    const got = Object.fromEntries(days.map((d) => [String(d.day), d.partners.map((p) => `${p.brand} | ${p.prize}`)]));
    expect(got).toEqual(SNAP.days);
    expect(Object.values(SNAP.days).flat().length).toBeGreaterThan(190);
  });
});

describe("K18, Hilma and Arey are the owner's own gifts, not 25 Days sponsors (owner 2026-11-30)", () => {
  it("are not in the lineup, its links or the tracker snapshot", () => {
    const brands = sponsorPage.lineup.days.flatMap((d) => d.partners.map((p) => p.brand));
    expect(brands.length).toBeGreaterThan(180);
    expect(brands.filter((b) => KEPT_BY_OWNER.test(b))).toEqual([]);
    expect(Object.keys(sponsorPage.lineup.links).filter((b) => KEPT_BY_OWNER.test(b))).toEqual([]);
    expect(Object.values(SNAP.days).flat().filter((r) => KEPT_BY_OWNER.test(r))).toEqual([]);
  });

  it("are not on the sponsors guide, the logo row, the gift types, the sponsor sites or the search index's sponsor rows", () => {
    const { picks } = JSON.parse(read("src/content/giftGuidePicks/25-days-sponsors.json")) as { picks: { name: string; brand?: string; href?: string }[] };
    expect(picks.length).toBeGreaterThan(50);
    expect(picks.filter((p) => KEPT_BY_OWNER.test(p.brand ?? "") || KEPT_BY_OWNER.test(p.name)).map((p) => p.name)).toEqual([]);
    expect(picks.filter((p) => KEPT_HOSTS.test(new URL(p.href ?? "https://x.invalid").hostname)).map((p) => p.name)).toEqual([]);
    const logos = JSON.parse(read("src/content/giftGuideSponsorLogos.json")) as { name: string }[];
    expect(logos.length).toBeGreaterThan(50);
    expect(logos.filter((r) => KEPT_BY_OWNER.test(r.name)).map((r) => r.name)).toEqual([]);
    expect(Object.keys(SPONSOR_GIFT_TYPES).filter((b) => KEPT_BY_OWNER.test(b))).toEqual([]);
    expect([...NATIONAL_SPONSOR_SITES, ...SPONSOR_SITES].filter((h) => KEPT_HOSTS.test(h))).toEqual([]);
    const index = JSON.parse(read("src/content/giftGuideSearchIndex.json")) as [string, string, ...unknown[]][];
    expect(index.filter(([name, slug]) => slug === "25-days-sponsors" && KEPT_BY_OWNER.test(name)).map(([n]) => n)).toEqual([]);
  });

  it("no guide keeps a pick of theirs that was only a sponsor spot (Hilma's 0% Home & Kitchen pick), and no host of theirs is allowed", () => {
    const { picks } = JSON.parse(read("src/content/giftGuidePicks/home-and-kitchen.json")) as { picks: { brand?: string; href?: string }[] };
    expect(picks.length).toBeGreaterThan(20);
    expect(picks.filter((p) => KEPT_BY_OWNER.test(p.brand ?? "") || KEPT_HOSTS.test(new URL(p.href ?? "https://x.invalid").hostname)).length).toBe(0);
    expect(BRAND_SITES.filter((h: string) => KEPT_HOSTS.test(h))).toEqual([]);
  });
});

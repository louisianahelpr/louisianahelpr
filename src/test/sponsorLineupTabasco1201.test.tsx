// @mutate src/content/sponsorPage.ts |           { brand: "Le Petit Theatre (New Orleans)", prize: "One pair of tickets to THE SECRET GARDEN (runs Dec 3–27, 2026)" }, |           { brand: "Le Petit Theatre (New Orleans)", prize: "One pair of tickets to THE SECRET GARDEN (runs Dec 3–27, 2026)" },\n          { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },
// @mutate scripts/check-25days-lineup.mjs |   /\.\s*(?:all \d+ )?placed:.*$/gi, |   /\.\s*Placed-never:.*$/gi,
// @mutate src/content/sponsorPage.ts |           { brand: "TABASCO", prize: "1 TABASCO hot sauce per winner" },\n        ],\n      },\n      {\n        day: 4, |         ],\n      },\n      {\n        day: 4,
// @mutate src/content/giftGuidePicks/25-days-sponsors.json | "line":"An Active Beauty gift.","gift":"An Active Beauty gift" | "line":"Marine collagen + electrolyte drink.","gift":"Marine collagen + electrolyte drink"
// @mutate src/content/giftGuides.ts | "www.adagepilatescentre.com", "www.tabasco.com"] as const; | "www.adagepilatescentre.com"] as const;
// @mutate src/content/giftGuideSponsorGiftTypes.ts |   TABASCO: "Product", |   TABASCO: "Gift card",
/**
 * 25 Days, Tue 2026-12-01 (TABASCO): RED Cares (McIlhenny Company) donated a gift basket of 12 TABASCO hot sauces;
 * owner ~3:20 PM: "add 1 sauce to each bundle". The tracker placed 3 first (Days 15, 22, 23); then the owner said "caption
 * and squeeze in a stamp" (a 9th stamp on days that had 8), so all 12 are placed, one bundle on each of Days 3, 6, 7, 8,
 * 11, 13, 14, 15, 18, 21, 22, 23 (never Day 1, done, or Day 2, its picture is final), shown on the public lineup the way
 * Cajun Fiya's per-day seasoning is ("1 ... per winner"). The page never names a day: the tracker's prize carries a
 * placement note (". Placed: Days 15, 22, 23. ..." then ". ALL 12 placed: Days 3, 6, ...") that the lineup script strips.
 * TABASCO's logo is a McIlhenny trademark with no use permission: the sponsors guide shows a name tile (no photo), like
 * Victoria Nicole, and the logo row its initials.
 * Same day: Active Beauty's Day 8 product ("marine collagen") was never confirmed, so it reads "an Active Beauty gift"
 * everywhere public; and HOTWORX Kenner's "Buy $100, Get $25" promo is a Facebook comment only, never on the site.
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sponsorPage } from "@/content/sponsorPage";
import { SPONSOR_SITES } from "@/content/giftGuides";
import { SPONSOR_GIFT_TYPES } from "@/content/giftGuideSponsorGiftTypes";

const ROOT = resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const PLAN_DAYS = [3, 6, 7, 8, 11, 13, 14, 15, 18, 21, 22, 23]; // the tracker's placement (12-1 4:56 PM, tab9-1201); never more days than the tracker
const PRIZE = "1 TABASCO hot sauce per winner";
type Card = { name: string; brand?: string; gift?: string; line?: string; href?: string; image?: string; sectionId?: string };
const SPONSORS = JSON.parse(read("src/content/giftGuidePicks/25-days-sponsors.json")) as { picks: Card[] };

describe("TABASCO: one hot sauce per bundle, on the tracker's 12 placed days (owner 2026-12-01)", () => {
  it("is on exactly the tracker's placed days, once each, never Day 1 or 2, with the per-winner prize", () => {
    const days = sponsorPage.lineup.days;
    expect(days.length).toBe(25);
    const on = days.filter((d) => d.partners.some((p) => p.brand === "TABASCO")).map((d) => d.day);
    expect(on).toEqual(PLAN_DAYS);
    for (const d of days) {
      const rows = d.partners.filter((p) => /tabasco/i.test(p.brand));
      if (!PLAN_DAYS.includes(d.day)) { expect(rows, `Dec ${d.day}`).toEqual([]); continue; }
      expect(rows, `Dec ${d.day}`).toEqual([{ brand: "TABASCO", prize: PRIZE }]);
    }
    const snap = JSON.parse(read("src/test/fixtures/25days-tracker-snapshot.json")) as { days: Record<string, string[]> };
    expect(Object.entries(snap.days).filter(([, rows]) => rows.includes(`TABASCO | ${PRIZE}`)).map(([d]) => Number(d))).toEqual(PLAN_DAYS);
  });

  it("no lineup prize names a day or a placement note", () => {
    const prizes = sponsorPage.lineup.days.flatMap((d) => d.partners.map((p) => p.prize));
    expect(prizes.length).toBeGreaterThan(150);
    expect(prizes.filter((p) => /\bPlaced:|\bDays? \d{1,2}\b|\bsauces? wait\b/i.test(p))).toEqual([]);
  });

  it("the lineup script strips the tracker's placement note from the prize", () => {
    const dir = mkdtempSync(join(tmpdir(), "lh-25days-tabasco-"));
    try {
      const calendar = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [String(i + 1), i + 1 === 15 ? ["tabasco"] : []]));
      const tracker = {
        sponsors: {
          tabasco: {
            name: "TABASCO (3 days)",
            prize: "1 TABASCO hot sauce per winner (12 sauces in hand from the RED Cares gift basket; owner 12-1 ~3:20 PM: one per bundle). Placed: Days 15, 22, 23. The other 9 sauces wait on the owner's call (every other day already has 8 sponsors, the 8-stamp max).",
          },
        },
        calendar,
      };
      const file = join(dir, "sponsors.js");
      writeFileSync(file, `window.LH_SPONSORS = ${JSON.stringify(tracker)};\n`);
      const out = execFileSync(process.execPath, [join(ROOT, "scripts/check-25days-lineup.mjs"), "--print", "--tracker", file], { encoding: "utf8" });
      expect(out).toContain(`{ brand: "TABASCO", prize: "${PRIZE}" },`);
      expect(out).not.toMatch(/Placed|in hand|3 days|sauces wait/);
      // The tracker's 4:56 PM wording (tab9-1201): "... ALL 12 placed: Days 3, 6, ... (one bundle on each day)."
      tracker.sponsors.tabasco = {
        name: "TABASCO (12 days)",
        prize: "1 TABASCO hot sauce per winner (12 sauces in hand from the RED Cares gift basket; owner 12-1 ~3:20 PM: one per bundle). ALL 12 placed: Days 3, 6, 7, 8, 11, 13, 14, 15, 18, 21, 22, 23 (one bundle on each day).",
      };
      writeFileSync(file, `window.LH_SPONSORS = ${JSON.stringify(tracker)};\n`);
      const out12 = execFileSync(process.execPath, [join(ROOT, "scripts/check-25days-lineup.mjs"), "--print", "--tracker", file], { encoding: "utf8" });
      expect(out12).toContain(`{ brand: "TABASCO", prize: "${PRIZE}" },`);
      expect(out12).not.toMatch(/placed|in hand|12 days|Days \d|bundle on each/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("has a name-tile card on the 25 Days sponsors guide (Louisiana), its own site allowed, a Product gift type", () => {
    expect(SPONSORS.picks.length).toBeGreaterThan(100);
    const cards = SPONSORS.picks.filter((p) => /tabasco/i.test(`${p.brand ?? ""} ${p.name}`));
    expect(cards).toHaveLength(1);
    const [card] = cards;
    expect(card).toMatchObject({ name: "TABASCO", brand: "TABASCO", gift: "Hot sauce", line: "Hot sauce.", href: "https://www.tabasco.com/", sectionId: "louisiana-shops" });
    expect(card.image).toBeUndefined();
    expect((SPONSOR_SITES as readonly string[]).includes(new URL(card.href!).hostname)).toBe(true);
    expect(SPONSOR_GIFT_TYPES.TABASCO).toBe("Product");
    const logos = JSON.parse(read("src/content/giftGuideSponsorLogos.json")) as { name: string; logo?: string; group?: string }[];
    expect(logos.filter((r) => r.name === "TABASCO")).toEqual([{ name: "TABASCO", slug: "tabasco", group: "la", href: "/gift-guides/25-days-sponsors" }]);
    const index = JSON.parse(read("src/content/giftGuideSearchIndex.json")) as [string, string][];
    expect(index.filter(([n, s]) => n === "TABASCO" && s === "25-days-sponsors")).toHaveLength(1);
  });
});

describe("Active Beauty's unconfirmed product and HOTWORX's promo stay off the site (2026-12-01)", () => {
  const files = ["src/content/sponsorPage.ts", "src/content/giftGuidePicks/25-days-sponsors.json", "scripts/gift-guide-holiday-b-1120.json"];

  it("Active Beauty reads as an Active Beauty gift, never marine collagen", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/marine collagen|B\.Skin Tight/i);
    const card = SPONSORS.picks.find((p) => p.name === "Active Beauty");
    expect(card).toMatchObject({ gift: "An Active Beauty gift", line: "An Active Beauty gift." });
    const day8 = sponsorPage.lineup.days.find((d) => d.day === 8)!.partners.filter((p) => p.brand === "Active Beauty");
    expect(day8).toEqual([{ brand: "Active Beauty", prize: "Active Beauty gift" }]);
  });

  it("no HOTWORX 'Buy $100, Get $25' promo text", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/buy \$100|get \$25/i);
  });
});

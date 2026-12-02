/**
 * GUIDES AUDIT 12-01, the owner's answers (pop-up, Tue 2026-12-01 ~3:10 PM; ~/.lh-shots/guides-audit-1201/FINDINGS.md
 * "OWNER ANSWERS"). Every list below is copied from the audit, not from the modules, so each check is two-way:
 *  - X1 "hide all 9 reseller-only picks until Walmart sells them again": hidden (scripts/giftGuideSoldOut1201.mjs), never
 *    deleted, on no chunk and not re-priced.
 *  - H1 "drop her#13 Dermaplaners and her#132 Glow Recipe kit; keep the bonnet, LANEIGE and medicube".
 *  - T1, T2, T4, T5, T7 "one card each at the cheapest store": the extra cards are held in their rows file's `skipped`
 *    (never lost), the kept card is on the page once.
 *  - S1 "Adagio Teas gets a card on /gift-guides/25-days-sponsors only; still blocked from Her/Him/Kids".
 * @mutate scripts/giftGuideSoldOut1201.mjs |   "https://walmrt.us/3XsOBz4": "out", |   "https://walmrt.us/3XsOBz4-back": "out",
 * @mutate scripts/giftGuideHolidayB1120.mjs |     if (ctx.blockedBrand?.({ brand }) && !sponsorsPageOnly(brand)) continue; |     if (ctx.blockedBrand?.({ brand })) continue;
 * @mutate scripts/giftGuideBlocklist.mjs |   "TempSpike", "TempPro", "Hairmax", "AmScope", "Adagio Teas", |   "TempSpike", "TempPro", "Hairmax", "AmScope",
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICES_1201 } from "../../scripts/giftGuidePrices1201.mjs";
import { SOLD_OUT_1201, SOLD_OUT_ON_COVER_1201 } from "../../scripts/giftGuideSoldOut1201.mjs";
import { THEME_ROWS_FILES_1124, themePicks1124 } from "../../scripts/giftGuideThemes1124.mjs";
import { blockedBrand } from "../../scripts/giftGuideBlocklist.mjs";
import { applyHolidayB1120 } from "../../scripts/giftGuideHolidayB1120.mjs";
import { readdirSync } from "./helpers/trackedFiles";

type P = { name: string; brand?: string; href: string; store?: string; sponsor?: boolean; gift?: string; image?: string; price?: number; section?: string; sectionId?: string };
const DIR = "src/content/giftGuidePicks";
const SLUGS = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const chunk = (slug: string): P[] => JSON.parse(readFileSync(`${DIR}/${slug}.json`, "utf8")).picks ?? [];
const FILES = THEME_ROWS_FILES_1124 as Record<string, { rows: { id: string; href: string }[]; skipped: { id: string; why: string[] }[] }>;

/** X1: the audit's 9 reseller-only picks (guide, name, link). */
const X1: [string[], string, string][] = [
  [["him"], "ORARAER gun safe", "https://walmrt.us/4zTzVGO"],
  [["kids"], "Barbie Skipper Babysitters stroller", "https://walmrt.us/48FzF3e"],
  [["kids"], "Barbie Stroll & Play Pups", "https://walmrt.us/4tjylwp"],
  [["monster-jam"], "Peanuts Snoopy 1:64 truck", "https://walmrt.us/4l8Iaej"],
  [["bluey", "lego"], "LEGO Bluey Beach & Family Car Trip", "https://walmrt.us/4ePsSYe"],
  [["bluey"], "Pillow Pets Bluey", "https://walmrt.us/4Ct4WEe"],
  [["bluey"], "Bluey 4-Piece Toddler Bed Blanket Set", "https://walmrt.us/4ChNUJ7"],
  [["kpop-demon-hunters"], "KPop Demon Hunters Rumi 6-inch figure", "https://walmrt.us/3XsOBz4"],
  [["pokemon"], "Pokemon DK Festive Calendar", "https://walmrt.us/48IvPpX"],
];

/** T1, T2, T4, T5, T7: guide, the card kept (id, link), the extra cards dropped (id, link). */
const ONE_CARD: { t: string; slug: string; kept: [string, string][]; dropped: [string, string][] }[] = [
  { t: "T1", slug: "monster-jam", kept: [["MJ63", "https://walmrt.us/4l8kIxM"]], dropped: [["MJO30", "https://walmrt.us/4jyPXAW"], ["MJJ32", "https://mavely.app.link/gxEj4a9Cl8b"]] },
  { t: "T2", slug: "monster-jam", kept: [["MJL02", "https://go.shopmy.us/p-110716559"], ["MJS84", "https://go.shopmy.us/p-110702040"]], dropped: [["MJS89", "https://go.shopmy.us/p-110702509"], ["MJL01", "https://mavely.app.link/bUi2LnACl8b"]] },
  { t: "T4", slug: "cars", kept: [["CRO04", "https://go.shopmy.us/p-110718669"]], dropped: [["CRK16", "https://go.shopmy.us/p-110725227"]] },
  { t: "T5", slug: "bluey", kept: [["BLO04", "https://walmrt.us/4zGOnBY"]], dropped: [["BLO190", "https://go.shopmy.us/p-110721576"]] },
  { t: "T7", slug: "melissa-and-doug", kept: [["MS068", "https://walmrt.us/4l9bMs2"]], dropped: [["MK098", "https://go.shopmy.us/p-110720143"]] },
];

describe("guides audit 12-01: the owner's ~3:10 PM answers", () => {
  it("X1: all 9 reseller-only picks are hidden until Walmart sells them again (hidden, never deleted, not re-priced)", () => {
    expect(X1.length).toBeGreaterThan(8);
    expect(SLUGS.length).toBeGreaterThan(15);
    for (const [guides, name, href] of X1) {
      expect((SOLD_OUT_1201 as Record<string, string>)[href], name).toBe("out");
      expect(href in SOLD_OUT_ON_COVER_1201, name).toBe(false);
      expect(href in PRICES_1201, `${name}: a hidden link is not re-priced`).toBe(false);
      for (const slug of SLUGS) expect(chunk(slug).some((p) => p.href === href), `${name} on ${slug}`).toBe(false);
      // Hidden, never deleted: each theme pick is still a row of its guide's rows file.
      for (const slug of guides.filter((g) => FILES[g])) expect(FILES[slug].rows.some((r) => r.href === href), `${name} row in ${slug}`).toBe(true);
    }
    expect(readFileSync("src/content/giftGuideSearchIndex.json", "utf8")).not.toMatch(/Rumi 6-inch Action Figure|Skipper Babysitters Inc\. Stroller Playset|Stroll & Play Pups Playset|ORARAER Biometric Gun Safe|Beach & Family Car Trip|Pillow Pets Bluey Plush|Snoopy Halloween Edition|Festive Calendar \(DK|Toddler Bed Blanket Set/);
  });

  it("X1: the KPop Demon Hunters cover no longer draws Rumi", () => {
    const cover = JSON.parse(readFileSync("scripts/gift-guide-cover-items.json", "utf8"))["kpop-demon-hunters"] as { items: { name: string; key: string }[] };
    expect(cover.items.length).toBeGreaterThan(4);
    expect(cover.items.filter((i) => i.key === "kpop-demon-hunters:kp11" || /Rumi 6-inch/.test(i.name))).toEqual([]);
  });

  it("H1: the Dermaplaners and the Glow Recipe kit are off Her; the bonnet, LANEIGE mask and medicube pads stay", () => {
    const her = chunk("her");
    expect(her.length).toBeGreaterThan(200);
    for (const gone of [/Dermaplaner/i, /Glow Recipe Fruit Babies/i]) expect(her.filter((p) => gone.test(p.name)).map((p) => p.name)).toEqual([]);
    for (const gone of ["go.shopmy.us/p-111498299", "1729978049055265593"]) for (const slug of SLUGS) expect(chunk(slug).some((p) => p.href.includes(gone)), `${gone} on ${slug}`).toBe(false);
    for (const kept of [/Kitsch Cherry Print Oversized Satin Bonnet/, /LANEIGE Lip Sleeping Mask/, /medicube Zero Pore Pad/]) expect(her.filter((p) => kept.test(p.name)).length, String(kept)).toBe(1);
  });

  it("T1, T2, T4, T5, T7: one card each; the extra cards are held in `skipped`, the kept card is on the page once", () => {
    expect(ONE_CARD.flatMap((c) => c.dropped).length).toBeGreaterThan(6);
    for (const { t, slug, kept, dropped } of ONE_CARD) {
      const file = FILES[slug];
      const page = chunk(slug);
      expect(page).toEqual(themePicks1124(slug));
      for (const [id, href] of dropped) {
        expect(file.rows.some((r) => r.id === id || r.href === href), `${t} ${id} still a row`).toBe(false);
        const held = file.skipped.find((s) => s.id === id);
        expect(held?.why.join(" ") ?? "", `${t} ${id} held`).toMatch(/owner 12-01 ~3:10 PM/);
        expect(page.some((p) => p.href === href), `${t} ${id} on the page`).toBe(false);
        expect(href in PRICES_1201, `${t} ${id}: a dropped card is not re-priced`).toBe(false);
      }
      for (const [id, href] of kept) {
        expect(file.rows.filter((r) => r.id === id && r.href === href).length, `${t} ${id} row`).toBe(1);
        expect(page.filter((p) => p.href === href).length, `${t} ${id} on the page once`).toBe(1);
      }
    }
  });

  it("S1: Adagio Teas has one card on the 25 Days sponsors guide and stays blocked from every other guide", () => {
    const card = chunk("25-days-sponsors").filter((p) => p.brand === "Adagio Teas");
    expect(card.length).toBe(1);
    expect(card[0]).toMatchObject({ name: "Adagio Teas", sponsor: true, store: "sponsor", section: "National Brands", sectionId: "national-brands" });
    expect(card[0].gift).toMatch(/Frosty's Faves Sampler/);
    expect(card[0].href).toMatch(/^https:\/\//);
    // A sponsor card shows no price (only a captured price shows; $29 is the sponsor's stated value).
    expect(card[0].price).toBeUndefined();
    expect(readFileSync(`public/${String(card[0].image).split("louisianahelpr.com/")[1]}`).length).toBeGreaterThan(200);
    // Still on the owner's guide blocklist: no other guide shows the brand.
    expect(blockedBrand({ brand: "Adagio Teas" })).toBeTruthy();
    const others = SLUGS.filter((s) => s !== "25-days-sponsors");
    expect(others.length).toBeGreaterThan(15);
    for (const slug of others) expect(chunk(slug).filter((p) => /adagio/i.test(`${p.name} ${p.brand ?? ""}`)).map((p) => p.name), slug).toEqual([]);
  });

  it("S1: the builder cards a blocked brand on the sponsors guide only when the spec lists it as sponsors-page-only", () => {
    const real = JSON.parse(readFileSync("scripts/gift-guide-holiday-b-1120.json", "utf8"));
    expect(real.sponsorsPageOnly).toEqual(["Adagio Teas"]);
    const run = (only: string[]) => {
      const pageList: Record<string, P[]> = { "25-days-sponsors": [], her: [] };
      const nameOnly: { guide: string; brand: string }[] = [];
      const spec = {
        sponsorGroups: { "National Brands": { id: "national-brands", brands: ["Adagio Teas", "Dansko"] } },
        sponsorDefaultGroup: "National Brands",
        sponsorsPageOnly: only,
        sponsorLogoCards: { "Adagio Teas": real.sponsorLogoCards["Adagio Teas"], Dansko: real.sponsorLogoCards.Dansko },
      };
      const ctx = {
        sponsorsGuide: "25-days-sponsors", nameOnly, lineup: ["Adagio Teas", "Dansko"], blockedBrand,
        sponsorLogos: JSON.parse(readFileSync("src/content/giftGuideSponsorLogos.json", "utf8")),
        readJson: () => null, sales: [], dealCodes: [], storePages: [], thinFold: false, merges: [], anchors: {}, sortFixed: new Set<string>(), aliases: {},
      };
      applyHolidayB1120(pageList, {}, spec, ctx);
      return { pageList, nameOnly };
    };
    const on = run(["Adagio Teas"]);
    expect(on.pageList["25-days-sponsors"].map((p) => p.brand).sort()).toEqual(["Adagio Teas", "Dansko"]);
    // The card on the page is the card the builder makes.
    expect(on.pageList["25-days-sponsors"].find((p) => p.brand === "Adagio Teas")).toEqual(chunk("25-days-sponsors").find((p) => p.brand === "Adagio Teas"));
    expect(on.pageList.her).toEqual([]);
    expect(on.nameOnly).toEqual([]);
    // Off the list, the blocklist wins again: no card and no name.
    const off = run([]);
    expect(off.pageList["25-days-sponsors"].map((p) => p.brand)).toEqual(["Dansko"]);
    expect(off.nameOnly).toEqual([]);
  });
});

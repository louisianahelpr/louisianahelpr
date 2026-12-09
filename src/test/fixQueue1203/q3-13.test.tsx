/**
 * Fix queue 12-03, unit Q3-13 (gift guides: search pages, price sections, kids cards, the "No time to wrap?" card).
 * One test per finding (or merged repeat), named with its id.
 *
 * @mutate src/content/guideSearchView.ts |   if (m.notTypes && pick.type && m.notTypes.includes(pick.type)) return false; |
 * @mutate src/content/guideSearchView.ts |   if (m.notWords && m.notWords.test(pick.name)) return false; |
 * @mutate src/content/guideSearchPages.mjs | "pajamas", "loungewear", "sports-bra", "trail-camera", "gift-wrap"] | "pajamas", "gift-wrap"]
 * @mutate src/content/guideSearchPages.mjs | crab boil\|joggers\|undershirt\|fishing\|hunting\|camo\|mosquito)\b/i | crab boil)\b/i
 * @mutate src/content/guideSearchPages.mjs | undershirt\|fishing\|hunting\|camo\|mosquito)\b/i | undershirt)\b/i
 * @mutate src/content/guideSearchPages.mjs |     intro: "These are the skincare, hair, lip, fragrance | intro: "The skincare, hair, lip, fragrance
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | {themed ? <><span className="sr-only">{themed.prefix}</span>{themed.shown}</> : needs ? needs.base : pick.name} | {needs ? needs.base : pick.name}
 * @mutate src/pages/info/giftGuides/kidAgeLine.ts |   if (tag.ageMin > 0 && tag.ageMin < 2 && !Number.isInteger(tag.ageMin)) { |   if (false) {
 * @mutate src/content/guideSearchView.ts |     if (g === "kids" && p.type === "pajamas" && ++kidsPajamas > SEARCH_KIDS_PAJAMA_CAP) return false; |
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg .gg-list:not(.gg-top10)>:where([data-gift-pick]) .gg-nm-name{font-size:15px;line-height:1.3;-webkit-line-clamp:3} | .gg .gg-list:not(.gg-top10)>:where([data-gift-pick]) .gg-nm-name{font-size:15px;line-height:1.3;-webkit-line-clamp:2}
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |           {age && <small className="gg-nm-needs" data-gift-age="">{age}</small>} |
 * @mutate src/content/giftGuides.ts |     cta: "Post a gift-wrapping job", |     cta: "Post a job",
 * @mutate src/pages/info/giftGuides/guideSections.ts |   if (id === STOCKING_SECTION_ID) return G.searchStockingSection; |
 * @mutate src/pages/info/giftGuides/guideSections.ts |   if (band && at > 0 && under < band.max) return G.priceSectionTo(PRICE_SECTIONS[at - 1].max, under); |
 * @mutate src/pages/info/giftGuides/guideSections.ts | export const topBandFirst = (under: number \| undefined): boolean => under !== undefined && under > 25; | export const topBandFirst = (under: number \| undefined): boolean => false;
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | earnFirstInGroups(topFirst ? byBandDown(bandRows) : bandRows, | earnFirstInGroups(bandRows,
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |   return [...stocking, ...bands, ...soon] |   return [...(topBandFirst(under) ? [...byBandDown(bands), ...stocking] : [...stocking, ...bands]), ...soon]
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |         <IconWord text={G.toolWords.share} /> |
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-icon.gg-icon-lbl{flex-direction:column; | .gg-icon.gg-icon-lbl{flex-direction:row;
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |   const inSection = (id: string, d: "low" \| "high") => byShownPrice(priced.filter((p) => priceSectionOf(p) === id), d); |   const inSection = (id: string, d: "low" \| "high") => priced.filter((p) => priceSectionOf(p) === id);
 */
import { act, cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { guideBySlug, loadAllGuidePicks, type CatalogPick } from "@/content/giftGuideCatalog";
import { searchPageBySlug, SEARCH_PAGES } from "@/content/guideSearchPages.mjs";
import { searchGuide, searchPagePicks, SEARCH_KIDS_PAJAMA_CAP } from "@/content/guideSearchView";
import type { KidTags } from "@/content/giftGuideKidsFilter";
import kidTagsFile from "@/content/giftGuideKidsTags.json";
import { GiftGuideView } from "@/pages/info/giftGuides/GiftGuideView";
import { GiftGuideHelpr, GIFT_WRAP_JOB_PATH } from "@/pages/info/giftGuides/GiftGuideHelpr";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { byShownPrice } from "@/pages/info/giftGuides/guideSections";
import { themeNameSplit } from "@/pages/info/giftGuides/themeNamePrefix";
import { kidAgeLine } from "@/pages/info/giftGuides/kidAgeLine";
import { resetGiftListForTests } from "@/pages/info/giftGuides/giftList";
import { GiftGuideTools } from "@/pages/info/giftGuides/GiftGuideShare";

const tags = (kidTagsFile as unknown as { tags: KidTags }).tags;
const picksOf = (slug: string) => searchPagePicks(searchPageBySlug(slug)!, (s) => guideBySlug(s)?.picks ?? [], tags);

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline in this test"); }));
  await loadAllGuidePicks();
}, 120_000);
afterEach(() => {
  cleanup();
  resetGiftListForTests();
  vi.useRealTimers();
});

/** A search page drawn as the browser draws it, on the newest price-check day (so every price shows). */
const renderSearch = async (slug: string, order: "top" | "low" | "high" = "low", ageTags: KidTags | null = null) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
  const guide = searchGuide(slug, tags)!;
  let out!: ReturnType<typeof render>;
  await act(async () => {
    out = render(<MemoryRouter initialEntries={[`/gift-guides/${slug}`]}><GiftGuideView guide={guide} order={order} ageTags={ageTags} /></MemoryRouter>);
  });
  return out.container;
};
const sectionTitles = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("section[data-gift-section]")].map((s) => s.getAttribute("data-gift-section") ?? "").filter(Boolean);
const sectionDollars = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("section[data-gift-section]")].map((s) => ({
  title: s.getAttribute("data-gift-section") ?? "",
  dollars: [...s.querySelectorAll("[data-gift-price]")].map((p) => Number((p.textContent ?? "").replace(/^(~|from )\$/, ""))),
}));

const NOT_AT_WORK = /Acne|Antiperspirant|Gun Clean|Leggings|Sleep Pants|Better Than Sex|Face Paint|Screw Extractor|PowerBait|Spinnerbait|Crab Boil|DUDE Wipes|Hunting Knife|Things I Love About You|Gift Bags|Gift Tags|Joggers|Sports Bra|Undershirt|Trail Camera|Fishing|Hunting|Camo|Mosquito/i;

describe("Q3-13: gift guides", () => {
  it("V-496 V-521: the coworker and Secret Santa pages leave out personal, hunting and fishing items; the guides keep them", () => {
    for (const slug of ["gifts-for-coworkers-under-15", "secret-santa-gifts-under-25"]) {
      const picks = picksOf(slug);
      expect(picks.length, slug).toBeGreaterThan(20); // still a real list (coworkers 50+, Secret Santa 100+ after the cut)
      expect(picks.filter((p) => NOT_AT_WORK.test(p.name)).map((p) => p.name), slug).toEqual([]);
      expect(picks.filter((p) => ["hunting", "fishing", "gift-wrap", "pants", "loungewear", "sports-bra", "trail-camera"].includes(p.type ?? "")).map((p) => p.name), slug).toEqual([]);
    }
    // Vacuity: the items are really on Her and Him (and under $25), so the views are what drops them.
    const herHim = [...(guideBySlug("her")?.picks ?? []), ...(guideBySlug("him")?.picks ?? [])];
    expect(herHim.filter((p) => NOT_AT_WORK.test(p.name)).length).toBeGreaterThan(10);
    // Review: the joggers, sports bra, undershirt pack and trail camera are each on Her or Him under $25.
    for (const re of [/Fleece Joggers/, /Sports Bra/, /Undershirt Pack/, /Trail Camera/]) {
      expect(herHim.some((p) => re.test(p.name) && (p.price ?? 99) < 25), String(re)).toBe(true);
    }
    // A plain office gift stays.
    expect(picksOf("gifts-for-coworkers-under-15").some((p) => /hand warmer|playing cards|lip balm|mug/i.test(p.name))).toBe(true);
    expect(searchPageBySlug("gifts-for-coworkers-under-15")!.intro).toMatch(/^These office-friendly gifts under \$15/);
    // Review: fishing gear filed under another type (a bag, a tee, socks) and the mosquito repeller are on Her/Him under $25 too.
    for (const re of [/Fishing Sling Bag/, /Fishing Tee/, /Fishing Socks/, /Mosquito/]) {
      expect(herHim.some((p) => re.test(p.name) && (p.price ?? 99) < 25 && !["hunting", "fishing"].includes(p.type ?? "")), String(re)).toBe(true);
    }
    expect(searchPageBySlug("secret-santa-gifts-under-25")!.intro).not.toMatch(/^Every gift/);
  });

  it("V-013: a kids search page shows at most 3 of the Kids guide's pajamas, so none opens on a wall of them", () => {
    const kidsPajamas = (guideBySlug("kids")?.picks ?? []).filter((p) => p.type === "pajamas").length;
    expect(kidsPajamas).toBeGreaterThan(20); // the wall the audit saw (30 on 2026-12-07)
    const kidsPages = SEARCH_PAGES.filter((p) => p.guides.includes("kids"));
    expect(kidsPages.length).toBeGreaterThan(8);
    for (const page of kidsPages) {
      const kidsLinks = new Set((guideBySlug("kids")?.picks ?? []).filter((p) => p.type === "pajamas").map((p) => p.href));
      const n = picksOf(page.slug).filter((p) => p.type === "pajamas" && kidsLinks.has(p.href)).length;
      expect(n, page.slug).toBeLessThanOrEqual(SEARCH_KIDS_PAJAMA_CAP);
    }
    expect(SEARCH_KIDS_PAJAMA_CAP).toBe(3);
    // Teens (the audit's worst page: mostly cartoon pajamas) is now mostly other gifts, and keeps its 8-pick floor.
    const teens = picksOf("gifts-for-teens");
    expect(teens.length).toBeGreaterThanOrEqual(8);
    expect(teens.filter((p) => p.type === "pajamas").length).toBeLessThan(teens.length / 2);
    // The 3-5 page still shows a few (the cap, not a ban).
    expect(picksOf("gifts-for-kids-ages-3-5").filter((p) => p.type === "pajamas").length).toBe(3);
  });

  it("V-014 V-512: a phone gift row shows three lines of the name (two cut 'Smathers & Branson LSU...' before the item)", () => {
    expect(GIFT_GUIDES_CSS).toContain(".gg .gg-list:not(.gg-top10)>:where([data-gift-pick]) .gg-nm-name{font-size:15px;line-height:1.3;-webkit-line-clamp:3}");
    expect(GIFT_GUIDES_CSS).not.toContain(".gg .gg-list:not(.gg-top10)>:where([data-gift-pick]) .gg-nm-name{font-size:15px;line-height:1.3;-webkit-line-clamp:2}");
    expect(GIFT_GUIDES_CSS).toContain("@media (max-width:359px){.gg .gg-list:not(.gg-top10)>:where([data-gift-pick]) .gg-nm-name{-webkit-line-clamp:4}}");
    // The photo stays 72px.
    expect(GIFT_GUIDES_CSS).toContain(".gg .gg-list:not(.gg-top10) .gg-thumb{width:72px;height:72px;padding:4px}");
  });

  it("V-491 V-492: kids cards say the maker's age; clothing (sizes, not ages) and untagged picks say none", async () => {
    const slime = { href: "https://www.amazon.com/dp/B0G36VXNGX?tag=louisianahelpr-20", type: "slime" };
    expect(kidAgeLine(slime, tags)).toBe("Ages 4+");
    expect(kidAgeLine({ href: "https://www.amazon.com/dp/B0FVX689L4", type: "book" }, tags)).toBe("Ages 6–12");
    expect(kidAgeLine({ href: "https://walmrt.us/3Vfu4xm", type: "pajamas" }, tags)).toBeUndefined();
    expect(kidAgeLine(slime, null)).toBeUndefined();
    expect(giftGuidesEs.kidAgeLine?.(4)).toBe("4 años o más");
    // Drawn on the arts and crafts page (V-492's page) once the tags are in.
    const c = await renderSearch("arts-and-crafts-gifts-for-kids", "low", tags);
    const ages = [...c.querySelectorAll("[data-gift-age]")].map((e) => e.textContent ?? "");
    expect(ages.length).toBeGreaterThan(5);
    for (const a of ages) expect(a).toMatch(/^(Ages \d+(\+|–\d+)|\d+ months and up|\d+ to \d+ months|\d+ months to \d+ years)$/);
    cleanup();
    // Without the tags (a Her page) no card gets one.
    const her = await renderSearch("gifts-for-her-under-25", "low", null);
    expect(her.querySelectorAll("[data-gift-age]").length).toBe(0);
  });

  it("FTU-0905 FTU-1030 V-032: the wrap card offers wrapping only, says what a Helpr is, and the button names the job", () => {
    const { container } = render(<MemoryRouter><GiftGuideHelpr /></MemoryRouter>);
    const card = container.querySelector("[data-gift-helpr]")!;
    expect(card.textContent).not.toMatch(/toys|lights/i);
    expect(G.helpr.body).toBe("Hire a local neighbor (a Helpr) to wrap your gifts. Posting is free and you name your price.");
    const post = container.querySelector<HTMLAnchorElement>("[data-gift-helpr-post]")!;
    expect(post.textContent).toBe("Post a gift-wrapping job");
    expect(new URLSearchParams(GIFT_WRAP_JOB_PATH.split("?")[1]).get("t")).toBe("Gift wrapping");
    // Toys and lights still have a way in: the holiday jobs page under it.
    expect(container.querySelector("[data-gift-helpr-jobs]")?.getAttribute("href")).toBe("/holidays/hire-a-helpr");
    expect(giftGuidesEs.helpr?.body).not.toMatch(/juguetes|luces/);
    expect(giftGuidesEs.helpr?.cta).toBe("Publicar un trabajo de envolver regalos");
  });

  it("V-497 V-520: search page sections are price bands that never pass the page's ceiling", async () => {
    const cw = await renderSearch("gifts-for-coworkers-under-15");
    expect(sectionTitles(cw)).toEqual(["Under $10", "$10–$15"]);
    cleanup();
    const ss = await renderSearch("secret-santa-gifts-under-25");
    expect(sectionTitles(ss)).toEqual(["Under $10", "$10–$25"]);
    expect(ss.textContent).not.toContain("Stocking stuffers under $10");
    cleanup();
    // The main guides keep the owner's "Stocking stuffers under $10" (owner 11-23).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
    const her = render(<MemoryRouter><GiftGuideView guide={guideBySlug("her")!} order="low" /></MemoryRouter>).container;
    expect(sectionTitles(her)[0]).toBe("Stocking stuffers under $10");
  });

  it("V-504: the age, grilling and grooming page lines are whole sentences", () => {
    for (const slug of ["gifts-for-toddlers", "gifts-for-kids-ages-3-5", "gifts-for-kids-ages-6-8", "gifts-for-kids-ages-9-12", "gifts-for-teens", "grilling-gifts-for-dad", "grooming-gifts-for-men"]) {
      const intro = searchPageBySlug(slug)!.intro;
      expect(intro, slug).toMatch(/^These /);
      expect(intro, slug).not.toMatch(/whose maker recommends/);
      expect(intro, slug).not.toMatch(/—/);
    }
    expect(searchPageBySlug("gifts-for-toddlers")!.intro).toContain("that the maker says are right for ages 0 to 2.");
    // Review: every search page line is a whole sentence ("These ..."), never a verbless "The X gifts on our guide" or an
    // "Every gift" claim (the kids pajama cap and the office filter hold picks back, so "every" would be false).
    expect(SEARCH_PAGES.length).toBeGreaterThan(30);
    for (const sp of SEARCH_PAGES) {
      expect(sp.intro, sp.slug).toMatch(/^These /);
      expect(sp.intro, sp.slug).not.toMatch(/\bevery\b/i);
      expect(sp.intro, sp.slug).not.toMatch(/\b(gifts|accessories|consoles) on our\b/);
      expect(sp.intro, sp.slug).not.toMatch(/—|cheapest first/);
      expect(sp.intro, sp.slug).toMatch(/\.$/);
    }
  });

  it("V-507: on Recommended an under-$50 page opens on its $25–$50 gifts; the price choices stay plain price order", async () => {
    const top = await renderSearch("kids-gifts-under-50", "top");
    expect(sectionTitles(top)).toEqual(["$25–$50", "$10–$25", "Under $10"]);
    cleanup();
    // Review: "Price: low to high" starts at the cheapest band, and "high to low" opens on the dearest band.
    const low = await renderSearch("kids-gifts-under-50", "low");
    expect(sectionTitles(low)).toEqual(["Under $10", "$10–$25", "$25–$50"]);
    const lowDollars = sectionDollars(low).flatMap((s) => s.dollars);
    expect(lowDollars, "low: one rising run").toEqual([...lowDollars].sort((a, b) => a - b));
    cleanup();
    const high = await renderSearch("kids-gifts-under-50", "high");
    expect(sectionTitles(high)).toEqual(["Under $10", "$25–$50", "$10–$25"]);
    cleanup();
    // An under-$25 page still opens on the cheapest.
    const u25 = await renderSearch("kids-gifts-under-25");
    expect(sectionTitles(u25)[0]).toBe("Under $10");
  });

  it("V-513: inside every section the gifts go strictly by the price they show, on mixed pages too", async () => {
    for (const order of ["low", "high"] as const) {
      const c = await renderSearch("louisiana-christmas-gifts", order);
      const secs = sectionDollars(c);
      expect(secs.length, order).toBeGreaterThan(3);
      for (const s of secs) {
        const sorted = [...s.dollars].sort((a, b) => (order === "high" && !/under \$10/i.test(s.title) ? b - a : a - b));
        expect(s.dollars, `${order} ${s.title}`).toEqual(sorted);
      }
      cleanup();
    }
    // Review: the Kids guide too (it held back pajamas once, which broke the price order): every section strictly by price.
    for (const order of ["low", "high"] as const) {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
      let c!: HTMLElement;
      await act(async () => {
        c = render(<MemoryRouter initialEntries={["/gift-guides/kids"]}><GiftGuideView guide={guideBySlug("kids")!} order={order} ageTags={tags} /></MemoryRouter>).container;
      });
      const secs = sectionDollars(c);
      expect(secs.length, `kids ${order}`).toBeGreaterThan(3);
      expect(secs.reduce((n, s) => n + s.dollars.length, 0), `kids ${order}`).toBeGreaterThan(50);
      for (const s of secs) {
        const sorted = [...s.dollars].sort((a, b) => (order === "high" && !/under \$10/i.test(s.title) ? b - a : a - b));
        expect(s.dollars, `kids ${order} ${s.title}`).toEqual(sorted);
      }
      cleanup();
      vi.useRealTimers();
    }
    // The unit: stable by shown dollars, same-price rows keep their order.
    const rows = [{ price: 35, n: "a" }, { price: 25.2, n: "b" }, { price: 34.6, n: "c" }, { price: 35.4, n: "d" }] as (Partial<CatalogPick> & { n: string })[];
    expect(byShownPrice(rows, "low").map((r) => r.n)).toEqual(["b", "a", "c", "d"]);
    expect(byShownPrice(rows, "high").map((r) => r.n)).toEqual(["a", "c", "d", "b"]);
  });

  it("V-014 (review): theme guide rows drop the theme words their names start with; screen readers still hear the full name", async () => {
    const shownText = (el: Element) => { const k = el.cloneNode(true) as Element; k.querySelectorAll(".sr-only").forEach((s) => s.remove()); return (k.textContent ?? "").trim(); };
    for (const [slug, title] of [["monster-jam", /^Monster Jam\b/i], ["melissa-and-doug", /^Melissa (&|and) Doug\b/i], ["hot-wheels", /^Hot Wheels\b/i], ["kpop-demon-hunters", /^KPop Demon Hunters\b/i]] as const) {
      const guide = guideBySlug(slug)!;
      // Vacuity: most of the guide's names do start with the theme.
      expect(guide.picks.filter((p) => title.test(p.name)).length, slug).toBeGreaterThan(50);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
      let c!: HTMLElement;
      await act(async () => {
        c = render(<MemoryRouter initialEntries={[`/gift-guides/${slug}`]}><GiftGuideView guide={guide} order="low" /></MemoryRouter>).container;
      });
      const nameEls = [...c.querySelectorAll("[data-gift-pick] .gg-nm-name")];
      expect(nameEls.length, slug).toBeGreaterThan(50);
      // Only a collab name keeps its theme ("Monster Jam x Captain America ..."): dropping it would leave "x Captain America".
      const kept = nameEls.map(shownText).filter((t) => title.test(t));
      // and so does a name whose rest starts in lower case ("KPop Demon Hunters: the Official Poster Book"), so the shown
      // text plus the screen-reader prefix is always the exact name.
      expect(kept.filter((t) => !/^[\s:,–-]*((and|&|or|x|with|vs\.?)\s|[a-z])/.test(t.replace(title, ""))), slug).toEqual([]);
      expect(kept.length, slug).toBeLessThan(nameEls.length / 10);
      // The full name is still the text a screen reader reads.
      expect(nameEls.filter((e) => title.test((e.textContent ?? "").replace(/^\d+\. /, ""))).length, slug).toBeGreaterThan(50);
      cleanup();
      vi.useRealTimers();
    }
    expect(themeNameSplit("lego", "LEGO Star Wars X-Wing Fighter")).toEqual({ prefix: "LEGO ", shown: "Star Wars X-Wing Fighter" });
    expect(themeNameSplit("bluey", "Bluey and Bingo Plush Set")).toBeNull();
    expect(themeNameSplit("kpop-demon-hunters", "KPop Demon Hunters: the Official Poster Book")).toBeNull();
    expect(themeNameSplit("melissa-and-doug", "Melissa & Doug Wooden Pizza Set")).toEqual({ prefix: "Melissa & Doug ", shown: "Wooden Pizza Set" });
    expect(themeNameSplit("bluey", "Bluey Plush")).toBeNull(); // one word left is too little to read as a name
    expect(themeNameSplit("kids", "LEGO Star Wars X-Wing Fighter")).toBeNull();
    expect(themeNameSplit(undefined, "Monster Jam Grave Digger Truck")).toBeNull();
  });

  it("Q3-13 review: a part-year age reads in months in both languages, never '1.5'", () => {
    expect(kidAgeLine({ href: "https://walmrt.us/4tC21ov", type: "toy" }, tags)).toBe("18 months and up");
    expect(kidAgeLine({ href: "https://walmrt.us/4jpdmER", type: "toy" }, tags)).toBe("18 months to 5 years");
    expect(kidAgeLine({ href: "https://go.shopmy.us/p-108632592", type: "toy" }, tags)).toBe("3 to 6 months");
    expect(G.kidAgeMonths(18)).toBe("18 months and up");
    expect(giftGuidesEs.kidAgeMonths?.(18)).toBe("Desde 18 meses");
    expect(giftGuidesEs.kidAgeMonths?.(3, 6)).toBe("De 3 a 6 meses");
    expect(giftGuidesEs.kidAgeMonthsTo?.(18, 5)).toBe("De 18 meses a 5 años");
    // Whole years keep the short form.
    expect(kidAgeLine({ href: "https://www.amazon.com/dp/B0FVX689L4", type: "book" }, tags)).toBe("Ages 6–12");
    // No tagged kid gift anywhere shows a decimal age.
    for (const key of Object.keys(tags)) {
      const href = key.startsWith("amazon:") ? `https://www.amazon.com/dp/${key.slice(7)}` : `https://${key}`;
      const line = kidAgeLine({ href, type: "toy" }, tags);
      if (line) expect(line, key).not.toMatch(/\d\.\d/);
    }
  });

  it("Q3-13 copy: the new words read plain (no em dash) in both languages", () => {
    const src = readFileSync("src/content/giftGuides.ts", "utf8");
    for (const k of ["searchStockingSection", "priceSectionTo", "kidAgeLine"]) expect(src).toContain(`${k}:`);
    expect(G.priceSectionTo(10, 15)).toBe("$10–$15");
    expect(giftGuidesEs.searchStockingSection).toBe("Menos de $10");
    for (const s of [G.helpr.body, G.helpr.cta, G.searchStockingSection, G.kidAgeLine(3), G.kidAgeLine(6, 12)]) expect(s).not.toMatch(/—|!/);
  });

  it("V-026: the guide toolbar's search, sort, filter, saved and share icons each show a short word under the icon", async () => {
    const filter = { sections: [{ id: "under-25", title: "Under $25" }], onJump: () => {}, budgets: [25, 50], budget: null, onBudget: () => {} };
    let out!: ReturnType<typeof render>;
    await act(async () => {
      out = render(<MemoryRouter><GiftGuideTools path="/gift-guides/gifts-for-her" title="Gifts for her" sort={{ order: "low", onChange: () => {} }} filter={filter} /></MemoryRouter>);
    });
    const c = out.container;
    const tools: [string, string][] = [
      ["[data-gift-search-button]", G.toolWords.search],
      ["[data-gift-sort-button]", G.toolWords.sort],
      ["[data-gift-filter-button]", G.toolWords.filter],
      ["[data-gift-my-list-link]", G.toolWords.saved],
      ["[data-gift-share]", G.toolWords.share],
    ];
    for (const [sel, word] of tools) {
      const el = c.querySelector<HTMLElement>(sel);
      expect(el, sel).not.toBeNull();
      const shown = el!.querySelector<HTMLElement>(".gg-icon-word");
      // The word is drawn (not sr-only) and sits in the same 44px button as the icon.
      expect(shown?.textContent, sel).toBe(word);
      expect(shown!.closest(".sr-only"), sel).toBeNull();
      expect(el!.classList.contains("gg-icon-lbl"), sel).toBe(true);
      // Label in name (WCAG 2.5.3): the button's spoken name holds the word it shows.
      expect((el!.getAttribute("aria-label") ?? "").toLowerCase(), sel).toContain(word.toLowerCase());
    }
    // The words stack under the icon inside the same 44px target (the row does not grow).
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-icon\.gg-icon-lbl\{flex-direction:column;[^}]*min-height:44px/);
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-icon-word\{[^}]*font-size:11px/);
    // Spanish twins, each held by its button's Spanish name.
    const es = giftGuidesEs.toolWords!;
    expect(es).toEqual({ search: "Buscar", sort: "Ordenar", filter: "Filtrar", saved: "Guardado", share: "Compartir" });
    expect(giftGuidesEs.searchLabel!.toLowerCase()).toContain(es.search!.toLowerCase());
    expect(giftGuidesEs.sortLabel!.toLowerCase()).toContain(es.sort!.toLowerCase());
    expect(giftGuidesEs.filterLabel!.toLowerCase()).toContain(es.filter!.toLowerCase());
    expect(giftGuidesEs.shareLabel!.toLowerCase()).toContain(es.share!.toLowerCase());
    for (const n of [0, 1, 2]) {
      expect(giftGuidesEs.wish!.countLabel!(n).toLowerCase()).toContain(es.saved!.toLowerCase());
      expect(giftGuidesEs.myListsCount!(n).toLowerCase()).toContain(es.saved!.toLowerCase());
    }
    for (const w of [...Object.values(G.toolWords), ...Object.values(es)]) expect(w).not.toMatch(/—|!/);
  });
});

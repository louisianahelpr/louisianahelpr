/**
 * Fix queue 2026-12-03, Q5-128 (gift guides, part 1 of GiftGuides). One test per finding, named with its id.
 *
 * @mutate src/content/guideSearchPages.mjs |   return [...new Set([...first, ...turns, ...same])].slice(0, n); |   return [...new Set([...first, ...same])].slice(0, n);
 * @mutate src/pages/info/giftGuides/GuideSearchLinks.tsx |   if (isKidsTheme(slug)) { |   if (false) {
 * @mutate src/content/themeGuideSearch.mjs |   const lead = everydayWords(THEME_INTRO_LEAD[theme] ?? |   const lead = everydayWords(undefined ??
 * @mutate src/content/giftGuideIndex.ts | lead: THEME_GUIDE_LEADS[slug] ?? "the" })), | lead: "the" })),
 * @mutate src/content/giftGuidePickNotes.ts |   "Yoto Sing with Numberblocks Audio Card": { needs: "yoto" }, |   "Yoto Sing with Numberblocks Audio Card (x)": { needs: "yoto" },
 * @mutate src/content/giftGuidePickNotes.ts | return "plays" in note && note.guide !== guide ? null : note; | return note;
 */
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { searchPageBySlug, searchPageSiblings } from "@/content/guideSearchPages.mjs";
import { PrimeTrialLink } from "@/components/giftGuides/PrimeTrialLink";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { GuideSearchLinks, GUIDE_SEARCH_CSS } from "@/pages/info/giftGuides/GuideSearchLinks";
import { themeGuideSearch } from "@/content/themeGuideSearch.mjs";
import { PickRow, splitNeeds } from "@/pages/info/giftGuides/GiftGuideView";
import { GUIDE_INDEX } from "@/content/giftGuideIndex";
import { giftGuidesEs as ES } from "@/content/giftGuidesEs";
import numberblocks from "@/content/giftGuidePicks/numberblocks.json";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { giftGuides as G } from "@/content/giftGuides";

const root = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

afterEach(cleanup);

describe("Q5-128", () => {
  it("V-045: a mixed page's 'More gift searches' take turns across its guides, and read as links", () => {
    for (const slug of ["secret-santa-gifts-under-25", "stocking-stuffers-under-10", "louisiana-christmas-gifts"]) {
      const sibs = searchPageSiblings(searchPageBySlug(slug)!);
      const herOnly = sibs.filter((p) => p.guides.length === 1 && p.guides[0] === "her").length;
      expect(herOnly, slug).toBeLessThanOrEqual(Math.ceil(sibs.length / 2));
      expect(sibs.some((p) => p.guides.length === 1 && p.guides[0] === "him"), slug).toBe(true);
    }
    // A single-guide page keeps its own guide's searches.
    expect(searchPageSiblings(searchPageBySlug("gifts-for-her-under-25")!).every((p) => p.guides.includes("her"))).toBe(true);
    expect(GUIDE_SEARCH_CSS).toMatch(/\.gg-searches \.gg-also-list a\{text-decoration:underline/);
  });

  it("V-498 V-522: the Prime line says the gifts ship from Amazon and that it is an affiliate link", () => {
    const pick = { name: "Mug", href: "https://www.amazon.com/dp/X?tag=louisianahelpr-20", store: "amazon" } as CatalogPick;
    const { container } = render(<PrimeTrialLink picks={[pick]} />);
    const line = container.querySelector("[data-gift-prime-trial]")!;
    expect(line.textContent).toBe("Some of these gifts ship from Amazon. Try Prime free for faster holiday delivery (affiliate link)");
    expect(line.querySelector("a")!.textContent).toBe("Try Prime free for faster holiday delivery");
  });

  it("V-505: every guide page but Kids and the 25 Days sponsors opens with the phone's menu tip, not only Her and Him", () => {
    const view = read("src/pages/info/giftGuides/GiftGuideView.tsx");
    expect(view).toContain('{guide.slug !== "kids" && guide.slug !== SPONSORS_PAGE && <GuidesMenuHint />}');
    expect(view).not.toContain("MENU_HINT_GUIDES.has(guide.slug)");
  });

  it("V-509: the KPop guide says it is a Netflix movie", () => {
    const r = themeGuideSearch("KPop Demon Hunters", [{ name: "Huntrix Plush", price: 20, priceAt: "2026-12-01", store: "Walmart" }], 1, "2026-12-03");
    expect(r!.intro.startsWith("Gifts for fans of the Netflix movie KPop Demon Hunters")).toBe(true);
    const other = themeGuideSearch("Bluey", [{ name: "Bluey Plush", price: 20, priceAt: "2026-12-01", store: "Walmart" }], 1, "2026-12-03");
    expect(other!.intro.startsWith("Bluey Christmas gifts for kids")).toBe(true);
    // At the top of the page: the banner's italic lead (where "the" sits on every theme guide) says it, no subtitle.
    expect(GUIDE_INDEX.find((g) => g.slug === "kpop-demon-hunters")!.lead).toBe("the Netflix movie");
    expect(GUIDE_INDEX.find((g) => g.slug === "bluey")!.lead).toBe("the");
    expect(ES.guideLead!("the Netflix movie")).toBe("la película de Netflix");
  });

  it("V-495: a kids' theme guide ends with the other kids' theme guides (phone only)", () => {
    render(<MemoryRouter><GuideSearchLinks slug="bluey" /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: G.moreKidsGuides })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Monster Jam" }).getAttribute("href")).toBe("/gift-guides/monster-jam");
    expect(screen.queryByRole("link", { name: "Bluey" })).toBeNull();
    expect(GUIDE_SEARCH_CSS).toContain("@media (min-width:768px){.gg-more-kids{display:none}}");
  });

  it("V-517: what a gift needs to work gets its own line under the name", () => {
    expect(splitNeeds("tonies Numberblocks Tonieplay Game (needs Toniebox 2)")).toEqual({ base: "tonies Numberblocks Tonieplay Game", what: "Toniebox 2" });
    expect(splitNeeds("Yoto Mini Audio Player")).toBeNull();
    expect(G.needsLine("Toniebox 2")).toBe("Needs Toniebox 2 (sold separately)");
    expect(GIFT_GUIDES_CSS).toContain(".gg-list .gg-nm-needs{grid-column:1/-1;grid-row:2}");
  });

  it("V-517: every tonies or Yoto figure or card on the Numberblocks page shows a Needs line, and each player says what it plays", () => {
    const picks = (numberblocks as { picks: CatalogPick[] }).picks;
    const row = (p: CatalogPick, guide?: string) => {
      const c = render(<MemoryRouter><ol><PickRow pick={p} guide={guide} /></ol></MemoryRouter>).container;
      const out = { needs: c.querySelector("[data-gift-needs]")?.textContent ?? null, plays: c.querySelector("[data-gift-plays]")?.textContent ?? null };
      cleanup();
      return out;
    };
    const isPlayer = (name: string) => /player|toniebox 2 starter/i.test(name);
    const addOns = picks.filter((p) => /\btonies?\b|yoto/i.test(p.name) && !isPlayer(p.name));
    expect(addOns.map((p) => p.name).sort()).toEqual(["Yoto Sing with Numberblocks Audio Card", "tonies Numberblocks Pocket Tonies", "tonies Numberblocks Tonieplay Game (needs Toniebox 2)"]);
    expect(addOns).toHaveLength(3);
    for (const p of addOns) expect(row(p, "numberblocks").needs, p.name).toMatch(/^Needs .+ \(sold separately\)$/);
    const byName = (n: string) => picks.find((p) => p.name === n)!;
    expect(row(byName("tonies Numberblocks Pocket Tonies"), "numberblocks").needs).toBe("Needs a Toniebox (sold separately)");
    expect(row(byName("Yoto Sing with Numberblocks Audio Card"), "numberblocks").needs).toBe("Needs a Yoto player (sold separately)");
    expect(row(byName("Toniebox 2 Starter Set, My First Farm"), "numberblocks")).toEqual({ needs: null, plays: "Plays the Numberblocks tonies" });
    expect(row(byName("Yoto Mini Audio Player"), "numberblocks")).toEqual({ needs: null, plays: "Plays the Numberblocks Yoto card" });
    // A player shown anywhere else (the Yoto Mini is also a dupe) does not claim the Numberblocks card.
    expect(row(byName("Yoto Mini Audio Player")).plays).toBeNull();
    // Spanish twins for every new word.
    expect(Object.keys(ES.needsWhat!)).toEqual(Object.keys(G.needsWhat));
    expect(Object.keys(ES.playsLine!)).toEqual(Object.keys(G.playsLine));
  });
});

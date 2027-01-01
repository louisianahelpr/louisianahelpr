/**
 * Fix queue 12-03 (2026-12-03), unit Q3-02 (gift guides, 25 Days, Holiday). One test per finding, named with its id.
 *
 * @mutate src/content/sponsorPage.ts |     primaryCta: "Donate a prize 🎁", |     primaryCta: "Join the Giveaways 🎁",
 * @mutate src/components/sponsor/Sections.tsx | data-testid="sponsor-enter-here"><a href={C.links.facebookPage} | data-testid="sponsor-enter-here"><a href={C.links.website}
 * @mutate src/content/sponsorPage.ts | title: "Listed on our 25 Days page", body: "Your name and prize on our 25 Days page all month, linked to your page." | title: "Featured on our sponsor wall", body: "Your logo on the 25 Days page all month, linked to your site."
 * @mutate src/components/sponsor/Sections.tsx | <p className="lh25-hosted" data-testid="entrant-hosted-by">{E.hostedBy} <Link to="/" data-lh25-hosted-home="">{E.hostedLink}</Link></p> | {null}
 * @mutate src/content/giftGuideFun1120.ts | Budgets and Bought marks stay private. Gift ideas you type or paste are sent to us so we can find a shop link. | Only you can see this list.
 * @mutate src/lib/seoBodies.mjs | add gift ideas and mark what you've bought. Free, no sign-up.", | add gift ideas and mark what you've bought. Your planner stays private.",
 * @mutate src/lib/publicPageMeta.mjs | ogDescription:\n      "Give a prize this December | ogDescription:\n      "Join the giveaways this December
 * @mutate src/pages/info/giftGuides/AnyStoreAdd.tsx |       <p className="gg-price-note" data-anystore-seen="">{WISH.anySeenByUs}</p> | {null}
 * @mutate src/lib/sponsor/lineup.ts | prizes: dedupePrizes([...prizes]) | prizes: [...prizes]
 * @mutate src/content/giftGuideFun1120.ts |   santaLead: "Free, no sign-up. | santaLead: "
 * @mutate src/content/giftGuides.ts | Free to enter. Win gifts from local businesses and brands, with a new giveaway every day from December 1 to 25. | Free to enter: a new Louisiana giveaway every day, December 1 to 25.
 * @mutate src/content/giftGuides.ts |   if (live.length === 0) return { show: false, offer: null }; |   if (live.length === 0) return { show: true, offer: null };
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | {codeInfo?.offer ? G.codeChipOffer(code, codeInfo.offer) : G.codeChip(code)} | {G.codeChip(code)}
 * @mutate src/content/sponsorPage.ts |     dayCount: { one: "{n} brand", many: "{n} brands", none: "Open" }, |     dayCount: { one: "{n} brand joined", many: "{n} brands joined", none: "Open" },
 * @mutate src/pages/sponsor/sponsor.css | .lh25-calendar { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); | .lh25-calendar { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       <GuideAbout picks={picks.slice(0, upTo)} /> | {null}
 * @mutate src/components/giftGuides/PickPrice.tsx | {days.length > 0 && <>{" "}{G.guidePricesAbout(days[0], days[days.length - 1])}</>} | {null}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { sponsorPage as C } from "@/content/sponsorPage";
import { BrandGets, EntrantHero, Hero, publicPartners } from "@/components/sponsor/Sections";
import { dayTileLabel } from "@/components/sponsor/ClaimSection";
import { dedupePrizes } from "@/lib/sponsor/prizeText";
import { FUN_WORDS } from "@/content/giftGuideFun1120";
import { WISH } from "@/content/giftWishList";
import { NOINDEX_PAGE_META, PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { infoPageBody } from "@/lib/seoBodies.mjs";
import { giftGuides as G, pickCodeOffer } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { GuideAbout } from "@/components/giftGuides/PickPrice";
import type { CatalogPick } from "@/content/giftGuideCatalog";

const ROOT = resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");
const code = (rel: string) => blankComments(read(rel));
const prizes = () => C.lineup.days.flatMap((d) => d.partners.map((p) => p.prize));

describe("Q3-02: gift guides, 25 Days and Holiday", () => {
  it("V-581 FTU-1475: the brand buttons say Donate a prize, the form says it's for businesses, and an entrant is pointed to Facebook", () => {
    // While December days are left; after them the hero asks for next December (afterChristmas1226.test.tsx).
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    render(<MemoryRouter><Hero greetingBrand={null} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Donate a prize 🎁" })).toBeTruthy();
    const enter = screen.getByTestId("sponsor-enter-here").querySelector("a");
    expect(enter?.textContent).toBe("Here to enter? Entry details are on our Facebook page →");
    expect(enter?.getAttribute("href")).toBe(C.links.facebookPage);
    expect(C.claim.title).toBe("Sign up your business");
    expect(C.finalCta.button).toBe("Donate a prize");
    const words = JSON.stringify({ hero: C.hero, claim: C.claim, finalCta: C.finalCta });
    expect(words).not.toMatch(/join the giveaways/i);
    const meta = NOINDEX_PAGE_META["/sponsor"];
    expect(meta.description).toBe(`${C.hero.subhead} No fees, no contracts.`);
    expect(meta.ogDescription).toBe(meta.description);
  });

  it("FTU-1470 FTU-1095: What your brand gets no longer promises a sponsor wall nobody is on", () => {
    render(<MemoryRouter><BrandGets /></MemoryRouter>);
    expect(screen.getByText("Listed on our 25 Days page")).toBeTruthy();
    expect(JSON.stringify(C.brandGets)).not.toMatch(/sponsor wall|your logo/i);
  });

  it("V-568: the /25days hero says who runs it up top and links home", () => {
    render(<MemoryRouter><EntrantHero enterUrl={C.links.facebookPage} /></MemoryRouter>);
    const hosted = screen.getByTestId("entrant-hosted-by");
    expect(hosted.textContent).toContain("Louisiana Helpr is a Delcambre, LA site for hiring local help and buying and selling with neighbors.");
    expect(hosted.querySelector("a")?.getAttribute("href")).toBe("/");
    expect(hosted.querySelector("a")?.textContent).toBe("Visit Louisiana Helpr →");
  });

  it("FTU-1013: the planner no longer says only you can see it, and the any-store box says we see what's typed", () => {
    expect(FUN_WORDS.plannerLead).not.toMatch(/only you can see/i);
    expect(FUN_WORDS.plannerLead).toContain("Gift ideas you type or paste are sent to us so we can find a shop link.");
    expect(PUBLIC_PAGE_META["/gift-guides/planner"].description).not.toMatch(/private/i);
    const seoBody = infoPageBody("/gift-guides/planner");
    expect(seoBody).toContain("add gift ideas and mark what you&#39;ve bought. Free, no sign-up.");
    expect(seoBody).not.toMatch(/private/i);
    expect(WISH.anySeenByUs).toBe("We see what you type or paste here, and the list's first name, so we can add a shop link.");
    expect(code("src/pages/info/giftGuides/AnyStoreAdd.tsx")).toContain("{WISH.anySeenByUs}");
  });

  it("FTU-1477: no prize line carries a winner count or a per-day note, and a brand's two wordings of one prize show once", () => {
    const leaks = prizes().filter((p) => /\(one (per|each|set each) |\bwinners\b|\(ships to winner/i.test(p));
    expect(leaks).toEqual([]);
    expect(prizes().length).toBeGreaterThan(190);
    const mind = publicPartners().find((p) => p.brand === "Mind the Skin Labs");
    expect(mind?.prizes).toEqual(["1 pack Signal (pre-flare patch) + 1 pack Surge (active-flare patch)"]);
    expect(dedupePrizes(["A + B", "A (big) + B (small)", "C"])).toEqual(["A (big) + B (small)", "C"]);
  });

  it("V-529: the Secret Santa lead says it's free with no sign-up and how people get their match, and the privacy line sits above the button", () => {
    expect(FUN_WORDS.santaLead.startsWith("Free, no sign-up.")).toBe(true);
    expect(FUN_WORDS.santaLead).toContain("you get one private link per person to text or message them. Only they can see their match");
    const santa = code("src/pages/info/giftGuides/fun/SecretSanta.tsx");
    const note = santa.indexOf("data-santa-keep-note"); // PUB-11: the real day (santaKeepUntil)
    expect(note).toBeGreaterThan(santa.indexOf("{W.santaLead}"));
    expect(note).toBeLessThan(santa.indexOf("data-santa-draw"));
  });

  it("V-484: the guides' 25 Days box says it's free, what you can win and where entering happens, in English and Spanish", () => {
    expect(G.giveaways.body).toContain("Free to enter. Win gifts from local businesses and brands");
    expect(G.giveaways.body).toContain("How to enter is on our Facebook post.");
    expect(giftGuidesEs.giveaways?.body).toContain("Gane regalos de negocios y marcas locales");
  });

  it("V-028: a pick's code chip says what the code gives, and a code that ended is hidden", () => {
    expect(pickCodeOffer("LEXILOMBAS20", "2026-12-07")).toEqual({ show: true, offer: "20% off" });
    expect(G.codeChipOffer("LEXILOMBAS20", "20% off")).toBe("20% off with code LEXILOMBAS20");
    expect(pickCodeOffer("CYBER20", "2026-12-07").show).toBe(false);
    expect(pickCodeOffer("CYBER20", "2026-12-01")).toEqual({ show: true, offer: "20% off sitewide" });
    expect(pickCodeOffer("NOT-IN-FILE", "2026-12-07")).toEqual({ show: true, offer: null });
    const view = code("src/pages/info/giftGuides/GiftGuideView.tsx");
    expect(view).toContain("G.codeChipOffer(code, codeInfo.offer)");
    expect(view).toContain("gg-bdg-code whitespace-nowrap");
  });

  it("V-586: the calendar says to tap days, tiles read '8 brands', and a phone shows 4 tiles a row", () => {
    expect(C.claim.intro.startsWith("Tap any day still to come")).toBe(true);
    expect(dayTileLabel(8, null).label).toBe("8 brands");
    expect(dayTileLabel(1, null).label).toBe("1 brand");
    const css = read("src/pages/sponsor/sponsor.css");
    expect(css).toMatch(/\.lh25-calendar \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
    const wide = css.slice(css.indexOf("@media (min-width: 640px) {"));
    expect(wide.indexOf(".lh25-calendar { gap: 10px; grid-template-columns: repeat(5, minmax(0, 1fr)); }")).toBeGreaterThan(0);
  });
  it("V-011 V-024: a guide's list opens with who picked the gifts, where a tap goes and what ~$24 means, in English and Spanish", () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
    const pick: CatalogPick = { name: "Cozy throw", href: "https://walmrt.us/abc", store: "store-walmart", line: "", price: 24.4, priceAt: today };
    const { container } = render(<GuideAbout picks={[pick, { ...pick, name: "b", price: undefined, priceAt: undefined }]} />);
    const line = container.querySelector("[data-gift-guide-about]")?.textContent ?? "";
    expect(line.startsWith("Gift ideas picked by Louisiana Helpr. Tap a gift to buy it from the store that sells it.")).toBe(true);
    expect(line).toContain('"~$24" means about $24. Prices checked ');
    expect(line).not.toMatch(/\u2014/);
    // No price on any row: the price part stays off; an empty list draws nothing.
    expect(render(<GuideAbout picks={[{ ...pick, price: undefined, priceAt: undefined }]} />).container.textContent).toBe(G.guideAbout);
    expect(render(<GuideAbout picks={[]} />).container.innerHTML).toBe("");
    expect(giftGuidesEs.guideAbout).toMatch(/^Ideas de regalo escogidas por Louisiana Helpr\./);
    expect(giftGuidesEs.guidePricesAbout?.("2026-12-02", "2026-12-02")).toContain('"~$24" quiere decir unos $24.');
    // The guide view draws it before its sections.
    const view = code("src/pages/info/giftGuides/GiftGuideView.tsx");
    expect(view.indexOf("<GuideAbout picks={picks.slice(0, upTo)} />")).toBeGreaterThan(0);
    expect(view.indexOf("<GuideAbout picks={picks.slice(0, upTo)} />")).toBeLessThan(view.indexOf("draw(0, upTo)}"));
  });
});

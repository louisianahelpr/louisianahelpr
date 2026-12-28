/**
 * Audit 12-27 PUB-01: on January 1 every gift guide price vanished at once (the newest check was 30 days old), the price
 * sections and Sort went with them, and the pages still promised "Every pick shows its price". An older price now stays,
 * with the day it was checked, is never an Offer in the page data, and the promise says what is true.
 *
 * @mutate src/components/giftGuides/PickPrice.tsx | {!pickPriceCurrent(pick.price, pick.priceAt, today) && <span | {false && <span
 * @mutate src/lib/pickPriceShown.mjs | => priceAge(price, priceAt, today) >= 0; | => pickPriceCurrent(price, priceAt, today);
 * @mutate src/lib/guideQa.mjs | const on = pickPriceCurrent(p.price, p.priceAt, today) ? "" : | const on = p ? "" :
 * @mutate src/content/themeGuideSearch.mjs | priced.every((p) => pickPriceCurrent(p.price, p.priceAt, today)) | priced.length > 0
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-list .gg-nm .gg-nm-meta:has(.gg-price-day), |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { loadAllGuidePicks, searchItemPrice, type CatalogPick } from "@/content/giftGuideCatalog";
import { giftGuidesEs as GIFT_GUIDE_WORDS_ES } from "@/content/giftGuidesEs";
import { qaEs } from "@/content/giftGuidesEsQa";
import { SEARCH_PAGES } from "@/content/guideSearchPages.mjs";
import { GUIDE_SEARCH, guideSearchDescription } from "@/content/guideSearch.mjs";
import { themeGuideSearch } from "@/content/themeGuideSearch.mjs";
import { giftGuideItemListLd, giftGuidesLandingBody } from "@/lib/seoBodies.mjs";
import { catalogGuideQa } from "@/lib/guideQa.mjs";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { pickPriceCurrent, pickPriceShown } from "@/lib/pickPriceShown.mjs";
import { PickPrice } from "@/components/giftGuides/PickPrice";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
import GiftGuides from "@/pages/info/GiftGuides";

const JAN2 = "2027-01-02";
const pick: CatalogPick = { name: "Cozy throw", href: "https://walmrt.us/abc", store: "store-walmart", line: "", price: 24.4, priceAt: "2026-12-01" };
const priceOn = (day: string, p = pick) => {
  vi.setSystemTime(new Date(`${day}T18:00:00Z`));
  const text = render(<PickPrice pick={p} />).container.textContent;
  cleanup();
  return text;
};

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("PUB-01: an older price keeps its day", () => {
  it("reads plain for 30 days, then with the day it was checked, and the year once it is another year", () => {
    expect(priceOn("2026-12-31")).toBe("~$24");
    expect(priceOn("2026-12-31", { ...pick, priceAt: "2026-11-24" })).toBe("~$24 on Nov 24");
    expect(priceOn(JAN2)).toBe("~$24 on Dec 1, 2026");
    expect(priceOn(JAN2, { ...pick, price: undefined })).toBe("");
    expect(GIFT_GUIDE_WORDS_ES.priceOnDay?.("2026-12-01", JAN2)).toBe("el 1 dic 2026");
    expect(searchItemPrice(["Throw", "her", 24.4, "2026-12-01"], JAN2)).toBe("~$24 on Dec 1, 2026");
  });

  it("on January 2 Gifts for Her still has its price sections and its Sort, and no price reads as today's", async () => {
    await loadAllGuidePicks();
    vi.setSystemTime(new Date(`${JAN2}T18:00:00Z`));
    const { container } = render(
      <MemoryRouter initialEntries={["/gift-guides/her"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    await screen.findAllByText(/^on [A-Z][a-z]{2} \d+, 2026$/, { exact: false });
    const prices = [...container.querySelectorAll("li[data-gift-pick] [data-gift-price]")];
    expect(prices.length).toBeGreaterThan(20);
    expect(prices.filter((p) => !p.querySelector("[data-gift-price-day]"))).toEqual([]);
    expect(container.querySelector("[data-gift-sort-button]")).not.toBeNull();
    const heads = [...container.querySelectorAll("[data-gift-section-toggle]")].map((t) => t.getAttribute("data-gift-section-toggle"));
    expect(heads).toContain("under-25");
    expect(heads).not.toContain("price-soon");
  });

  // Seen on the January 2 pictures at 375: "on Nov 24, 2026" ran over the hearts, the carts and the next Top 10 card.
  it("a price with its day has its own line, never the narrow price column", () => {
    const rule = GIFT_GUIDES_CSS.split("}").find((r) => r.includes(".gg-list .gg-nm .gg-nm-meta:has(.gg-price-day)")) ?? "";
    expect(rule).toContain("grid-column:1/-1;grid-row:auto;");
    expect(GIFT_GUIDES_CSS).toContain(".gg-top10 .gg-price-day{display:block}");
  });

  it("the page data offers only a current price", () => {
    const guide = { name: "Her", indexed: true, count: 1, picks: [[pick.name, "Walmart", pick.href, { price: 24.4, priceAt: pick.priceAt }] as [string, string, string, { price: number; priceAt: string }]] };
    expect(JSON.stringify(giftGuideItemListLd("her", guide, "2026-12-02"))).toContain('"Offer"');
    expect(JSON.stringify(giftGuideItemListLd("her", guide, JAN2))).not.toContain('"Offer"');
    expect(pickPriceShown(24.4, "2026-12-01", JAN2)).toBe(true);
    expect(pickPriceCurrent(24.4, "2026-12-01", JAN2)).toBe(false);
    expect(pickPriceShown(24.4, "2027-01-03", JAN2)).toBe(false);
  });

  it("the questions name the day of an older price, in both languages, and a theme drops its undated range", () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({ name: `Soft Thing ${i}`, price: 12 + i, priceAt: "2026-12-01", store: "Walmart" }));
    const qa = catalogGuideQa("her", rows, JAN2).find((x) => x.q.includes("under $25"))!;
    expect(qa.a).toContain("Soft Thing 0 (~$12 on Dec 1, 2026)");
    expect(qaEs.item!(qa).a).toContain("Soft Thing 0 (~$12 el 1 de diciembre de 2026)");
    const words = (day: string) => JSON.stringify(themeGuideSearch("Bluey", rows, 3, day));
    expect(words("2026-12-02")).toContain("$12 to $14");
    expect(words(JAN2)).not.toContain("$12");
  });
});

describe("PUB-01: the promise is true on any day", () => {
  it("no guide says each gift shows its price as if it were today's", () => {
    const said = [
      ...SEARCH_PAGES.flatMap((p) => [p.description, p.intro, p.title]),
      ...Object.values(GUIDE_SEARCH).map((g) => g.intro),
      ...Object.keys(GUIDE_SEARCH).flatMap((s) => [guideSearchDescription(s, 224, "") ?? "", guideSearchDescription(s, 224, "Mug") ?? ""]),
      ...Object.values(PUBLIC_PAGE_META).flatMap((m) => [m.description, m.ogDescription ?? ""]),
      giftGuidesLandingBody([]),
      readFileSync("public/llms.txt", "utf8"),
    ];
    expect(said.length).toBeGreaterThan(60);
    expect(said.filter((s) => /(shows?|with) its price|all cost under|guides? cost under/i.test(s))).toEqual([]);
  });
});

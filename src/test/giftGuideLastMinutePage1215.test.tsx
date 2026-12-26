/**
 * The "Last-minute Christmas gifts" page (owner Tue 2026-12-15 ~8:45 PM, via the lead: "get affiliate sales up before
 * Christmas shipping cutoffs ... a Last-minute gifts guide page ... like the existing Her/Him/Kids gift guides").
 * Checked here:
 *   - it is a search page over Her, Him and Kids (guideSearchPages.mjs), so it reuses only picks already on those guides
 *     (same links; guideSearchPages1123.test.ts checks the subset, the head, the pre-JS body and the sitemap);
 *   - its picks sit in the groups in order (lead 2026-12-21: E-gift cards, Free pickup at Walmart, Under $25, then Fast
 *     shipping (check the date), since most standard shipping cutoffs have passed), each by data the pick carries: Amazon $25+ arrives, Walmart $25+ pickup, any under $25 under-25; each
 *     group at most its max, her, him and kids taking turns; every Amazon link carries tag=louisianahelpr-20;
 *   - no line promises a date or names a passed order-by day: cutoffs have passed, check the store's own page;
 *   - the page draws its groups (not price sections), the empty gift-cards group as its heading and line;
 *   - Her, Him, Kids and the hub (lead 2026-12-21) open with the card linking it, and the guides menu lists it, Dec 15-25
 *     in Louisiana only.
 *
 * @mutate src/content/guideSearchView.ts | return page.groups ? inGroups(page, matched) : matched.map(([, p]) => p); | return matched.map(([, p]) => p);
 * @mutate src/content/guideSearchPages.mjs |   return AMAZON_STORES.includes(pick.store) ? "arrives" : "pickup"; |   return AMAZON_STORES.includes(pick.store) ? "pickup" : "arrives";
 * @mutate src/pages/info/giftGuides/LastMinuteCard.tsx |   if (!(LAST_MINUTE_CARD_GUIDES.includes(slug) \|\| slug === LAST_MINUTE_HUB) \|\| !lastMinuteOn(now)) return null; |   if (!(LAST_MINUTE_CARD_GUIDES.includes(slug) \|\| slug === LAST_MINUTE_HUB)) return null;
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |   const sortable = !grouped && ( |   const sortable = (
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx |       <LastMinuteCard slug={LAST_MINUTE_HUB} /> |       {null}
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx | {lastMinuteOn(new Date()) && <li><Link to={`/gift-guides/${LAST_MINUTE_PAGE}`} | {false && <li><Link to={`/gift-guides/${LAST_MINUTE_PAGE}`}
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { guideBySlug, loadAllGuidePicks, newSlugFor } from "@/content/giftGuideCatalog";
import { AMAZON_STORES, LAST_MINUTE_GROUPS, lastMinuteGroupOf, searchPageBySlug } from "@/content/guideSearchPages.mjs";
import { searchGuide, searchPagePicks } from "@/content/guideSearchView";
import { LAST_MINUTE_PAGE } from "@/content/giftGuideShipping";
import { shownDollars } from "@/lib/pickPriceShown.mjs";
import { giftGuides as G } from "@/content/giftGuides";
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
import GiftGuides from "@/pages/info/GiftGuides";
import { GiftGuideView } from "@/pages/info/giftGuides/GiftGuideView";
import { GiftGuidesMenu } from "@/pages/info/giftGuides/GiftGuidesSidebar";
import { resetGiftListForTests } from "@/pages/info/giftGuides/giftList";

beforeAll(async () => {
  await loadAllGuidePicks();
}, 60_000);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetGiftListForTests();
});

const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
};
const page = () => searchPageBySlug(LAST_MINUTE_PAGE)!;
const picks = () => searchPagePicks(page(), (s) => guideBySlug(s)?.picks ?? [], null);
const ORDER = ["gift-cards", "pickup", "under-25", "arrives"];

describe("last-minute Christmas gifts page (owner 12-15)", () => {
  // Its December words; from December 26 it shows others (SEO-10, afterChristmas1226.test.tsx).
  beforeEach(() => at("2026-12-20T18:00:00Z"));

  it("is a search page over Her, Him and Kids with its SEO words", () => {
    const p = page();
    expect(p).not.toBeNull();
    expect(p.guides).toEqual(["her", "him", "kids"]);
    expect(p.groups).toBe(true);
    expect(p.title.toLowerCase()).toContain("last-minute christmas gifts in louisiana");
    expect(p.description.toLowerCase()).toContain("last-minute christmas gifts");
    expect(LAST_MINUTE_GROUPS.map((g) => g.id)).toEqual(ORDER);
    expect(Object.keys(G.lastMinute.groups)).toEqual(ORDER);
    // The old last-minute guides' links open it.
    expect(newSlugFor("last-minute-gifts")).toBe(LAST_MINUTE_PAGE);
  });

  it("lays its picks out in the groups, in order, each by the pick's own data and within its max", () => {
    const all = picks();
    // Inventory floor: a real page, every group with gifts but gift cards (no guide lists one today).
    expect(all.length).toBeGreaterThan(40);
    const ids = all.map((p) => p.sectionId!);
    const firstAt = (id: string) => ids.indexOf(id);
    const seen = ORDER.filter((id) => ids.includes(id));
    expect(seen).toEqual(["pickup", "under-25", "arrives"]);
    for (let i = 1; i < seen.length; i++) expect(firstAt(seen[i])).toBeGreaterThan(ids.lastIndexOf(seen[i - 1]));
    for (const g of LAST_MINUTE_GROUPS) expect(ids.filter((x) => x === g.id).length, g.id).toBeLessThanOrEqual(g.max);
    for (const p of all) {
      expect(["amazon", "store-amazon", "store-walmart"], p.name).toContain(p.store);
      expect(lastMinuteGroupOf(p), p.name).toBe(p.sectionId);
      expect(p.section, p.name).toBe(G.lastMinute.groups[p.sectionId as keyof typeof G.lastMinute.groups].title);
      if (p.sectionId === "arrives") expect(AMAZON_STORES, p.name).toContain(p.store);
      if (p.sectionId === "pickup") expect(p.store, p.name).toBe("store-walmart");
      if (p.sectionId === "under-25") expect(shownDollars(p.price), p.name).toBeLessThan(25);
      else expect(shownDollars(p.price), p.name).toBeGreaterThanOrEqual(25);
      if (/^https:\/\/(www\.)?amazon\.com\//.test(p.href)) expect(p.href, p.name).toContain("tag=louisianahelpr-20");
    }
    // Her, him and kids take turns: each guide has picks in the arrives group.
    const arrives = new Set(all.filter((p) => p.sectionId === "arrives").map((p) => `${p.href} ${p.name}`));
    for (const g of ["her", "him", "kids"]) expect(guideBySlug(g)!.picks.some((p) => arrives.has(`${p.href} ${p.name}`)), g).toBe(true);
  });

  it("promises no date and names no passed order-by day: cutoffs have passed, check the store's own page", () => {
    const words = [page().intro, page().description, G.lastMinute.cardBody, ...Object.values(G.lastMinute.groups).flatMap((g) => [g.title, g.line])].join(" ");
    // Lead 2026-12-21: "Order by Dec 18-20" went stale on Dec 21; no line names an order-by day or "arrives by".
    expect(words).not.toMatch(/order by dec|arrives by christmas|guarantee/i);
    expect(words).not.toMatch(/\u2014|y'all/i);
    expect(page().intro).toMatch(/shipping cutoffs for Christmas have passed/);
    expect(page().intro).toMatch(/store's own page/);
    expect(G.lastMinute.cardBody).toMatch(/shipping cutoffs have passed/);
    expect(G.lastMinute.groups.arrives.line).toMatch(/shipping cutoffs have passed/);
    expect(G.lastMinute.groups["gift-cards"].line).toMatch(/e-gift cards that arrive by email/);
  });

  it("draws its groups with their lines, the empty gift-cards group too, and no price sections or price sort", () => {
    const guide = searchGuide(LAST_MINUTE_PAGE, null)!;
    expect(guide.view?.groups).toBe(true);
    const { container } = render(<MemoryRouter><GiftGuideView guide={guide} /></MemoryRouter>);
    const heads = [...container.querySelectorAll("section[data-gift-section]")].map((s) => s.getAttribute("data-gift-section"));
    expect(heads).toEqual(ORDER.map((id) => G.lastMinute.groups[id as keyof typeof G.lastMinute.groups].title));
    for (const id of ORDER) expect(container.querySelector(`[data-gift-group-line="${id}"]`)?.textContent, id).toBe(G.lastMinute.groups[id as keyof typeof G.lastMinute.groups].line);
    expect(container.querySelector('[data-gift-group-empty="gift-cards"]')).not.toBeNull();
    expect(container.querySelectorAll("li[data-gift-pick]").length).toBe(picks().length);
    expect(container.querySelector("[data-gift-section-toggle]")).toBeNull();
  });

  it("Her, Him and Kids open with the card to it from Dec 15 to 25, never after", () => {
    at("2026-12-16T18:00:00Z");
    for (const slug of ["her", "him", "kids"]) {
      const { container, unmount } = render(<MemoryRouter><GiftGuideView guide={guideBySlug(slug)!} /></MemoryRouter>);
      const link = container.querySelector("[data-gift-last-minute-card] a[data-gift-last-minute-link]");
      expect(link?.getAttribute("href"), slug).toBe(`/gift-guides/${LAST_MINUTE_PAGE}`);
      // Prominent: the card comes before the first gift.
      const card = container.querySelector("[data-gift-last-minute-card]")!;
      const first = container.querySelector("li[data-gift-pick]")!;
      expect(card.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING, slug).toBeTruthy();
      unmount();
    }
    at("2026-12-26T18:00:00Z");
    const { container } = render(<MemoryRouter><GiftGuideView guide={guideBySlug("her")!} /></MemoryRouter>);
    expect(container.querySelector("[data-gift-last-minute-card]")).toBeNull();
  });

  it("the hub opens with the card to it from Dec 15 to 25 (lead 2026-12-21), above the greeting; never after", async () => {
    at("2026-12-21T19:40:00Z");
    const on = render(<MemoryRouter initialEntries={["/gift-guides"]}><Routes><Route path="/gift-guides" element={<GiftGuides />} /></Routes></MemoryRouter>).container;
    const card = await vi.waitFor(() => on.querySelector("[data-gift-landing] [data-gift-last-minute-card]")!, { timeout: 10_000 });
    expect(card.querySelector("a[data-gift-last-minute-link]")?.getAttribute("href")).toBe(`/gift-guides/${LAST_MINUTE_PAGE}`);
    const landing = on.querySelector("[data-gift-landing]")!;
    expect(landing.firstElementChild, "the card leads the hub").toBe(card);
    cleanup();
    at("2026-12-26T18:00:00Z");
    const off = render(<MemoryRouter initialEntries={["/gift-guides"]}><Routes><Route path="/gift-guides" element={<GiftGuides />} /></Routes></MemoryRouter>).container;
    await vi.waitFor(() => expect(off.querySelector("[data-gift-landing]")).not.toBeNull(), { timeout: 10_000 });
    expect(off.querySelector("[data-gift-last-minute-card]")).toBeNull();
  }, 20_000);

  it("the guides menu lists it Dec 15-25 and marks it open on its page", () => {
    at("2026-12-16T18:00:00Z");
    const on = render(<MemoryRouter><GiftGuidesMenu active={searchGuide(LAST_MINUTE_PAGE, null)} /></MemoryRouter>).container;
    const row = on.querySelector("[data-gift-side-last-minute]");
    expect(row?.getAttribute("href")).toBe(`/gift-guides/${LAST_MINUTE_PAGE}`);
    expect(row?.getAttribute("aria-current")).toBe("page");
    cleanup();
    at("2026-12-26T18:00:00Z");
    expect(render(<MemoryRouter><GiftGuidesMenu active={null} /></MemoryRouter>).container.querySelector("[data-gift-side-last-minute]")).toBeNull();
  });

  it("opens at /gift-guides/last-minute-christmas-gifts with its banner and no price sort", async () => {
    at("2026-12-16T18:00:00Z");
    const { container } = render(
      <MemoryRouter initialEntries={[`/gift-guides/${LAST_MINUTE_PAGE}`]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    expect((await screen.findAllByText(G.lastMinute.groups.arrives.title, {}, { timeout: 10_000 })).length).toBeGreaterThan(0);
    expect(container.querySelector("[data-gift-sort]")).toBeNull();
  }, 20_000);
});

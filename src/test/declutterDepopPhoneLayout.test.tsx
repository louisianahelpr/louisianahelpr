/*
 * GUARD (owner 2026-11-14, Depop/Vinted phone audit, ~/.lh-shots/depop-vinted-audit-1114/FINDINGS.md items 7, 8, 9):
 *   A. Browse/search cards on a phone: 2 columns 8px apart, a 3:4 photo with the heart (44px) on its corner, and TWO
 *      text lines under it: the title and the bold price (one price, fee included, owner 11-27). The
 *      "condition · distance" line shows from lg only. Free still says Free.
 *   B. A phone search shows the query as a heading with a compact Filter | Sort bar right above the cards: Filter opens
 *      the one filter sheet, Sort offers the sheet's own sort choices. Desktop keeps its header row.
 *   C. The item page on a phone: the photo runs edge to edge (AppPage phoneBleed), the buyer's Make offer / Buy now and
 *      the owner's own actions sit in the fixed bottom bar (StickyActionBar; the dock yields), 44px buttons.
 * Measured at 390x844 and 320 on the dev server: ~/.lh-shots/decl-depop-1114/.
 */
// @mutate src/components/declutter/DeclutterItemCard.tsx | <span className="relative block aspect-[3/4] overflow-hidden | <span className="relative block aspect-[4/5] overflow-hidden
// @mutate src/components/declutter/DeclutterItemCard.tsx | <span data-card-place="" className="hidden min-w-0 | <span data-card-place="" className="flex min-w-0
// @mutate src/components/declutter/DeclutterItemCard.tsx | className="mt-0.5 flex min-w-0 flex-wrap items-baseline | className="mt-0.5 flex min-w-0 flex-col items-baseline
// @mutate src/components/declutter/DeclutterSkeletons.tsx | "grid grid-cols-2 gap-x-2 gap-y-4 | "grid grid-cols-2 gap-x-3 gap-y-5
// @mutate src/components/declutter/DeclutterBrowseView.tsx |   const phoneResults = !desktop && q !== "" | const phoneResults = false && q !== ""
// @mutate src/components/declutter/DeclutterBrowseView.tsx | onFilters={(section) => { setFiltersOpen(true); | onFilters={(section) => { void section;
// @mutate src/components/declutter/DeclutterResultsBar.tsx | {`“${query.trim()}”`} | {null}
// @mutate src/components/declutter/DeclutterResultsBar.tsx | const loadSortMenu = () => loadModule(() => import("./DeclutterSortMenu")); | import "@/components/ui/dropdown-menu"; const loadSortMenu = () => loadModule(() => import("./DeclutterSortMenu"));
// @mutate src/components/declutter/DeclutterItemView.tsx |       phoneBleed\n | \n
// @mutate src/components/declutter/DeclutterItemView.tsx | <div className={ITEM_PHOTO_BLEED} data-item-photo-bleed=""> | <div data-item-photo-bleed="">
// @mutate src/components/AppPage.tsx | data-phone-bleed={phoneBleed ? "" : undefined} | data-phone-bleed={undefined}
// @mutate src/index.css |   .container[data-phone-bleed] > [data-app-page-scroll] {\n    width: 100%; |   .container[data-phone-bleed] > [data-app-page-scroll] {\n    width: auto;
// @mutate src/components/declutter/DeclutterManageListing.tsx | <StickyActionBar label={t("lp.m.yours")} data-seller-bar="" spacer={false}> | <div data-seller-bar="">
// @mutate src/components/ui/button.tsx |         wrapBar: "h-auto min-h-11 px-6 | wrapBar: "h-auto min-h-14 px-6
// @mutate src/components/declutter/DeclutterOfferPanel.tsx |           size="wrapBar"\n          variant={showCardStep ? "outline" : undefined} |           size="wrap"\n          variant={showCardStep ? "outline" : undefined}
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { ItemCard } from "@/components/declutter/DeclutterItemCard";
import { DECLUTTER_GRID } from "@/components/declutter/DeclutterSkeletons";
import { DeclutterResultsBar, DeclutterResultsHead } from "@/components/declutter/DeclutterResultsBar";
import { sortChoices } from "@/components/declutter/DeclutterFilterPanel";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const item = (extra: Record<string, unknown> = {}) => ({
  id: "i1", seller_id: "s1", status: "live", title: "Oak rocking chair", category: "furniture", condition_stars: 5,
  price_cents: 4000, current_price_cents: 4000, area_label: "Mid-City", area_lat: 30.4, area_lng: -91.1, porch_ok: true, ...extra,
}) as never;
const card = (props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  render(<MemoryRouter><ItemCard item={item(extra)} miles={3} approximate={false} {...props} /></MemoryRouter>);

describe("A. Declutter cards on a phone (Depop/Vinted item 8)", () => {
  it("two columns 8px apart on a phone; the tablet and desktop grid unchanged", () => {
    const cls = DECLUTTER_GRID.split(/\s+/);
    expect(cls.length).toBeGreaterThan(4);
    expect(cls).toEqual(expect.arrayContaining(["grid-cols-2", "gap-x-2", "sm:grid-cols-3", "sm:gap-x-3", "sm:gap-y-5"]));
    expect(cls).not.toContain("gap-x-3");
  });

  it("a 3:4 photo below lg (4:5 from lg), the heart over it with a 44px hit area", () => {
    const { container } = card({ save: { on: false, toggle: vi.fn() } });
    const photo = container.querySelector("[data-item-card] > span.relative") as HTMLElement;
    expect(photo.className.split(/\s+/)).toEqual(expect.arrayContaining(["aspect-[3/4]", "lg:aspect-[4/5]"]));
    expect(photo.className).not.toMatch(/(^|\s)aspect-\[4\/5\]/);
    const heart = container.querySelector("[data-card-heart]") as HTMLElement;
    expect(heart.className.split(/\s+/)).toEqual(expect.arrayContaining(["h-11", "w-11", "absolute"]));
  });

  it("text below lg: the title (two lines at most, owner 11-20) then the one bold price; the meta line from lg only", () => {
    const { container } = card();
    const title = container.querySelector("[data-card-title]") as HTMLElement;
    expect(title.className).toMatch(/\bline-clamp-2\b/);
    const place = container.querySelector("[data-card-place]") as HTMLElement;
    expect(place.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:flex"]));
    const price = container.querySelector("[data-card-price]") as HTMLElement;
    const pc = price.className.split(/\s+/);
    // One row (wrapping only when too narrow).
    expect(pc).toContain("flex-wrap");
    expect(pc).not.toContain("flex-col");
    expect(price.querySelector("[data-card-base-price]")?.className).toMatch(/\bfont-bold\b/);
    // Owner 11-27: one price, fee included; no second "incl. fee" figure.
    expect(price.textContent).not.toMatch(/incl\. fee/);
    // Visible below lg: the title and the price, nothing else (the place line is hidden).
    const shown = [...container.querySelectorAll("[data-card-title], [data-card-place], [data-card-price]")]
      .filter((e) => !(e as HTMLElement).className.split(/\s+/).includes("hidden"));
    expect(shown).toHaveLength(2);
  });

  // Deep audit 11-22 #17: phone cards never showed how far an item is (Free's "Miles from 70501", Near you). Below lg
  // the short distance ends the price line, so it shows on a phone and the card keeps its two text lines.
  // @mutate src/components/declutter/DeclutterItemCard.tsx |           {away && <span data-card-away-phone="" | {false && <span data-card-away-phone=""
  // @mutate src/components/declutter/DeclutterItemCard.tsx | data-card-away-phone="" className="ml-auto shrink-0 whitespace-nowrap text-ds-11 text-muted-foreground lg:hidden" | data-card-away-phone="" className="hidden"
  it("#17: below lg the distance ends the price line (paid and Free); none when no distance is known", () => {
    for (const extra of [{}, { price_cents: 0, current_price_cents: 0 }]) {
      const { container, unmount } = card({}, extra);
      const price = container.querySelector("[data-card-price]") as HTMLElement;
      const phone = price.querySelector("[data-card-away-phone]") as HTMLElement;
      expect(phone?.textContent).toBe("3 mi");
      const cls = phone.className.split(/\s+/);
      expect(cls).toContain("lg:hidden");
      expect(cls).not.toContain("hidden");
      unmount();
    }
    const { container } = card({ miles: null });
    expect(container.querySelector("[data-card-away-phone]")).toBeNull();
  });

  it("Free still says Free, and nothing else", () => {
    const { container } = card({}, { price_cents: 0, current_price_cents: 0 });
    expect(container.querySelector("[data-card-free]")?.textContent).toBe("Free");
    expect(container.querySelector("[data-card-base-price]")).toBeNull();
  });
});

describe("B. The phone search results page (Depop/Vinted item 7)", () => {
  it("the query is the heading, with how many items", () => {
    const a = render(<DeclutterResultsHead query="  lamp " count={18} />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("“lamp”");
    expect(a.container.querySelector("[data-results-count]")?.textContent).toBe("18 items");
    a.unmount();
    const b = render(<DeclutterResultsHead query="lamp" count={1} />);
    expect(b.container.querySelector("[data-results-count]")?.textContent).toBe("1 item");
    b.unmount();
    // Area 05 #23 (11-18): nothing found says so once, in the empty state, never "0 items" above it.
    // @mutate src/components/declutter/DeclutterResultsBar.tsx |       {count !== null && count > 0 && ( |       {count !== null && (
    const c = render(<DeclutterResultsHead query="lamp" count={0} />);
    expect(c.container.querySelector("[data-results-count]")).toBeNull();
  });

  it("one 44px Filter | Sort bar: Filter opens the sheet, Sort offers the sheet's choices and sets one", async () => {
    const onFilters = vi.fn();
    const onSort = vi.fn();
    const { sorts, sortNow } = sortChoices(false, "closest");
    expect(sorts).toEqual(["newest", "price_low", "price_high"]);
    expect(sortNow).toBe("newest");
    const { container } = render(<DeclutterResultsBar filterCount={2} onFilters={onFilters} sorts={sorts} sort={sortNow} onSort={onSort} />);
    const bar = container.querySelector("[data-results-bar]") as HTMLElement;
    expect(bar.className).toMatch(/\bh-11\b/);
    for (const b of bar.querySelectorAll("button")) expect(b.className).toMatch(/\bh-11\b/);
    // Audit 11-30 #79: the divider is a straight line of its own, never a pill's border (an arc on rounded-full).
    // @mutate src/components/declutter/DeclutterResultsBar.tsx | <div className="flex h-11 items-stretch overflow-x-auto border-y border-border" data-results-bar=""> | <div className="flex h-11 items-stretch overflow-x-auto divide-x divide-border border-y border-border" data-results-bar="">
    expect(bar.className).not.toMatch(/\bdivide-x\b/);
    expect(bar.querySelectorAll("[data-results-divider]")).toHaveLength(1);
    for (const b of bar.querySelectorAll("button")) expect(b.className).not.toMatch(/\bborder-l\b/);
    fireEvent.click(screen.getByRole("button", { name: "Filters (2)" }));
    expect(onFilters).toHaveBeenCalledTimes(1);
    // The Sort menu is its own chunk (Radix stays off Declutter's first screen, Q178): wait for it to be drawn.
    expect(code("src/components/declutter/DeclutterResultsBar.tsx")).not.toContain("@/components/ui/dropdown-menu");
    await waitFor(() => expect(container.querySelector("[data-results-sort][data-sort-ready]")).not.toBeNull());
    const sortButton = container.querySelector("[data-results-sort]") as HTMLElement;
    await act(async () => { fireEvent.keyDown(sortButton, { key: "Enter" }); });
    const choices = document.querySelectorAll("[data-sort-choice]");
    expect([...choices].map((c) => c.getAttribute("data-sort-choice"))).toEqual(sorts);
    expect(document.querySelector('[data-sort-choice="newest"]')?.getAttribute("aria-checked")).toBe("true");
    await act(async () => { fireEvent.click(document.querySelector('[data-sort-choice="price_low"]') as HTMLElement); });
    expect(onSort).toHaveBeenCalledWith("price_low");
  });

  it("the filter sheet's Sort row and the bar read one list (sortChoices)", () => {
    expect(sortChoices(true, "closest").sorts).toEqual(["closest", "newest", "price_low", "price_high"]);
    expect(code("src/components/declutter/DeclutterFilterPanel.tsx")).toContain("const { sorts, sortNow } = sortChoices(located, filters.sort);");
  });

  it("Browse shows the heading and the bar on a phone while a search is typed, the bar right before the cards", () => {
    const src = code("src/components/declutter/DeclutterBrowseView.tsx");
    expect(src).toContain('const phoneResults = !desktop && q !== "" && itemsPhase !== "offline-empty";');
    // DEC-018 (Q4-93): the heading and the bar sit in one phone-only block (heading row, chips, bar).
    const block = src.indexOf("{phoneResults ? (");
    expect(block).toBeGreaterThan(0);
    expect(src.indexOf("<DeclutterResultsHead query={query}", block)).toBeGreaterThan(block);
    const bar = src.indexOf("<DeclutterResultsBar filterCount={filterCount} searching={query.trim() !== \"\"} onFilters={(section) => { setFiltersOpen(true);", block);
    expect(bar).toBeGreaterThan(0);
    expect(src.indexOf('{itemsPhase === "offline-empty" ? (', bar)).toBeGreaterThan(bar);
    expect(src).toContain("onSort={(sort) => setFilters((f) => ({ ...f, sort }))}");
  });
});

describe("C. The item page on a phone (Depop/Vinted item 9)", () => {
  it("the photo runs edge to edge: the page bleeds and the gallery wrapper cancels the gutter (page and its skeleton)", () => {
    const page = code("src/components/AppPage.tsx");
    expect(page).toContain('data-phone-bleed={phoneBleed ? "" : undefined}');
    const css = blankComments(readFileSync("src/index.css", "utf8"));
    const rule = css.slice(css.indexOf(".container[data-phone-bleed] > [data-app-page-scroll]"));
    expect(css).toMatch(/@media \(max-width: 639px\) \{\s*\.container\[data-phone-bleed\] \{\s*padding-left: 0;\s*padding-right: 0;/);
    expect(rule).toMatch(/^[^}]*width: 100%;[^}]*margin-left: 0;[^}]*padding-left: 1\.25rem;/);
    const view = code("src/components/declutter/DeclutterItemView.tsx");
    expect(view).toMatch(/stickyHeader\s+phoneBleed\s*>/);
    expect(view).toContain('<div className={ITEM_PHOTO_BLEED} data-item-photo-bleed="">');
    const bones = code("src/components/declutter/DeclutterSkeletons.tsx");
    expect(bones).toContain("stickyHeader phoneBleed>");
    expect(bones).toContain("<div className={ITEM_PHOTO_BLEED}>");
    const frame = code("src/components/declutter/itemPhotoFrame.ts");
    expect(frame).toContain("max-sm:rounded-none");
    expect(frame).toContain('export const ITEM_PHOTO_BLEED = "max-sm:-mx-5 lg:[container-type:inline-size]";');
  });

  it("the buyer's bar and the owner's actions are the fixed bottom bar, 44px buttons on a phone", () => {
    const offer = code("src/components/declutter/DeclutterOfferPanel.tsx");
    expect(offer).toContain('<StickyActionBar label={t("decl.buy.bar")} data-declutter-buybar="" spacer={false} pinWide active={!(open && phone)}>');
    const bar = offer.slice(offer.indexOf("data-declutter-buybar"), offer.indexOf("</StickyActionBar>"));
    expect(bar.match(/size="wrapBar"/g)?.length).toBe(3);
    expect(bar).not.toMatch(/size="wrap"/);
    const sizes = code("src/components/ui/button.tsx");
    expect(sizes).toMatch(/wrapBar: "h-auto min-h-11 [^"]*sm:min-h-14/);
    const owner = code("src/components/declutter/DeclutterManageListing.tsx");
    const start = owner.indexOf('<StickyActionBar label={t("lp.m.yours")} data-seller-bar="" spacer={false}>');
    expect(start).toBeGreaterThan(0);
    const end = owner.indexOf("</StickyActionBar>", start);
    const inBar = owner.slice(start, end);
    for (const key of ['t("lp.m.tMenu")', 't("lp.m.relist")', 't("lp.m.relistNew")']) expect(inBar).toContain(key);
    // size sm is the 44px button (button.tsx).
    expect(inBar.match(/size="sm"/g)?.length).toBe(3);
  });
});

/**
 * Owner 2026-11-21, iPhone screenshots of /gift-guides/kids:
 *  - "put the icons below the red banner. On the same line as the 81 gifts ... also move the order by dec below the red
 *    banner": on a phone, a guide page draws ONE row under its banner (the count and the order-by pill on the left, the
 *    icons on the right) and no pill or icons above the banner. The landing (no banner) and every desktop keep them in
 *    the header row. Owner 2026-11-24 ~8:30 PM ("Remove by Dec 15 everywhere"): the pill is gone from both rows at
 *    every width; the count row is the count on the left and the icons on the right.
 *  - "Put the price in the top right corner where the heart is and the heart in the bottom right": every card (one
 *    PickRow: guide lists, the Top 10, the finder's results) has the price beside the name's first line on the right and
 *    the heart at the card's bottom-right corner.
 *  - "Remove show more just list everything" (guarded in giftGuidesPage.test.tsx).
 *
 * @mutate src/pages/info/GiftGuides.tsx |   const countRow = phone && Boolean(guide) && !deals; |   const countRow = sponsorsPage;
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |   const open = searchOpen \|\| !!query; |   const open = true;
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx | if (e.key === "Escape") { e.preventDefault(); closeSearch(); } | if (e.key === "Escape") { e.preventDefault(); }
 * @mutate src/pages/info/giftGuides/GuidesTop.tsx |         {toolsInRow && tools} |         {tools}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-list .gg-nm .gg-nm-meta{grid-column:2;grid-row:1; | .gg-list .gg-nm .gg-nm-meta{grid-column:1;grid-row:2;
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-list>:where([data-gift-pick])>.gg-heart-pick{bottom:0;right:0;justify-content:flex-end} | .gg-list>:where([data-gift-pick])>.gg-heart-pick{top:4px;left:54px;justify-content:flex-end}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-list>:where([data-gift-pick])>.gg-cart{bottom:0;right:44px;justify-content:flex-end} | .gg-list>:where([data-gift-pick])>.gg-cart{top:48px;left:54px;justify-content:flex-end}
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |   const isOpen = (id?: string) => !bandHeads \|\| !id \|\| (flipped.has(id) ? !START_OPEN : START_OPEN); |   const isOpen = (id?: string) => !bandHeads \|\| !id \|\| (flipped.has(id) ? START_OPEN : !START_OPEN);
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       setFlipped(() => new Set()); |       setFlipped(() => new Set(PRICE_SECTIONS.map((s) => s.id).filter((s) => s !== raw)));
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

import GiftGuides from "@/pages/info/GiftGuides";
import { loadAllGuidePicks } from "@/content/giftGuideCatalog";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

await loadAllGuidePicks();
const WIDTH = window.innerWidth;
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: WIDTH });
  vi.useRealTimers();
});

const renderAt = async (url: string, width: number) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-21T18:00:00Z"));
  let out!: ReturnType<typeof render>;
  await act(async () => {
    out = render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/gift-guides" element={<GiftGuides />} />
          <Route path="/gift-guides/:slug" element={<GiftGuides />} />
        </Routes>
      </MemoryRouter>,
    );
  });
  return out.container;
};

describe("phone guide page: the count and the icons on one row under the banner (owner 11-21; no pill, owner 11-24)", () => {
  it.each(["kids", "her", "25-days-sponsors"])("/gift-guides/%s at 390: no icons above the banner; one row after it; no pill anywhere", async (slug) => {
    const c = await renderAt(`/gift-guides/${slug}`, 390);
    const head = c.querySelector("[data-gift-headrow]")!;
    expect(head.querySelector("[data-gift-quick]")).toBeNull();
    const banner = c.querySelector("[data-gift-banner]")!;
    const row = c.querySelector("[data-gift-countrow]")!;
    expect(row).not.toBeNull();
    expect(banner.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.querySelector("[data-gift-item-count]")?.textContent).toMatch(slug === "25-days-sponsors" ? /^\d+ sponsors$/ : /^\d+ gifts$/); // Q3-11 V-543: the sponsors page counts sponsors
    expect(c.querySelector("[data-gift-ship]")).toBeNull();
    expect(row.querySelector("[data-gift-quick] [data-gift-search-button]")).not.toBeNull();
    expect(row.querySelector("[data-gift-quick] [data-gift-share]")).not.toBeNull();
    // One count on the page (the list's own count is not drawn twice), one tool row.
    expect(c.querySelectorAll("[data-gift-item-count]").length).toBe(1);
    expect(c.querySelectorAll("[data-gift-quick]").length).toBe(1);
  });

  // Owner 2026-11-22 (phone): the head row's icons are hidden up to 767px (only the three-line menu shows there,
  // src/test/giftGuidePhoneHead1122.test.tsx); a guide's count row above is unchanged. No pill (owner 11-24).
  it("every page on a desktop keeps the icons in the header row, no pill; on a phone the CSS hides them there", async () => {
    const from = GIFT_GUIDES_CSS.slice(GIFT_GUIDES_CSS.indexOf(".gg-head-phone{display:none}"));
    const phone = from.slice(0, from.indexOf("\n}\n") + 2);
    expect(phone).toContain(".gg-headrow>.gg-tools{display:none}");
    expect(phone).not.toContain(".gg-countrow");
    // Owner 2026-11-22: the sponsors page too ("like the other pages are set up").
    for (const [url, width] of [["/gift-guides", 390], ["/gift-guides/kids", 1440], ["/gift-guides", 1440], ["/gift-guides/25-days-sponsors", 1440]] as const) {
      const c = await renderAt(url, width);
      const head = c.querySelector("[data-gift-headrow]")!;
      expect(c.querySelector("[data-gift-ship]"), `${url}@${width}`).toBeNull();
      expect(head.querySelector("[data-gift-quick]"), `${url}@${width}`).not.toBeNull();
      expect(c.querySelector("[data-gift-countrow]"), `${url}@${width}`).toBeNull();
      cleanup();
    }
  });
});

// Owner 2026-11-22 ("move the heart and shopping cart back to the top right of picture. maybe put the shopping cart below
// the heart instead of on the side"): the heart left the card's bottom-right for the photo's top-right; later the same day,
// from her phone: "On the phone the heart goes in the bottom right below the price and the cart goes on the left of that.
// The computer stays the same" (the whole check is src/test/giftGuideHeartCartTopRight1122.test.tsx).
describe("every card: price top-right; heart at a phone row's bottom-right, on a computer card's photo (owner 11-21, 11-22)", () => {
  it("the name and the price share the first line (price right); the phone heart sits at the row's bottom-right, outside the link", async () => {
    expect(GIFT_GUIDES_CSS).toContain(".gg-list .gg-nm{display:grid;grid-template-columns:minmax(0,1fr) auto;");
    expect(GIFT_GUIDES_CSS).toContain(".gg-list .gg-nm .gg-nm-meta{grid-column:2;grid-row:1;");
    expect(GIFT_GUIDES_CSS).toContain(".gg-list>:where([data-gift-pick])>.gg-heart-pick{bottom:0;right:0;justify-content:flex-end}");
    expect(GIFT_GUIDES_CSS).toContain(".gg-list .gg-heart-pick{top:2px;left:auto;right:2px}");
    // The Top 10 cards are not the guides' listings: their heart sits on the photo's top-right (owner 11-21 evening).
    expect(GIFT_GUIDES_CSS).toContain(".gg-top10 .gg-heart-pick{position:absolute;top:2px;right:2px;z-index:1}");
    expect(GIFT_GUIDES_CSS).not.toMatch(/\.gg-list \.gg-heart-pick\{position:static\}/);
    const c = await renderAt("/gift-guides/kids", 390);
    const li = c.querySelector("li[data-gift-pick]")!;
    const link = li.querySelector("a[data-gift-title-link]")!;
    expect(link.querySelector(".gg-nm > .gg-nm-name:first-child ~ .sr-only + .gg-nm-meta [data-gift-price]")).not.toBeNull();
    // Between the name and the store's sr-only words only the own-line notes may sit (V-517 needs, V-491 kids' ages:
    // ".gg-list .gg-nm-needs{grid-column:1/-1;grid-row:2}"), so the price still shares the name's first line.
    expect(GIFT_GUIDES_CSS).toContain(".gg-list .gg-nm-needs{grid-column:1/-1;grid-row:2}");
    const nm = link.querySelector(".gg-nm")!;
    const kids = [...nm.children];
    const between = kids.slice(1, kids.findIndex((e) => e.classList.contains("sr-only")));
    expect(between.every((e) => e.classList.contains("gg-nm-needs")), between.map((e) => e.outerHTML).join(" ")).toBe(true);
    expect(link.contains(li.querySelector("[data-gift-heart]"))).toBe(false);
  });
});

describe("the search is an icon at every width (owner 11-21: \"make search an icon always\")", () => {
  it.each([375, 1440])("at %ipx: a magnifier icon; tapping it opens the focused field; Escape shuts it; it stays open while a query is typed", async (width) => {
    const c = await renderAt("/gift-guides/kids", width);
    const tools = c.querySelector("[data-gift-quick]")!;
    expect(tools.querySelector("input")).toBeNull();
    const button = tools.querySelector<HTMLButtonElement>("button[data-gift-search-button]")!;
    expect(button.getAttribute("aria-label")).toBe("Search gift guides");
    expect(button.className).toMatch(/\bgg-icon\b/);
    await act(async () => { fireEvent.click(button); });
    const input = tools.querySelector<HTMLInputElement>("input[data-gift-search]")!;
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    // A query keeps it open (and shows results); Escape clears it and shuts it.
    await act(async () => { fireEvent.change(input, { target: { value: "lego" } }); });
    await act(async () => { fireEvent.blur(input); });
    expect(tools.querySelector("input[data-gift-search]")).not.toBeNull();
    await act(async () => { fireEvent.keyDown(tools.querySelector("input[data-gift-search]")!, { key: "Escape" }); });
    expect(tools.querySelector("input")).toBeNull();
    expect(tools.querySelector("button[data-gift-search-button]")).not.toBeNull();
    // The close button shuts it too.
    await act(async () => { fireEvent.click(tools.querySelector("button[data-gift-search-button]")!); });
    await act(async () => { fireEvent.click(tools.querySelector("button[data-gift-search-close]")!); });
    expect(tools.querySelector("input")).toBeNull();
  });
});

describe("the cart sits beside the heart on a phone, under it on a computer (owner 11-22)", () => {
  it("the Amazon cart is left of the heart at a phone row's bottom-right, under the heart on a computer card's photo; no row of its own", () => {
    expect(GIFT_GUIDES_CSS).toContain(".gg-list>:where([data-gift-pick])>.gg-cart{bottom:0;right:44px;justify-content:flex-end}");
    expect(GIFT_GUIDES_CSS).toContain(".gg-list .gg-cart{top:46px;left:auto;right:2px}");
    expect(GIFT_GUIDES_CSS).not.toMatch(/\.gg-cart\{grid-column/);
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-cart\{[^}]*width:44px;height:44px/);
  });
});

// Owner 2026-11-22 ("im having to click the drop downs for each section a few times ... just have all sections
// expanded when they are opened"): every section starts open (replaces 11-21's first-open default); the walk over every
// guide page is src/test/giftGuidesStartOpen1122.test.tsx.
describe("price sections open and close (owner 11-21: \"a button to open and expand each section\"; all open 11-22)", () => {
  const toggles = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>("[data-gift-section-toggle]")];
  it("on load every section is open (all its gifts); one tap closes or opens one; each header is a 44px button", async () => {
    const c = await renderAt("/gift-guides/kids", 1440);
    const t = toggles(c);
    expect(t.length).toBeGreaterThan(2);
    expect(t.map((b) => b.getAttribute("aria-expanded"))).toEqual(t.map(() => "true"));
    const first = t[0].getAttribute("data-gift-section-toggle")!;
    const count = Number(/\((\d+)\)/.exec(t[0].textContent ?? "")![1]);
    expect(c.querySelectorAll(`#gg-sec-${first}-list > li[data-gift-pick]`).length).toBe(count);
    expect(c.querySelectorAll(`#gg-sec-${t[1].getAttribute("data-gift-section-toggle")}-list`).length).toBe(1);
    expect(t[0].getAttribute("aria-controls")).toBe(`gg-sec-${first}-list`);
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-sec-toggle\{[^}]*min-height:48px/);
    await act(async () => { fireEvent.click(t[1]); });
    expect(t[1].getAttribute("aria-expanded")).toBe("false");
    expect(c.querySelector(`#gg-sec-${t[1].getAttribute("data-gift-section-toggle")}-list`)).toBeNull();
    await act(async () => { fireEvent.click(t[0]); });
    expect(t[0].getAttribute("aria-expanded")).toBe("false");
    expect(c.querySelector(`#gg-sec-${first}-list`)).toBeNull();
    await act(async () => { fireEvent.click(t[0]); });
    expect(t[0].getAttribute("aria-expanded")).toBe("true");
    expect(c.querySelector(`#gg-sec-${first}-list`)).not.toBeNull();
  });

  it("a section link (#25-to-50) leaves every section open", async () => {
    window.history.replaceState(null, "", "#25-to-50");
    const c = await renderAt("/gift-guides/kids", 1440);
    window.history.replaceState(null, "", window.location.pathname);
    const open = toggles(c).filter((b) => b.getAttribute("aria-expanded") === "true").map((b) => b.getAttribute("data-gift-section-toggle"));
    expect(open).toContain("25-to-50");
    expect(open).toEqual(toggles(c).map((b) => b.getAttribute("data-gift-section-toggle")));
  });
});

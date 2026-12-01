/**
 * Walk 12-1 #170, second half (owner 11-24: the website does not link to /25days, Facebook only). The six 25 Days
 * sponsors with no page of their own carry www.louisianahelpr.com/25days as their href. The guide row stopped linking
 * it in round 2, but the heart stayed and saved that href: My Wish List and a shared list then drew the gift as a
 * GiftOut (new tab, rel="sponsored") to /25days. Now a wish-list row for it is a plain row with no link and no
 * "(opens in a new tab)", on My Wish List and on a shared list. The check is one shared module
 * (src/lib/our25DaysPage.mjs) for the guide row, the server HTML and the wish list.
 * @mutate src/pages/info/giftGuides/GiftGuideMyList.tsx |   const noLink = isOur25DaysPage(item.href); |   const noLink = false;
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAllGuidePicks } from "@/content/giftGuideCatalog";

vi.mock("@/lib/giftWishListOwnApi", async (orig) => ({ ...(await orig<typeof import("@/lib/giftWishListOwnApi")>()), claimShare: vi.fn(async () => undefined) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

import GiftGuides from "@/pages/info/GiftGuides";
import { GiftGuideSharedList } from "@/pages/info/giftGuides/GiftGuideSharedList";
import { itemId, resetGiftListForTests, togglePick } from "@/pages/info/giftGuides/giftList";
import { isOur25DaysPage } from "@/lib/our25DaysPage.mjs";

type Row = { name: string; href: string };
const CHUNK = JSON.parse(readFileSync("src/content/giftGuidePicks/25-days-sponsors.json", "utf8")) as { picks: Row[] };
const OUR_PAGE = "https://www.louisianahelpr.com/25days";
const SLUG = "25-days-sponsors";

await loadAllGuidePicks();

beforeEach(() => {
  window.localStorage.clear();
  resetGiftListForTests();
});
afterEach(cleanup);

describe("a hearted 25 Days sponsor with no page of its own is never a /25days link on a wish list (walk 12-1 #170)", () => {
  it("the data still has such sponsors (Bake & Brush among them)", () => {
    const ours = CHUNK.picks.filter((p) => p.href === OUR_PAGE);
    // 6 measured 2026-12-01: Bake & Brush, Breads and Sweets by Babs, Bayou Grace Outfitters, Summar T. Photography,
    // Victoria Nicole, HOTWORX Kenner.
    expect(ours.length).toBeGreaterThan(3);
    expect(ours.map((p) => p.name)).toContain("Bake & Brush");
    expect(isOur25DaysPage(OUR_PAGE)).toBe(true);
    expect(isOur25DaysPage(`${OUR_PAGE}/rules`)).toBe(true);
    expect(isOur25DaysPage("https://www.louisianahelpr.com/25days-other")).toBe(false);
    expect(isOur25DaysPage("https://www.facebook.com/wanderlustbyabby")).toBe(false);
  });

  it("My Wish List: Bake & Brush is a row with no link and no new-tab words; a normal pick on the list still links", async () => {
    const bake = CHUNK.picks.find((p) => p.name === "Bake & Brush")!;
    const other = CHUNK.picks.find((p) => !isOur25DaysPage(p.href))!;
    togglePick({ href: bake.href, name: bake.name, guide: SLUG });
    togglePick({ href: other.href, name: other.name, guide: SLUG });
    const view = render(
      <MemoryRouter initialEntries={["/gift-guides/my-list"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(view.container.querySelectorAll("[data-gift-wish-item]").length).toBe(2));
    expect(view.container.querySelectorAll('a[href*="/25days"]').length).toBe(0);
    const row = view.container.querySelector(`[data-gift-wish-item="${itemId(bake.href)}"]`)!;
    expect(row.querySelector("[data-gift-no-link]")).not.toBeNull();
    expect(row.querySelector("a")).toBeNull();
    expect(row.textContent).not.toMatch(/new tab/);
    // The heart is still there (a saved gift can be taken off).
    expect(row.querySelector("[data-gift-wish-remove]")).not.toBeNull();
    const kept = view.container.querySelector(`[data-gift-wish-item="${itemId(other.href)}"] a`);
    expect(kept?.getAttribute("rel")).toMatch(/sponsored/);
  });

  it("a shared list holding that gift draws it with no /25days link", async () => {
    const view = render(
      <MemoryRouter>
        <GiftGuideSharedList code="abc123defghi" read={async () => ({ name: "Mom's Christmas List", items: [{ g: SLUG, i: itemId(OUR_PAGE) }] })} />
      </MemoryRouter>,
    );
    await waitFor(() => expect(view.container.querySelectorAll("[data-gift-wish-item]").length).toBe(1));
    expect(view.container.querySelectorAll('a[href*="/25days"]').length).toBe(0);
    expect(view.container.querySelector("[data-gift-no-link]")).not.toBeNull();
  });
});

/**
 * THE SAM'S CLUB BLACK FRIDAY DEALS GUIDE (owner 2026-11-25 ~4:55 PM: "Can you make a gift guide with the Sam's Club
 * Black Friday deals"). Built by the themed-guide import (scripts/theme-guide-import.mjs; the per-theme checks in
 * giftGuideThemes1124.test.tsx cover its photos, prices, cover and card), but it is a store DEALS guide, not a kids guide
 * (giftGuideLive.mjs DEAL_THEME_TITLES_1125):
 *  - its page opens with the "Join Sam's Club" card (the deals are for members) linking our Later link to
 *    samsclub.com/join, with the membership prices, before the first gift; every gift shows its price, links our Later
 *    link (mavely.app.link) on the Sam's Club store, and its line says when its price runs;
 *  - it is NOT on the /gift-guides landing tiles (owner 11-24: only Her, Him and Kids), NOT in the Kids page's green
 *    cover row, NOT under Kids in the menu; its menu row sits in Deals, right after Black Friday;
 *  - the Black Friday page has a card that opens it;
 *  - its search words say "deals", never "for kids".
 *
 * Owner 2026-11-29 ("Black Friday deals ... over. Remove that."): the guide is off the site and its address opens
 * Cyber Monday (giftGuideLive.mjs ENDED_PAGES_1129, guard src/test/seasonalPagesOff1129.test.ts), so its page, menu row,
 * Black Friday card and search head checks are retired; its data stays a store deals guide, never a kids theme.
 * @mutate src/content/giftGuideLive.mjs | export const KIDS_THEME_GUIDES_1124 = THEME_GUIDES_1124.filter((s) => !isDealTheme(s)); | export const KIDS_THEME_GUIDES_1124 = THEME_GUIDES_1124;
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/sbsFeaturedApi", () => ({ listFeaturedLocal: async () => [], sbsLogoUrl: () => "" }));

import GiftGuides from "@/pages/info/GiftGuides";
import { DEAL_THEME_TITLES_1125, KIDS_THEME_GUIDES_1124, THEME_GUIDES_1124, isDealTheme, isKidsTheme, themeTitle } from "@/content/giftGuideLive.mjs";
import { SAMS_BF_SLUG } from "@/content/samsClubBlackFriday1125";
import { loadAllGuidePicks } from "@/content/giftGuideCatalog";

await loadAllGuidePicks();
afterEach(() => { cleanup(); vi.useRealTimers(); });

type Pick = { name: string; href: string; store: string; price: number; line: string };
const chunk = (JSON.parse(readFileSync(`src/content/giftGuidePicks/${SAMS_BF_SLUG}.json`, "utf8")) as { picks: Pick[] }).picks;

const renderAt = async (url: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-25T23:00:00Z"));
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

describe("the Sam's Club Black Friday deals guide (owner 2026-11-25)", () => {
  it("is a store deals guide: a themed guide, never a kids theme", () => {
    expect(isDealTheme(SAMS_BF_SLUG)).toBe(true);
    expect(THEME_GUIDES_1124).toContain(SAMS_BF_SLUG);
    expect(KIDS_THEME_GUIDES_1124).not.toContain(SAMS_BF_SLUG);
    expect(isKidsTheme(SAMS_BF_SLUG)).toBe(false);
    expect(themeTitle(SAMS_BF_SLUG)).toBe(DEAL_THEME_TITLES_1125[SAMS_BF_SLUG]);
    // Inventory floor: the kids themes are all still kids themes (Monster Jam at least).
    expect(KIDS_THEME_GUIDES_1124.length).toBeGreaterThan(0);
    for (const s of KIDS_THEME_GUIDES_1124) expect(isKidsTheme(s)).toBe(true);
  });

  it("every gift has a price, our Later link on the Sam's Club store, and a line saying when its price runs", () => {
    expect(chunk.length).toBeGreaterThan(25);
    for (const p of chunk) {
      expect(p.price, p.name).toBeGreaterThan(0);
      expect(p.store, p.name).toBe("store-sams-club");
      expect(new URL(p.href).hostname, p.name).toBe("mavely.app.link");
      expect(p.line, p.name).toMatch(/(Nov|Dec|Jan) \d/);
    }
  });

  it("is not in the Kids page's green cover row", async () => {
    const c = await renderAt("/gift-guides/kids");
    await waitFor(() => expect(c.querySelector("[data-gift-theme-row]")).not.toBeNull());
    const row = c.querySelector("[data-gift-theme-row]")!;
    expect(row.querySelector(`a[href="/gift-guides/${KIDS_THEME_GUIDES_1124[0]}"]`)).not.toBeNull();
    expect(row.querySelector(`a[href="/gift-guides/${SAMS_BF_SLUG}"]`)).toBeNull();
  });

});

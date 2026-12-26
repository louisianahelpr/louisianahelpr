import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { guideBySlug, loadGuidePicks } from "@/content/giftGuideCatalog";
import { LIVE_GUIDES_1121 } from "@/content/giftGuideLive.mjs";
import { dealDay } from "@/content/giftGuideDeals.mjs";
import { TOP10_GUIDES } from "@/content/giftGuideTop10";
import { giftGuides } from "@/content/giftGuides";
import type { HubGreetAfter } from "@/lib/guideShell.mjs";
import GiftGuides from "@/pages/info/GiftGuides";
import { LAST_GREETING_DAY } from "@/pages/info/giftGuides/GiftGuideLanding";
import { GiftGuideThemeRow, THEME_ROW_CSS } from "@/pages/info/giftGuides/GiftGuideThemeRow";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { GIFT_WISH_CSS } from "@/pages/info/giftGuides/giftWishStyles";

/**
 * The guides whose first screen goes into the HTML (audit 11-30 High #9; src/lib/guideShell.mjs): every live guide
 * with its own picks chunk (Her, Him, Kids, the themed kids guides, the 25 Days sponsors page). The deals days are
 * drawn by their own lazy part and get only their top (DEALS_SHELL_SLUGS below).
 */
export const GUIDE_SHELL_SLUGS: string[] = LIVE_GUIDES_1121.filter((s) => guideBySlug(s) !== undefined && s !== "cyber-monday");

/** The guides page's own sheets (the page puts them in <style>s; the shell keeps only the rules its markup uses). */
export const GUIDE_PAGE_CSS = GIFT_GUIDES_CSS + GIFT_WISH_CSS + THEME_ROW_CSS;

const atGuide = (slug: string, node: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/gift-guides/${slug}`]}>
        <Routes><Route path="/gift-guides/:slug" element={node} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

/**
 * One guide's page exactly as the app draws it for a first-time signed-out phone visitor once its picks are in: the
 * GiftGuides route itself, in a router at /gift-guides/<slug>. Kids' theme covers are their own lazy part (a blank
 * stand-in until it loads), so they are rendered on their own for the shell to put in its place (`themeRow`).
 * scripts/prerender-static-pages.mjs runs this under a phone-sized window (jsdom, 375 px) and trims the markup
 * (trimGuideMarkup).
 */
export async function renderGuidePage(slug: string): Promise<{ page: string; themeRow: string | null }> {
  await loadGuidePicks(slug);
  const page = atGuide(slug, <GiftGuides />);
  return { page, themeRow: page.includes("data-gift-theme-row-wait") ? atGuide(slug, <GiftGuideThemeRow />) : null };
}

/**
 * Audit 12-1 #16: the live deals days (Holiday Deals, /gift-guides/cyber-monday). Their cards change every day (each
 * deal has its own dates), so a build-time copy would go stale: the shell is the page's top only (header, banner and
 * the page's own loading line), which covers the boot loader's white gap until the page draws (trimDealsMarkup).
 */
export const DEALS_SHELL_SLUGS: string[] = LIVE_GUIDES_1121.filter((s) => dealDay(s) !== null);

/** A deals day's page as a first-time signed-out phone visitor's first frame draws it (its deals part still loading). */
export function renderDealsPage(slug: string): string {
  return atGuide(slug, <GiftGuides />);
}

/** NEW-09 (audit 12-25): what the hub's greeting says after its last day; api/share.ts swaps it in by date (hubShellOn). */
export const HUB_GREET_AFTER: HubGreetAfter = { lastDay: LAST_GREETING_DAY, title: giftGuides.greetTitleAfter, line: giftGuides.greetLineAfter };

/**
 * Audit 12-1 #27: the hub (/gift-guides) as a first-time signed-out phone visitor sees it once its Top 10 picks are in
 * (GiftGuideTop10 loads the Her, Him and Kids picks). Trimmed by trimHubMarkup.
 */
export async function renderHubPage(): Promise<string> {
  await Promise.all(TOP10_GUIDES.map((s) => loadGuidePicks(s)));
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/gift-guides"]}>
        <Routes><Route path="/gift-guides" element={<GiftGuides />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

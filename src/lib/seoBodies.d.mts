/** Types for src/lib/seoBodies.mjs (api/share.ts's per-page bodies and JSON-LD). */
export interface SeoPickExtra { image?: string; price?: number; priceAt?: string; priceFrom?: true }
export type SeoPick = [name: string, store: string, href: string, extra?: SeoPickExtra];
export interface SeoGuide {
  name: string;
  /** In the sitemap (GIFT_GUIDE_SEO): index, follow. Any other catalog guide is served noindex. */
  indexed: boolean;
  /** The first SEO_MAX_PICKS picks (name, store, shop link). */
  picks: SeoPick[];
  /** How many picks the guide holds in all (the page's count). */
  count: number;
  related?: [slug: string, name: string][];
  /** Kids: every themed kids guide (owner 11-25, search), linked by name in its pre-JS body. */
  themes?: [slug: string, name: string][];
  /** Her, Him, Kids, 25 Days sponsors and the themed kids guides: every pick as the Q&A reads it (src/lib/guideQa.mjs toQaPick). */
  qa?: import("./guideQa.mjs").QaPick[];
}
export interface SeoData {
  guides: Record<string, SeoGuide>;
  /** Old or folded guide slug -> its guide now (301). */
  /** Old slug -> its guide now ("mom"), its section in a merged guide ("healthcare#rns", 1120) or "" (the landing page). */
  moved: Record<string, string>;
  groups: [label: string, guides: [slug: string, name: string][]][];
  /** The deals days' cards: item name, shop link, last day ("" = no end), the day page's slug. */
  deals?: [item: string, href: string, ends: string, event: string, brand?: string, deal?: string, starts?: string, kind?: string, category?: string][];
  /** Each deals day's Discount codes and Sales counts by date: [first day, codes, sales], one row per change (guideQa.mjs dealPartsOn). */
  dealParts?: Record<string, [from: string, codes: number, sales: number][]>;
  /** Each deals day's Discount codes and Sales rows by date (seoBodies.mjs dealListsOn): each row once, then [first day, code indexes, sale indexes] per change. */
  dealLists?: Record<string, SeoDealLists>;
  /** Small Business Saturday's businesses (its Q&A and list): name, town, category, "ships" or "local", link, gift idea. */
  smallBiz?: [name: string, town: string, category: string, ships: string, href?: string, gift?: string][];
  /** The /25days lineup (Sections.tsx publicPartners): A to Z, each brand's prizes and page link ("" = none); never a day. */
  lineup?: { title: string; intro: string; overTitle: string; overIntro: string; partners: [brand: string, prizes: string[], page: string][] };
  /** Search pages (owner 11-23, guideSearchPages.mjs): each page's matching picks, in the guide rows' shape. */
  searchPages?: Record<string, SeoGuide["picks"]>;
  /** Each guide's first screen for a phone (audit 11-30 #9, src/lib/guideShell.mjs): its trimmed markup, photo preloads, and the rules they use. */
  guideShells?: { css: string; pages: Record<string, import("./guideShell.mjs").GuideShell> };
}
export interface SeoDealLists {
  codes: [store: string, code: string, offer: string, runs: string, href: string][];
  sales: [store: string, offer: string, href: string, ends: string][];
  rows: [from: string, codes: number[], sales: number[]][];
}
export interface SeoDealsDay {
  /** The Top deals cards showing today. */
  deals: NonNullable<SeoData["deals"]>;
  codes: SeoDealLists["codes"];
  sales: SeoDealLists["sales"];
}
export interface TownService { slug: string; label: string; pageLabel?: string; phrase: string; category: string }
export interface Town { slug: string; name: string }
export const SEO_SITE_ORIGIN: string;
export function escapeHtml(value: unknown): string;
export function jsonLdScript(data: unknown): string;
export function breadcrumbLd(crumbs: { name: string; path: string }[]): Record<string, unknown>;
export function dealsCountLine(day: { deals?: unknown[]; codes?: unknown[]; sales?: unknown[] } | null | undefined): string;
export function guidePageLd(name: string, path: string, dateModified: string | undefined): Record<string, unknown> | null;
export function seoPageBody(crumbs: { name: string; path: string }[], inner: string): string;
export function giftGuideBody(slug: string, guide: SeoGuide, today?: string): string;
export function themeSearchPicks(picks: readonly SeoPick[]): import("../content/themeGuideSearch.mjs").ThemeSearchPick[];
export function dealsGuideBody(slug: string, name: string, intro: string, disclosure: string, day?: SeoDealsDay | null, shops?: SeoData["smallBiz"]): string;
export function dealsDayOn(data: Pick<SeoData, "deals" | "dealLists"> | null | undefined, slug: string, today: string): SeoDealsDay;
export function giftGuideItemListLd(slug: string, guide: SeoGuide, today: string): Record<string, unknown>;
export function dealsItemListLd(name: string, deals: NonNullable<SeoData["deals"]>, today: string, slug: string, day?: SeoDealsDay | null): Record<string, unknown> | null;
export function giftGuidesLandingBody(groups: SeoData["groups"]): string;
export function giftGuidesLandingLd(groups: SeoData["groups"]): Record<string, unknown>;
export const HIRE_STEP_WORDS: ReadonlyArray<readonly [string, string]>;
export function hireBody(service: TownService, town: Town): string;
export function hireBreadcrumbLd(service: TownService, town: Town): Record<string, unknown>;
export const TWENTY_FIVE_DAYS: { name: string; startDate: string; endDate: string };
export function twentyFiveDaysEventLd(): Record<string, unknown>;
export const INFO_BODY_PATHS: string[];
export const INFO_BODY_LINKS: string[];
export const HELPRS_WORDS: { h1: string; intro: string; trust: string };
export function helprsBody(): string;
export interface ItemPageFacts { title: string; description: string; price: string; amount: string | null; where: string; path: string; image?: string }
export function itemBody(item: ItemPageFacts): string;
export function itemLd(item: ItemPageFacts): unknown[];
export function infoPageBody(path: string, lineup?: SeoData["lineup"], nowMs?: number): string | null;
export function infoPageBreadcrumbLd(path: string): Record<string, unknown> | null;
export function notFoundBody(kind?: "gift-guide" | "hire" | string): string;
export function searchPageBody(page: import("../content/guideSearchPages.mjs").SearchPage, picks: SeoGuide["picks"]): string;

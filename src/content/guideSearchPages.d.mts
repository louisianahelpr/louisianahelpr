export type SearchAge = "baby" | "3-5" | "6-8" | "9-12" | "teens";
export interface SearchMatch {
  under?: number;
  atLeast?: number;
  types?: string[];
  ages?: SearchAge[];
  louisiana?: true;
  /** V-496: leave out picks of these import types. */
  notTypes?: string[];
  /** V-496: leave out picks whose name matches. */
  notWords?: RegExp;
  /** The last-minute page (owner 12-15): only picks from these stores (RESEARCHED_STORES keys). */
  stores?: string[];
}
/** A grouped page's group (LAST_MINUTE_GROUPS): its anchor id and the most picks it shows. */
export interface SearchGroup {
  id: "arrives" | "pickup" | "gift-cards" | "under-25";
  max: number;
}
export interface SearchPage {
  slug: string;
  guides: string[];
  lead: string;
  name: string;
  h1: string;
  title: string;
  description: string;
  intro: string;
  match: SearchMatch;
  /** The picks are laid out in LAST_MINUTE_GROUPS, not price sections (the last-minute page, owner 12-15). */
  groups?: true;
  /** SEO-10: the words from December 26 until next November (searchPageBySlug puts them in place). */
  over?: { lead: string; name: string; h1: string; title: string; description: string; intro: string };
}
export const SEARCH_PAGE_MIN_PICKS: number;
export const SEARCH_PAGES: SearchPage[];
export function searchPageBySlug(slug: string): SearchPage | null;
export function searchPagesOf(guide: string): SearchPage[];
export function searchPageParent(page: SearchPage): string | null;
export const SEARCH_GUIDE_NAMES: Record<string, string>;
export function searchPageSiblings(page: SearchPage, n?: number): SearchPage[];
export function searchPageMeta(page: SearchPage): import("../lib/publicPageMeta.mjs").PublicPageMeta;
export const LAST_MINUTE_GROUPS: readonly SearchGroup[];
export function lastMinuteGroupOf(pick: { store?: string; type?: string; price?: number }): SearchGroup["id"] | null;
export const AMAZON_STORES: string[];
export const PICKUP_STORE: string;

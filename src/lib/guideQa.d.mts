/** Types for src/lib/guideQa.mjs (the guide pages' Q&A, its pre-JS section and its FAQPage JSON-LD). */
export interface QaItem { q: string; a: string }
export function possessive(name: string): string;
export function shortName(name: string): string;
export interface QaPick { name: string; price?: number; priceAt?: string; priceFrom?: boolean; la?: boolean; brand?: string; link?: "social" | "ours"; store?: string }
export interface QaDeal { item?: string; event?: string; brand?: string; deal?: string; ends?: string; code?: string; kind?: string }
export interface QaShop { name: string; town?: string; category?: string; ships?: string }
export const QA_PAGES: string[];
export const QA_TITLE: string;
export const QA_BYLINE: { gifts: string; other: string };
export const QA_NAMED: number;
export function shortDate(day: string | undefined): string;
export function updatedLine(day: string | undefined): string;
export function toQaPick(p: { name: string; price?: number; priceAt?: string; priceFrom?: boolean; badges?: readonly string[]; brand?: string; href?: string }): QaPick;
export function toStoreQaPick(p: Parameters<typeof toQaPick>[0], store: string | undefined): QaPick;
export function seoRowsToQaPicks(rows: readonly (readonly [string, string, string, { price?: number; priceAt?: string; priceFrom?: boolean }?])[] | undefined): QaPick[];
export function hasGuideQa(slug: string): boolean;
export function newestPriceDay(picks: readonly { priceAt?: string }[] | undefined): string | undefined;
export function linkKind(href: string | undefined): "" | "social" | "ours";
export function catalogGuideQa(slug: string, picks: QaPick[], today: string): QaItem[];
/** A deals day page's other two sections on `today` (giftGuideDealCounts.ts dealDayParts) and the codes a card's end follows. */
export interface QaDealListed { codes: number; sales: number; storeCodes?: readonly { store: string; code: string; expires?: string }[] }
export function dealsDayQa(slug: string, deals: QaDeal[], today: string, listed: QaDealListed): QaItem[];
export function dealPartsOn(rows: readonly (readonly [string, number, number])[] | undefined, today: string): { codes: number; sales: number };
export function smallBizQa(shops: QaShop[], categories: readonly string[]): QaItem[];
export function holidayHubQa(lights: readonly unknown[], events: readonly unknown[], today: string): QaItem[];
export function faqPageLd(qa: QaItem[]): Record<string, unknown> | null;
export function qaSectionHtml(qa: QaItem[], updated: string | undefined, byline: string): string;
export function withQaSection(body: string, section: string): string;

/** Types for scripts/giftGuidePrices1201.mjs (prices that changed, guide price sweep 12-01). */
export const PRICES_AT_1201: string;
export const PRICES_1201: Record<string, number>;
export function price1201(href: string): number | undefined;
export function withPrice1201<T extends { href: string; price?: number }>(r: T): T;
export const SWAPS_1201: Record<string, { href: string; price: number }>;
export function swapRow1201<T extends { href: string; price?: number }>(r: T): T;
export function pickAt1201<T extends { href: string; price?: number }>(pick: T): T;

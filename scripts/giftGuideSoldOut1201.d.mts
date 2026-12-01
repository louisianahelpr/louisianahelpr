/** Types for scripts/giftGuideSoldOut1201.mjs (sold-out picks hidden until back, 12-01). */
export const SOLD_OUT_AT_1201: string;
export const SOLD_OUT_1201: Record<string, "out" | "swap">;
export const SOLD_OUT_ON_COVER_1201: Record<string, "out" | "swap">;
export function soldOut1201(href: string): boolean;
export function onSale1201<T extends { href: string }>(rows: readonly T[]): T[];

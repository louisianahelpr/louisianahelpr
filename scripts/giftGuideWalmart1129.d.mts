/** Types for scripts/giftGuideWalmart1129.mjs (Amazon -> Walmart switch, owner 2026-11-29). */
export interface WalmartSwitch1129 {
  amazonHref: string;
  guide: string;
  href: string;
  price: number;
  commission: number;
  photo: string;
  file: string;
}
export const WALMART_PRICE_AT_1129: string;
export const WALMART_SWITCH_1129: WalmartSwitch1129[];
export const WALMART_CUTOUTS_1129: [string, string][];
export function walmartSwitch1129(pick: { href?: string } | null | undefined): { href: string; image: string; store: "store-walmart"; price: number; priceAt: string; commission: number } | null;
export function walmartRow1129<T extends { href?: string }>(row: T): T;
export function withWalmart1129<T extends { href?: string }>(pick: T): T;
export function applyWalmart1129<T extends { href?: string }>(pageList: Record<string, T[]>): { moved: number };

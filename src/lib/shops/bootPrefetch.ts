/**
 * The hand-over from the entry's /shops reads (src/boot/shopsPrefetch.ts). The entry must never import this file; only
 * ShopsHomeView does.
 *
 * The first page is handed out ONCE (a refetch must reach the server), only to the member it was read for, only while
 * fresh, only when it was measured from where Browse measures now, and only within a short wait (a stalled prefetch
 * must never hold the cards). Anything else is null, and Browse reads as it always did.
 * Guard: src/test/fixQueue1203/q2-09.test.tsx.
 */
import type { ShopCard } from "./api";

/** Same string as SHOPS_PREFETCH_KEY in the boot module (the test pins it). */
const KEY = "__lhShopsPrefetch";
/** An answer older than this is not handed out: Browse asks afresh. */
export const SHOPS_PREFETCH_MAX_AGE_MS = 30_000;
/** The longest Browse waits on a prefetch still in flight before reading for itself. */
const SHOPS_PREFETCH_WAIT_MS = 3_000;

type First = { lat: number | null; lng: number | null; rows: ShopCard[] } | null;
type Slot = { at: number; userId: string; first: Promise<First> };

export async function takeShopsFirstPage(
  userId: string | undefined,
  from: { lat: number; lng: number } | null,
  now: number = Date.now(),
): Promise<ShopCard[] | null> {
  const w = window as unknown as Record<string, Slot | undefined>;
  const s = w[KEY];
  if (!s) return null;
  w[KEY] = undefined;
  if (s.userId !== userId || now - s.at > SHOPS_PREFETCH_MAX_AGE_MS) return null;
  const a = await Promise.race([s.first.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), SHOPS_PREFETCH_WAIT_MS))]);
  if (!a || !Array.isArray(a.rows) || a.lat !== (from?.lat ?? null) || a.lng !== (from?.lng ?? null)) return null;
  return a.rows;
}

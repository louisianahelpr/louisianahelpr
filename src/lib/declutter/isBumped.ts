/**
 * True while the listing's paid bump is still running. A missing or bad time is "not bumped". Its own file so the item
 * card (every list of items) can say "Ad" without the payment code beside it in bump.ts.
 */
export function isBumped(item: { bumped_until?: string | null }, now: Date = new Date()): boolean {
  if (!item.bumped_until) return false;
  const at = new Date(item.bumped_until).getTime();
  return Number.isFinite(at) && at > now.getTime();
}

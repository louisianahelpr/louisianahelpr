/**
 * SHO-319 (deep audit 12-03): every accepted order card read its own handover (fetchHandovers([order.id])), so ten
 * accepted orders were ten round trips. loadHandover keeps each card's own query key (["shops", "handover", id]) but
 * gathers every id asked for in the same tick into ONE fetchHandovers read.
 */
import { fetchHandovers, type ShopHandover } from "./handover";

let pending: { ids: Set<string>; result: Promise<Map<string, ShopHandover>> } | null = null;

/** One order's handover row (null when the shop has none yet), read together with every other card's in this tick. */
export function loadHandover(orderId: string): Promise<ShopHandover | null> {
  if (!pending) {
    const ids = new Set<string>();
    const result = Promise.resolve().then(() => {
      // A later call starts the next batch; this one is closed.
      pending = null;
      return fetchHandovers([...ids]);
    });
    pending = { ids, result };
  }
  pending.ids.add(orderId);
  return pending.result.then((rows) => rows.get(orderId) ?? null);
}

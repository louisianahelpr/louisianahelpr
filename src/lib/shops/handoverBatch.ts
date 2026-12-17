import { fetchHandovers, type ShopHandover } from "./handover";

/**
 * SHO-276 / SHO-319 (Shops audit 12-03): one order's handover row, read together with every other card that asks in
 * the same tick. Each order card reads its own row (its own ["shops", "handover", id] query key, so a tap refreshes
 * only that card), and a list of 30 cards sent 30 requests on open; now the cards that mount together share one
 * request (100 ids at most per request). null when the order has no handover row yet.
 */
const HANDOVER_BATCH_MAX = 100;
let handoverBatch: { ids: Set<string>; rows: Promise<Map<string, ShopHandover>> } | null = null;

export function fetchHandover(orderId: string): Promise<ShopHandover | null> {
  if (!handoverBatch || handoverBatch.ids.size >= HANDOVER_BATCH_MAX) {
    const ids = new Set<string>();
    // A microtask, not a timer: every card's query starts in the same commit, and fake timers never stall it.
    const rows = Promise.resolve().then(() => {
      if (handoverBatch?.ids === ids) handoverBatch = null;
      return fetchHandovers([...ids]);
    });
    handoverBatch = { ids, rows };
  }
  handoverBatch.ids.add(orderId);
  return handoverBatch.rows.then((m) => m.get(orderId) ?? null);
}

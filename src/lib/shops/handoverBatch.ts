import { fetchHandovers, type ShopHandover } from "@/lib/shops/handover";

/**
 * SHO-319: one order's handover row, read together with every other card's in the same tick. Each order card keeps
 * its own ["shops", "handover", id] query, but the reads made while a list mounts go out as ONE fetchHandovers call
 * instead of one round trip per card. null when the order has no handover row yet.
 */
let handoverBatch: { ids: Set<string>; rows: Promise<Map<string, ShopHandover>> } | null = null;
export function fetchOrderHandover(orderId: string): Promise<ShopHandover | null> {
  if (!handoverBatch) {
    const ids = new Set<string>();
    // A microtask, not a timer: every card's query starts in the same commit, and fake timers never stall it.
    const rows = Promise.resolve().then(() => {
      handoverBatch = null;
      return fetchHandovers([...ids]);
    });
    handoverBatch = { ids, rows };
  }
  handoverBatch.ids.add(orderId);
  return handoverBatch.rows.then((m) => m.get(orderId) ?? null);
}

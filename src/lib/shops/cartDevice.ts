/**
 * SSH-23 (Shops audit 12-27): an order started in one shop showed nowhere else and was gone when the tab closed. Its item
 * quantities stay on this device for 3 days, so the shop's page has them again and Browse says "You started an order at
 * <shop>". Quantities and the shop's name only: the day, the address and the note stay in the tab (shopCart.tsx).
 * Sign-out removes it (src/lib/authSignOut.ts), so the next person on this device never sees it. Small and import-free,
 * as giftPlannerDevice.ts, so sign-out does not pull Shops onto the critical path.
 */
const KEY = "lh-shop-orders";
export const STARTED_ORDER_MS = 3 * 86_400_000;

type Started = { name: string; at: number; qty: Record<string, unknown> };

function readAll(now: number): Record<string, Started> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, Started | null>).filter((e): e is [string, Started] => {
      const o = e[1];
      return !!o && typeof o.name === "string" && !!o.qty && typeof o.qty === "object" && Object.keys(o.qty).length > 0
        && typeof o.at === "number" && o.at <= now && now - o.at < STARTED_ORDER_MS;
    }));
  } catch {
    // Storage off, or a value that isn't ours: no started order, as before this existed.
    return {};
  }
}

function writeAll(all: Record<string, Started>) {
  try {
    if (Object.keys(all).length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage off or full: the order still lives in the tab (shopCart.tsx).
  }
}

/** Keep this shop's order on the device, or forget it when it is empty. */
export function keepStartedOrder(shopId: string, name: string, qty: Record<string, number>, now: number = Date.now()) {
  const all = readAll(now);
  delete all[shopId];
  if (Object.keys(qty).length > 0) all[shopId] = { name, at: now, qty };
  writeAll(all);
}

/** Sent to payment, or paid: never offered again from the device. */
export function forgetStartedOrder(shopId: string) {
  keepStartedOrder(shopId, "", {});
}

export function startedOrderQty(shopId: string, now: number = Date.now()): Record<string, unknown> {
  return readAll(now)[shopId]?.qty ?? {};
}

/** The orders started on this device, newest first. */
export function startedOrders(now: number = Date.now()): { shopId: string; name: string }[] {
  return Object.entries(readAll(now)).sort((a, b) => b[1].at - a[1].at).map(([shopId, o]) => ({ shopId, name: o.name }));
}

/** Sign-out: nothing of it is left on this device. */
export function clearStartedOrders() {
  writeAll({});
}

/**
 * S026 (Shops audit 11-12): one order per shop page, shared by the item cards' item sheet (ShopItemSheet), the order
 * sheet (ShopOrderSheet) and the sticky "Review order" bar. The quantities live in ShopCartProvider (ShopView wraps the
 * page in it); a component rendered without the provider keeps its own quantities, as the order sheet always did.
 * Nothing here is the protection: shops_request_order re-checks every line.
 */
import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { ShopItemOptions } from "@/lib/shops/variants";
import type { ItemPreorder } from "@/lib/shops/preorders";
import { forgetStartedOrder, keepStartedOrder, startedOrderQty } from "@/lib/shops/cartDevice";

/** Quantities keyed by item id, or item:variant for an item with option lists (lineKey). */
export type ShopQty = Record<string, number>;
export type ShopCart = { qty: ShopQty; setQty: Dispatch<SetStateAction<ShopQty>> };

export const MAX_PER_LINE = 20;

export function lineKey(itemId: string, variantId: string | null): string {
  return variantId ? `${itemId}:${variantId}` : itemId;
}

export function maxFor(item: ShopItem): number {
  return item.stock_count == null ? MAX_PER_LINE : Math.min(MAX_PER_LINE, item.stock_count);
}

/** A preorder's most per order: 20, or what its limit has left (paid items; the server counts unpaid pages too). */
export function preorderMax(p: ItemPreorder): number {
  return p.cap == null ? MAX_PER_LINE : Math.max(0, Math.min(MAX_PER_LINE, p.cap - p.ordered));
}

/** The items a dated order can hold: live, in stock, not a download, not a closed or full preorder, and not home food the
 * shop can't take orders for right now (SSH-08: the server would refuse it only after Send). */
export function orderableItems(items: ShopItem[] | undefined, preorders: ReadonlyMap<string, ItemPreorder> | undefined): ShopItem[] {
  return (items ?? []).filter((i) => i.status === "live" && i.kind !== "digital" && !i.orders_closed && (i.stock_count == null || i.stock_count > 0)
    && preorders?.get(i.id)?.open !== false);
}

export type ChosenLine = { item: ShopItem; variantId: string | null; unit: number; n: number };

/** Each chosen line: a plain item, or one combination of an item with option lists (keyed item:variant). */
export function chosenLines(orderable: ShopItem[], options: ReadonlyMap<string, ShopItemOptions> | undefined, qty: ShopQty): ChosenLine[] {
  return orderable.flatMap((i) => {
    const opts = options?.get(i.id);
    if (!opts) return (qty[i.id] ?? 0) > 0 ? [{ item: i, variantId: null, unit: i.price_cents, n: qty[i.id] }] : [];
    return opts.variants
      .filter((v) => v.active && (qty[lineKey(i.id, v.id)] ?? 0) > 0)
      .map((v) => ({ item: i, variantId: v.id as string | null, unit: v.price_cents, n: qty[lineKey(i.id, v.id)] }));
  });
}

/** True for the quantity keys that belong to one item (its plain key and every item:variant key). */
export function isItemKey(key: string, itemId: string): boolean {
  return key === itemId || key.startsWith(`${itemId}:`);
}

const ShopCartContext = createContext<ShopCart | null>(null);

/**
 * SHO-212 (deep audit 12-03): the page's order survives leaving it (backing out of Stripe's page is a full page load;
 * Message and Back unmount it too). Kept per shop in sessionStorage; SSH-23: the quantities also stay on this device for 3
 * days (cartDevice.ts), until the order goes to payment, so a closed tab does not lose them. Every read and write is guarded: storage can be off (private mode) or full, and then the order simply lives in memory as before.
 * The shop whose order went to Stripe is remembered; My orders' "order sent" return clears that shop's order.
 */
const CART_KEY = (shopId: string) => `shop-cart:${shopId}`;
const SENT_KEY = "shop-cart-sent";

export function readStoredCart(shopId: string): ShopQty {
  try {
    const raw = window.sessionStorage.getItem(CART_KEY(shopId));
    const v: unknown = raw ? JSON.parse(raw) : startedOrderQty(shopId);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: ShopQty = {};
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
      if (typeof n === "number" && Number.isInteger(n) && n > 0 && n <= MAX_PER_LINE) out[k] = n;
    }
    return out;
  } catch (err) {
    console.warn("[shops] could not read the saved order", err);
    return {};
  }
}

function writeStoredCart(shopId: string, qty: ShopQty, shopName?: string) {
  const kept = Object.fromEntries(Object.entries(qty).filter(([, n]) => n > 0));
  if (shopName) keepStartedOrder(shopId, shopName, kept);
  try {
    if (Object.keys(kept).length === 0) window.sessionStorage.removeItem(CART_KEY(shopId));
    else window.sessionStorage.setItem(CART_KEY(shopId), JSON.stringify(kept));
  } catch (err) {
    console.warn("[shops] could not save the order", err);
  }
}

/**
 * SSH-04 (audit 2026-12-27): backing out of the payment page kept the items but lost the day, the way it is handed over,
 * the address and the note. They are kept beside the items, in this tab only (an address never outlives the tab), and
 * cleared with them.
 */
type ShopOrderDetails = {
  readyDate: string;
  how: "pickup" | "shop" | "helpr";
  note: string;
  addr: { line1: string; line2: string; city: string; postal_code: string };
  svc: { line1: string; city: string; postal_code: string };
};
const DETAILS_KEY = (shopId: string) => `shop-cart-details:${shopId}`;
const NO_DETAILS: ShopOrderDetails = {
  readyDate: "", how: "pickup", note: "",
  addr: { line1: "", line2: "", city: "", postal_code: "" }, svc: { line1: "", city: "", postal_code: "" },
};

export function readStoredDetails(shopId: string): ShopOrderDetails {
  try {
    const raw = window.sessionStorage.getItem(DETAILS_KEY(shopId));
    const v = (raw ? JSON.parse(raw) : null) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return NO_DETAILS;
    const text = (x: unknown) => (typeof x === "string" ? x : "");
    const part = (x: unknown) => (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const a = part(v.addr);
    const s = part(v.svc);
    return {
      readyDate: /^\d{4}-\d{2}-\d{2}$/.test(text(v.readyDate)) ? text(v.readyDate) : "",
      how: v.how === "shop" || v.how === "helpr" ? v.how : "pickup",
      note: text(v.note),
      addr: { line1: text(a.line1), line2: text(a.line2), city: text(a.city), postal_code: text(a.postal_code) },
      svc: { line1: text(s.line1), city: text(s.city), postal_code: text(s.postal_code) },
    };
  } catch (err) {
    console.warn("[shops] could not read the saved order details", err);
    return NO_DETAILS;
  }
}

export function writeStoredDetails(shopId: string, d: ShopOrderDetails) {
  try {
    if (JSON.stringify(d) === JSON.stringify(NO_DETAILS)) window.sessionStorage.removeItem(DETAILS_KEY(shopId));
    else window.sessionStorage.setItem(DETAILS_KEY(shopId), JSON.stringify(d));
  } catch (err) {
    console.warn("[shops] could not save the order details", err);
  }
}

/** Called as the order goes to the payment page: My orders' "order sent" return clears this shop's saved order. */
export function markShopCartSent(shopId: string) {
  // SSH-23: from here the order may be paid, so only this tab still has it (backing out unpaid puts it back).
  forgetStartedOrder(shopId);
  try {
    window.sessionStorage.setItem(SENT_KEY, shopId);
  } catch (err) {
    console.warn("[shops] could not note the sent order", err);
  }
}

/** My orders, back from a paid payment page: the order that was sent is not offered again. */
export function clearSentShopCart() {
  try {
    const shopId = window.sessionStorage.getItem(SENT_KEY);
    if (shopId) window.sessionStorage.removeItem(CART_KEY(shopId));
    if (shopId) forgetStartedOrder(shopId);
    if (shopId) window.sessionStorage.removeItem(DETAILS_KEY(shopId));
    window.sessionStorage.removeItem(SENT_KEY);
  } catch (err) {
    console.warn("[shops] could not clear the sent order", err);
  }
}

export function ShopCartProvider({ children, shopId, shopName }: { children: ReactNode; /** SHO-212: keeps this shop's order across leaving the page. */ shopId?: string; /** SSH-23: names the order on Browse. */ shopName?: string }) {
  const [qty, setQty] = useState<ShopQty>(() => (shopId ? readStoredCart(shopId) : {}));
  useEffect(() => {
    if (shopId) writeStoredCart(shopId, qty, shopName);
  }, [shopId, shopName, qty]);
  return <ShopCartContext.Provider value={{ qty, setQty }}>{children}</ShopCartContext.Provider>;
}

/** The page's order (inside ShopCartProvider), or this component's own quantities (outside it). */
export function useShopCart(): ShopCart {
  const shared = useContext(ShopCartContext);
  const [qty, setQty] = useState<ShopQty>({});
  return shared ?? { qty, setQty };
}

/** Whether this page shares one order (the item sheet and the review bar appear only then). */
export function useHasShopCart(): boolean {
  return useContext(ShopCartContext) !== null;
}

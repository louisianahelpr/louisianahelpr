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

/** The items a dated order can hold: live, in stock, not a download, not a closed or full preorder. */
export function orderableItems(items: ShopItem[] | undefined, preorders: ReadonlyMap<string, ItemPreorder> | undefined): ShopItem[] {
  return (items ?? []).filter((i) => i.status === "live" && i.kind !== "digital" && (i.stock_count == null || i.stock_count > 0)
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
 * Message and Back unmount it too). Kept per shop in sessionStorage (this tab only, gone when it closes). Every read and
 * write is guarded: storage can be off (private mode) or full, and then the order simply lives in memory as before.
 * The shop whose order went to Stripe is remembered; My orders' "order sent" return clears that shop's order.
 */
const CART_KEY = (shopId: string) => `shop-cart:${shopId}`;
const SENT_KEY = "shop-cart-sent";

export function readStoredCart(shopId: string): ShopQty {
  try {
    const raw = window.sessionStorage.getItem(CART_KEY(shopId));
    const v: unknown = raw ? JSON.parse(raw) : null;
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

function writeStoredCart(shopId: string, qty: ShopQty) {
  try {
    const kept = Object.fromEntries(Object.entries(qty).filter(([, n]) => n > 0));
    if (Object.keys(kept).length === 0) window.sessionStorage.removeItem(CART_KEY(shopId));
    else window.sessionStorage.setItem(CART_KEY(shopId), JSON.stringify(kept));
  } catch (err) {
    console.warn("[shops] could not save the order", err);
  }
}

/** Called as the order goes to the payment page: My orders' "order sent" return clears this shop's saved order. */
export function markShopCartSent(shopId: string) {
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
    window.sessionStorage.removeItem(SENT_KEY);
  } catch (err) {
    console.warn("[shops] could not clear the sent order", err);
  }
}

export function ShopCartProvider({ children, shopId }: { children: ReactNode; /** SHO-212: keeps this shop's order across leaving the page. */ shopId?: string }) {
  const [qty, setQty] = useState<ShopQty>(() => (shopId ? readStoredCart(shopId) : {}));
  useEffect(() => {
    if (shopId) writeStoredCart(shopId, qty);
  }, [shopId, qty]);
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

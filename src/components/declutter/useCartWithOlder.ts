/**
 * DBU-01: the member's cart for the Buying and Selling lists. declutter_my_cart keeps every open order whatever its age;
 * finished orders older than 30 days are read only when asked for: "Show older orders" (?older=1, one state for every
 * list on the tab), or a link (Money > Spent, an old notice) to an order the usual read does not carry.
 * Guard: src/test/olderOrdersStayFindable.test.tsx.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { fetchMyCart, type CartLine } from "@/lib/declutter/api";
import { fetchMyOlderOrders } from "@/lib/declutter/olderOrders";
import { useLinkedOrder } from "./useLinkedOrder";

const NONE: ReadonlySet<string> = new Set();

export function useCartWithOlder() {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const [params] = useSearchParams();
  const linked = useLinkedOrder();
  const asked = params.get("older") === "1";
  const missing = !!linked && !!cart.data && !cart.data.some((l) => l.order_id === linked);
  const older = useQuery({ queryKey: ["declutter", "my-older-orders"], queryFn: fetchMyOlderOrders, enabled: !!cart.data && (asked || missing) });
  const data = useMemo<CartLine[] | undefined>(() => {
    if (!cart.data || !older.data || !(asked || missing)) return cart.data;
    const have = new Set(cart.data.map((l) => l.line_id));
    // A link alone brings its own order, never the whole history.
    return [...cart.data, ...older.data.filter((l) => !have.has(l.line_id) && (asked || l.order_id === linked))];
  }, [cart.data, older.data, asked, missing, linked]);
  const olderIds = useMemo(() => (older.data ? new Set(older.data.map((l) => l.order_id as string)) : NONE), [older.data]);
  return {
    data, olderIds, olderShown: asked,
    /** Everything a linked order could be in has been read, so "not found" may be said. A failed read never says it. */
    settled: !!cart.data && (!missing || older.isSuccess),
    isLoading: cart.isLoading, isError: cart.isError, isSuccess: cart.isSuccess, error: cart.error, refetch: cart.refetch,
  };
}

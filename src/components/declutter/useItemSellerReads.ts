import { useQuery } from "@tanstack/react-query";
import { fetchItemDropState, fetchManageState, fetchMySales, fetchMyItemReview } from "@/lib/declutter/api";
import type { DeclutterItem } from "@/lib/declutter/api";

/**
 * The item page's reads for the drop line and the seller's own panels (drops stopped, what it sold for, the review),
 * moved out of DeclutterItemView.tsx unchanged (component size ratchet, Q184).
 */
export function useItemSellerReads(itemId: string, validId: boolean, isSeller: boolean, user: { id: string } | null | undefined, item: { data?: DeclutterItem | null }) {
  // A failed read hides the drop line (nothing is promised); the item itself still shows.
  const dropState = useQuery({
    queryKey: ["declutter", "item-drop", itemId],
    queryFn: () => fetchItemDropState(itemId),
    enabled: validId && item.data?.status === "live",
  });
  // Board 158: the seller who stopped the drops is never told "Could drop" (same key as the Manage sheet).
  const sellerDrops = useQuery({
    queryKey: ["declutter", "manage", itemId],
    queryFn: () => fetchManageState(itemId),
    enabled: isSeller && item.data?.status === "live",
  });
  // DEC-050: the seller's own sold listing says what it sold for (the paid cart line), not its list price.
  const sales = useQuery({
    queryKey: ["declutter", "sales", user?.id],
    queryFn: () => fetchMySales(user!.id),
    enabled: !!user && isSeller && (item.data?.status === "sold" || item.data?.status === "completed"),
  });
  const review = useQuery({
    queryKey: ["declutter", "my-review", itemId],
    queryFn: () => fetchMyItemReview(itemId),
    // FTUD-169: a held listing (pending_review) reads it too, to say whether the photo check flagged it or didn't finish.
    enabled: isSeller && (item.data?.status === "rejected" || item.data?.status === "removed" || item.data?.status === "pending_review"),
  });
  return { dropState, sellerDrops, sales, review };
}

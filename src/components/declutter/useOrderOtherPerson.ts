/**
 * The other person on a Declutter order: id (from the order row, which both
 * sides may read) and public first name (the seller card's profile read).
 * `who` falls back to their role ("the seller" / "the buyer"), never a pronoun.
 *
 * DEC-172 (fix queue 12-03 Q4-18): once either side blocks the other or one is banned, the card and its sheets no
 * longer name them or show their photo (declutter_order_other_first_name answers no name; 20261112010100's rule).
 * Until that read answers, nothing is named, so a hidden name never shows for a moment.
 */
import { useQuery } from "@tanstack/react-query";
import { fetchSellerCard } from "@/lib/declutter/api";
import { fetchOrderOtherFirstName, fetchOrderOtherPerson } from "@/lib/declutter/reviews";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclReview";

export function useOrderOtherPerson(orderId: string, userId: string, side: "buyer" | "seller") {
  const other = useQuery({ queryKey: ["declutter", "order-other", orderId], queryFn: () => fetchOrderOtherPerson(orderId, userId) });
  const otherId = other.data ?? null;
  const allowed = useQuery({ queryKey: ["declutter", "order-other-name", orderId], queryFn: () => fetchOrderOtherFirstName(orderId), enabled: !!orderId });
  // Null data: the read is not deployed yet, so the card names them as before. A failed read names nobody.
  const named = allowed.isSuccess && (allowed.data === null || allowed.data.first !== null);
  const card = useQuery({
    queryKey: ["declutter", "seller-card", otherId],
    queryFn: () => fetchSellerCard(otherId!),
    enabled: !!otherId && named,
  });
  const first = named ? allowed.data?.first ?? ((card.data?.name ?? "").trim().split(/\s+/)[0] || null) : null;
  return {
    /** The order read has answered (so a missing otherId means nobody is there). */
    loaded: other.isSuccess,
    otherId,
    name: named ? card.data?.name ?? null : null,
    avatarUrl: named ? card.data?.avatarUrl ?? null : null,
    first,
    // DEC-503 (Q4-34): the role in the reader's language.
    who: first ?? (side === "buyer" ? t("dcr.theSeller") : t("dcr.theBuyer")),
  };
}

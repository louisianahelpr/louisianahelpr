/**
 * The other person on a Declutter order: id (from the order row, which both
 * sides may read) and public first name (the seller card's profile read).
 * `who` falls back to their role ("the seller" / "the buyer"), never a pronoun.
 */
import { useQuery } from "@tanstack/react-query";
import { fetchSellerCard } from "@/lib/declutter/api";
import { fetchOrderOtherPerson } from "@/lib/declutter/reviews";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclReview";

export function useOrderOtherPerson(orderId: string, userId: string, side: "buyer" | "seller") {
  const other = useQuery({ queryKey: ["declutter", "order-other", orderId], queryFn: () => fetchOrderOtherPerson(orderId, userId) });
  const otherId = other.data ?? null;
  const card = useQuery({
    queryKey: ["declutter", "seller-card", otherId],
    queryFn: () => fetchSellerCard(otherId!),
    enabled: !!otherId,
  });
  const first = (card.data?.name ?? "").trim().split(/\s+/)[0] || null;
  return {
    otherId,
    name: card.data?.name ?? null,
    avatarUrl: card.data?.avatarUrl ?? null,
    first,
    // DEC-503 (Q4-34): the role in the reader's language.
    who: first ?? (side === "buyer" ? t("dcr.theSeller") : t("dcr.theBuyer")),
  };
}

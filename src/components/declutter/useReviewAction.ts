/**
 * DEC-495 (fix queue 12-03 Q4-54): a done buyer card folds the review under Details, and the handover notice ("Leave
 * the seller a review.") lands on a card with no review button. Once the 24 hours to check it are over, a done order
 * the buyer has not reviewed makes "Leave a review" the card's one action; tapping it opens Details with the review
 * sheet open (markReviewPrompt, the same hand-off "I got it" uses).
 *
 * The same reads and keys DeclutterReviewForm uses (declutter_i_reviewed, the handover row), so opening Details reads
 * nothing twice. No button while it is unknown, already reviewed (this device's mark or the server's), or after the
 * review window closed (14 days after the handover, DEC-497).
 */
import { useQuery } from "@tanstack/react-query";
import { fetchIReviewed, fetchMyHandover } from "@/lib/declutter/handover";
import { rememberedReviewed } from "./useFoldableSales";
import { REVIEW_WINDOW_MS } from "./DeclutterReviewForm";

/** buyerNextAction-style English name; BuyingOrders' ACTION_KEYS says it in the member's language. */
export const REVIEW_ACTION = "Leave a review";

/** `eligible`: a buyer's done order with no problem, no refund in play and the check window over. */
export function useReviewAction(orderId: string, eligible: boolean, now: number = Date.now()): boolean {
  const on = eligible && !rememberedReviewed(orderId, "buyer");
  const mine = useQuery({ queryKey: ["declutter", "i-reviewed", orderId], queryFn: () => fetchIReviewed(orderId), enabled: on });
  const handover = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId), enabled: on });
  if (!on || mine.data !== false) return false;
  const handedAt = handover.data?.confirmed_at ? Date.parse(handover.data.confirmed_at) : NaN;
  return Number.isFinite(handedAt) && handedAt + REVIEW_WINDOW_MS > now;
}

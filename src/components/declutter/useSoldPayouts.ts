/**
 * Selling's payout reads for its sold rows (moved out of DeclutterHomeView.tsx to keep it under the component-size
 * threshold).
 *
 * #60: where each sold listing's payout stands, from the same read and key as the sold cards' payout line.
 * DEC-277 (folded duplicate): what else the row's payout words need, from the sources the sale card reads:
 * - needsBank: no payout account ready (payoutAccountReady) while setup is open, so a waiting payout waits on the bank;
 * - sellerSaid: the seller tapped "Picked up" / "Handed over" on a sold (not yet handed over) order and the buyer has
 *   not answered (declutter_my_handover's seller_confirmed_at, the same query key as the card's handover read), so the
 *   money goes out in about 48 hours, not 24.
 */
import { useQueries, useQuery } from "@tanstack/react-query";
import type { DeclutterItem, MySale } from "@/lib/declutter/api";
import { fetchMyHandover, fetchMyPayouts, type MyPayout } from "@/lib/declutter/handover";
import type { SoldPayoutWait } from "@/lib/declutter/soldPayout";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { payoutAccountReady } from "@/lib/payoutAccountReady";

export function useSoldPayouts(userId: string, items: DeclutterItem[], sales: Map<string, MySale> | undefined, enabled: boolean) {
  const payouts = useQuery({ queryKey: ["declutter", "payouts", userId], queryFn: () => fetchMyPayouts(userId), enabled });
  const { profile } = useCurrentUser();
  const setupPaused = usePayoutSetupPaused();
  const needsBank = !!profile && !setupPaused && !payoutAccountReady(profile);
  const orderOf = (itemId: string) => sales?.get(itemId)?.orderId ?? null;
  // Only a paid listing still waiting for its handover ("sold") reads the handover; a free claim has no payout words.
  const soldOrders = items.filter((i) => i.status === "sold" && i.current_price_cents > 0).map((i) => orderOf(i.id)).filter((id): id is string => !!id);
  const handovers = useQueries({
    queries: soldOrders.map((id) => ({ queryKey: ["declutter", "handover", id], queryFn: () => fetchMyHandover(id), enabled })),
  });
  const said = new Set(handovers.flatMap((q) => (q.data?.seller_confirmed_at ? [q.data.order_id] : [])));
  const payoutOf = (itemId: string): MyPayout | null => {
    const orderId = orderOf(itemId);
    return orderId ? (payouts.data ?? []).find((p) => p.order_id === orderId) ?? null : null;
  };
  const waitOf = (itemId: string): SoldPayoutWait => {
    const orderId = orderOf(itemId);
    return { needsBank, sellerSaid: !!orderId && said.has(orderId) };
  };
  return { payoutOf, waitOf };
}

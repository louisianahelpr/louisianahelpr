import { useQuery } from "@tanstack/react-query";
import type { SalePayout } from "@/lib/declutter/salePayouts";
// The small module, not the whole Declutter api (the Money chunk stays light).
import { fetchMyCart } from "@/lib/declutter/myReads";
import { useOrderManagerShares } from "@/lib/declutter/managerMode";
import { useFeesOwed } from "@/components/money/payoutProblems";
import { salesBeforeHandoverNet, type SalesBeforeHandover } from "./salesComing";

/**
 * DEC-293: the seller's paid sales not handed over yet, at what the handover will pay (salesBeforeHandoverNet), from
 * the Selling tab's own cart read and key (no new request once Selling has run). Null until the cart and the payout
 * rows have both answered (before that a line with no payout row is not known to be pre-handover), and when none.
 */
export function useSalesBeforeHandover(userId: string, salePayouts: SalePayout[] | undefined): SalesBeforeHandover | null {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: !!userId });
  const shares = useOrderManagerShares();
  const owed = useFeesOwed();
  if (!cart.data || !salePayouts) return null;
  return salesBeforeHandoverNet(cart.data, salePayouts, shares.data ?? [], owed.data ?? []);
}

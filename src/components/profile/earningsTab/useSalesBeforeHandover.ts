import { useQuery } from "@tanstack/react-query";
import type { SalePayout } from "@/lib/declutter/salePayouts";
// The small module, not the whole Declutter api (the Money chunk stays light).
import { fetchMyCart } from "@/lib/declutter/myReads";
import { fetchOpenProblemOrders, openProblemOrdersKey } from "@/lib/declutter/openProblemOrders";
import { useOrderManagerShares } from "@/lib/declutter/managerMode";
import { useFeesOwed } from "@/components/money/payoutProblems";
import { salesBeforeHandoverNet, type SalesBeforeHandover } from "./salesComing";

/**
 * DEC-293: the seller's paid sales not handed over yet, at what the handover will pay (salesBeforeHandoverNet), from
 * the Selling tab's own cart read and key (no new request once Selling has run). Null until the cart and the payout
 * rows have both answered (before that a line with no payout row is not known to be pre-handover), and when none.
 */
export function useSalesBeforeHandover(userId: string, salePayouts: SalePayout[] | undefined): SalesBeforeHandover | null {
  const { cart, shares, owed } = useBeforeHandoverReads(userId);
  const problems = useOpenProblemOrders(!!userId);
  if (!cart.data || !salePayouts || !problems.data) return null;
  return salesBeforeHandoverNet(cart.data, salePayouts, shares.data ?? [], owed.data ?? [], problems.data);
}

/** The orders whose money a problem holds, one read for every sum (openProblemOrders.ts). */
export const useOpenProblemOrders = (enabled: boolean) => useQuery({ queryKey: openProblemOrdersKey, queryFn: fetchOpenProblemOrders, enabled });

function useBeforeHandoverReads(userId: string) {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: !!userId });
  const shares = useOrderManagerShares();
  const owed = useFeesOwed();
  return { cart, shares, owed };
}

/** A read has answered (data or error), or will never run (disabled: React Query v5 keeps it pending, fetch idle). */
export function readSettled(q: { isPending: boolean; fetchStatus: string }): boolean {
  return !q.isPending || q.fetchStatus === "idle";
}

/**
 * Q3-24 review (FTU-1345 / FTU-0668 / V-314): whether useSalesBeforeHandover's answer is final, so You › Money can
 * decide "brand-new" (no sales at all) inside its arrival gate instead of drawing the new-member card and swapping it
 * for the summary when the cart lands. `answered`: the cart read succeeded (a failed cart read says nothing about sales).
 * Same reads and keys as useSalesBeforeHandover, so it adds no request.
 */
export function useSalesBeforeHandoverSettled(userId: string): { settled: boolean; answered: boolean } {
  const { cart, shares, owed } = useBeforeHandoverReads(userId);
  if (!userId) return { settled: true, answered: false };
  return { settled: readSettled(cart) && readSettled(shares) && readSettled(owed), answered: cart.data !== undefined };
}

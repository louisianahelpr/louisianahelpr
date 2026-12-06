import { useQuery } from "@tanstack/react-query";
import { fetchPayoutStatus, payoutStatusQueryOptions, type PayoutAccountStatus } from "@/lib/payoutSetupQueries";
import { queryKeys } from "@/lib/queryKeys";
import { useCurrentUser } from "@/hooks/useCurrentUser";

/**
 * DEC-287: the seller finished Stripe and Stripe is still checking the bank (connected, details submitted, nothing
 * left to give, payouts not on yet). PayoutSetupForm's own "Checking your bank" state, the same test, so the Declutter
 * screens stop telling that seller to "Set up payouts" again.
 */
export function payoutCheckingOf(s: Pick<PayoutAccountStatus, "connected" | "details_submitted" | "payouts_enabled" | "requirements"> | null | undefined): boolean {
  return !!s?.connected && !!s.details_submitted && !s.payouts_enabled && (s.requirements?.length ?? 0) === 0;
}

/** Module level, so TanStack runs it once per answer (see selectConnectStatus in useStripeConnectStatus). */
function selectChecking(raw: PayoutAccountStatus | null): boolean {
  return payoutCheckingOf(raw);
}

/**
 * The same key and request as useStripeConnectStatus and PayoutSetupForm (one Stripe call shared by all three), asked
 * only when `enabled` (the caller already knows payouts are not ready). False while loading or on error: the caller
 * then keeps its "set up payouts" words, as before.
 */
export function usePayoutChecking(enabled = true): boolean {
  const { user, profile } = useCurrentUser();
  const userId = user?.id ?? "";
  const q = useQuery({
    queryKey: queryKeys.payoutSetup.status(userId),
    queryFn: fetchPayoutStatus,
    enabled: enabled && !!userId && !!profile,
    ...payoutStatusQueryOptions,
    select: selectChecking,
  });
  return q.data === true;
}

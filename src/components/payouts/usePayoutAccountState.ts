import { useQuery } from "@tanstack/react-query";
import { fetchPayoutStatus, payoutStatusQueryOptions, type PayoutAccountStatus } from "@/lib/payoutSetupQueries";
import { queryKeys } from "@/lib/queryKeys";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { payoutAccountState, type PayoutAccountState } from "@/components/payouts/payoutAccountState";

/** Module level, so TanStack runs it once per answer (see selectChecking in usePayoutChecking). */
function selectState(raw: PayoutAccountStatus | null): PayoutAccountState {
  return payoutAccountState(raw);
}

/**
 * The payout card's state (payoutAccountState) for screens around the card (fix queue 12-3 Q1-21, FTU-1338 / JOB-324:
 * the Money wallet's line follows the card). The same key and request as PayoutSetupForm, so it adds no Stripe call.
 * Null while loading, on error, or when not `enabled`: the caller then keeps its old words.
 */
export function usePayoutAccountState(enabled: boolean): PayoutAccountState | null {
  const { user, profile } = useCurrentUser();
  const userId = user?.id ?? "";
  const q = useQuery({
    queryKey: queryKeys.payoutSetup.status(userId),
    queryFn: fetchPayoutStatus,
    enabled: enabled && !!userId && !!profile,
    ...payoutStatusQueryOptions,
    select: selectState,
  });
  return enabled ? q.data ?? null : null;
}

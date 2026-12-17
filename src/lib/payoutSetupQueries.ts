/**
 * Shared fetchers + query options for the two `stripe-connect` reads that back
 * the payout section of /profile.
 *
 * Why this file exists: both reads are edge-function → Stripe round trips, the
 * slowest CLASS of request in the app. Measured against prod (2026-09-11):
 * a direct PostgREST read is 101-118ms, an RPC 103-118ms, an edge function
 * with no third-party hop 128ms — and `stripe-connect {action:"status"}` is
 * 395ms. The Deno runtime is ~20ms of that; the Stripe hop is the rest. So the
 * only two levers are (a) fire it before the user navigates and (b) let the
 * answer outlive one screen. Both need the fetchers to live outside the
 * component that renders them, so `usePrefetchUserData` can warm the exact
 * same query keys the form will read.
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { isNetworkFailure } from "@/lib/networkFailure";
import { unwrap, functionErrorMessage, functionErrorBody } from "@/lib/supabaseResult";
import { queryKeys } from "@/lib/queryKeys";
import { PERSIST_MAX_AGE_MS } from "@/lib/queryPersister";

export type PayoutAccountStatus = {
  connected: boolean;
  details_submitted: boolean;
  payouts_enabled: boolean;
  transfers_status: string;
  requirements: string[];
  /** DEC-285: this very check cleared an account Stripe no longer accepts, so the member is told why setup is back. */
  cleared?: boolean;
  /** JOB-349: stripe-connect refused this account (403 payout_account_blocked); retrying gets the same answer. */
  blocked?: boolean;
  /** JOB-324: Stripe's reason payouts are off (rejected.*, under_review, requirements.pending_verification...); null when none. */
  disabled_reason?: string | null;
  /** JOB-328: what is overdue, and when Stripe pauses payouts if what is due is not sent (unix seconds). */
  past_due?: string[];
  current_deadline?: number | null;
};

export type PayoutMethod = {
  id: string;
  type: string;
  last4: string;
  bank_name: string | null;
  brand: string | null;
  default_for_currency: boolean;
};

/**
 * stripe-connect's answer after it CONFIRMED and CLEARED an unusable Connect
 * account (a deleted acct_, or a sandbox one under the live key; Q859): a 409
 * whose body says `recoverable: true` (stripe-connect/index.ts, the
 * isStaleAccountErr branch). Not a failure: the helper now has no account,
 * which is exactly the edge function's own no-account answer.
 *
 * Sentry JAVASCRIPT-1Q (14 events / 7 users on /profile by 2026-10-27): both
 * fetchers reported this as an error, and fetchPayoutStatus threw it, so the
 * helper saw "We couldn't check your payout status" instead of the set-up
 * flow. The status is 409 AND the flag, nothing wider: a 5xx is still a
 * failure even if a body ever carried the flag.
 */
export async function payoutAccountWasCleared(err: unknown): Promise<boolean> {
  const ctx = (err as { context?: unknown } | null)?.context;
  if (!(ctx instanceof Response) || ctx.status !== 409) return false;
  return (await functionErrorBody(err))?.recoverable === true;
}

/** JOB-349: stripe-connect's 403 for an account it will not use (ban-evasion match). */
export async function payoutAccountBlocked(err: unknown): Promise<boolean> {
  const ctx = (err as { context?: unknown } | null)?.context;
  if (!(ctx instanceof Response) || ctx.status !== 403) return false;
  return (await functionErrorBody(err))?.code === "payout_account_blocked";
}

/** The edge function's own no-account answer (stripe-connect "status", no stripe_account_id). */
export const NO_PAYOUT_ACCOUNT: PayoutAccountStatus = {
  connected: false,
  details_submitted: false,
  payouts_enabled: false,
  transfers_status: "inactive",
  requirements: [],
};

/**
 * A request that never reached stripe-connect (a dropped connection on a slow
 * phone: supabase-js's FunctionsFetchError) is a warning, not an error: the
 * function never answered, the helper is shown "couldn't check", and
 * queryClient.ts already counts the same network drops as warnings. A refusal
 * the function DID send (non-2xx with a body) stays an error. 2026-11-05: 8 of
 * the 17 prod "Failed to send a request to the Edge Function" error rows in 30
 * days were these two sources.
 */
export function payoutFailureSeverity(err: unknown): "warning" | "error" {
  return isNetworkFailure(err) ? "warning" : "error";
}

/** What either fetcher reads from React Query's context: the user-scoped key (["payout-setup", kind, userId]) and the client. */
type PayoutQueryContext = { queryKey?: readonly unknown[]; client?: QueryClient };

/**
 * DEC-285: the viewers whose account a payout read cleared in this tab. Either read (status or methods, which run
 * side by side) can be the one stripe-connect answers with the clearing 409; the other then just sees no account.
 */
const clearedFor = new Set<string>();
const viewerOf = (ctx?: PayoutQueryContext): string => {
  const id = ctx?.queryKey?.[2];
  return typeof id === "string" ? id : "";
};

/**
 * A failed status check THROWS rather than resolving to null. Resolving null
 * made a transient stripe-connect failure indistinguishable from a brand-new
 * account, so a fully connected helper could open the form and be told
 * "Connect to start earning".
 */
export async function fetchPayoutStatus(ctx?: PayoutQueryContext): Promise<PayoutAccountStatus | null> {
  try {
    const data = unwrap(await supabase.functions.invoke("stripe-connect", { body: { action: "status" } }));
    const status = (data as PayoutAccountStatus | null) || null;
    // DEC-285: the methods read ran alongside and was the one that cleared the account, so this read simply found
    // none. It still says why setup is back.
    if (status && !status.connected && clearedFor.has(viewerOf(ctx))) return { ...status, cleared: true };
    return status;
  } catch (err: unknown) {
    // A cleared account is the no-account answer (the set-up flow), never null:
    // useStripeConnectStatus's select reports and throws on null.
    if (await payoutAccountWasCleared(err)) {
      clearedFor.add(viewerOf(ctx));
      return { ...NO_PAYOUT_ACCOUNT, cleared: true };
    }
    // JOB-349: a blocked account is an answer, not a failure: every Retry would get the same 403.
    if (await payoutAccountBlocked(err)) return { ...NO_PAYOUT_ACCOUNT, blocked: true };
    // The edge function's own reason, not the SDK's generic non-2xx message
    // (Sentry JAVASCRIPT-1Q: its 2026-10-26 event came from this path).
    const detail = await functionErrorMessage(err, "(no edge-fn body)");
    report(err, { severity: payoutFailureSeverity(err), tags: { source: "PayoutSetupForm.status" }, context: { edge_fn_detail: detail } });
    throw err;
  }
}

/** Methods are additive detail — degrade to an empty list, but never silently. */
export async function fetchPayoutMethods(ctx?: PayoutQueryContext): Promise<PayoutMethod[]> {
  try {
    const res = await supabase.functions.invoke("stripe-connect", { body: { action: "list_payout_methods" } });
    if (res.error) {
      // The same cleared account answers list_payout_methods with the same
      // 409: nothing to list, and nothing to report.
      if (await payoutAccountWasCleared(res.error)) {
        // DEC-285: this read may be the one that cleared it. Recorded so a status read still in flight comes back
        // marked cleared, and a status answer already cached is marked now.
        const viewer = viewerOf(ctx);
        clearedFor.add(viewer);
        if (viewer) ctx?.client?.setQueryData<PayoutAccountStatus | null>(queryKeys.payoutSetup.status(viewer), (old) =>
          old && !old.connected ? { ...old, cleared: true } : old);
        return [];
      }
      // Extract the body message so Sentry shows the actual edge-fn reason
      // ("Your previous payout account is no longer valid", "Could not load
      // your profile — please try again", etc.) rather than the generic SDK
      // "Edge Function returned a non-2xx status code" (Sentry JAVASCRIPT-1Q).
      const detail = await functionErrorMessage(res.error, "(no edge-fn body)");
      report(res.error, { severity: payoutFailureSeverity(res.error), tags: { source: "PayoutSetupForm.methods" }, context: { edge_fn_detail: detail } });
      return [];
    }
    return (res.data?.methods as PayoutMethod[] | undefined) || [];
  } catch (err: unknown) {
    report(err, { severity: payoutFailureSeverity(err), tags: { source: "PayoutSetupForm.methods" } });
    return [];
  }
}

/**
 * PERSISTENCE POLICY — read this before copying these options.
 *
 * `methods` is the payout METHOD LIST: bank names, card brands, last4, which
 * one is default. It is a settings list. A 24h-stale copy of it shows the same
 * bank it showed yesterday and is corrected by the background revalidate a
 * beat later; nothing is gated on it. It gets `gcTime = PERSIST_MAX_AGE_MS`
 * and is written to IndexedDB.
 *
 * `status` is NOT persisted (`meta.persist === false`), deliberately. It
 * carries `payouts_enabled` and `requirements` — the answer to "will Stripe
 * actually pay this helper". A stale `payouts_enabled: true` rehydrated from
 * disk after Stripe raised a new requirement tells a helper they are set up to
 * be paid when they are not, which is a money-trust failure, not a stale
 * label. Its `gcTime` is still raised so the answer survives navigation within
 * a session (that is the /profile win the prefetch is buying); it simply dies
 * with the tab instead of living on disk for a day.
 */
export const payoutStatusQueryOptions = {
  staleTime: 60_000,
  gcTime: PERSIST_MAX_AGE_MS,
  meta: { persist: false },
} as const;

export const payoutMethodsQueryOptions = {
  staleTime: 60_000,
  gcTime: PERSIST_MAX_AGE_MS,
} as const;

/**
 * Warm both from an idle callback on a screen the user is already looking at,
 * so the 395ms Stripe hop is spent while they read the dashboard rather than
 * while they stare at /profile. `prefetchQuery` is a no-op when the key is
 * already fresh, and it never throws — a failed warm just leaves the form to
 * fetch normally.
 */
export function prefetchPayoutSetup(queryClient: QueryClient, userId: string) {
  void queryClient.prefetchQuery({
    queryKey: queryKeys.payoutSetup.status(userId),
    queryFn: fetchPayoutStatus,
    ...payoutStatusQueryOptions,
  });
  void queryClient.prefetchQuery({
    queryKey: queryKeys.payoutSetup.methods(userId),
    queryFn: fetchPayoutMethods,
    ...payoutMethodsQueryOptions,
  });
}

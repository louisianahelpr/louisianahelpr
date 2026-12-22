import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { isRejectedAccount } from "../_shared/livePayoutGate.ts";

/** The parts of a Stripe account this reads. */
type AccountLike = Parameters<typeof isRejectedAccount>[0] & {
  id: string;
  details_submitted?: boolean;
  payouts_enabled?: boolean;
  requirements?: { currently_due?: string[] | null; past_due?: string[] | null } | null;
};

/** FTU-1437: the member gave Stripe everything and Stripe has not turned payouts on yet: nothing for them to do. */
function stripeIsCheckingBank(account: AccountLike): boolean {
  return account.details_submitted === true
    && account.payouts_enabled !== true
    && (account.requirements?.currently_due?.length ?? 0) === 0
    && (account.requirements?.past_due?.length ?? 0) === 0
    && !isRejectedAccount(account);
}

/** Has a stamp from a live read recent enough to trust (the SQL ladder uses the same 72 hours). */
export function payoutCheckingIsFresh(at: string | null | undefined, now = Date.now()): boolean {
  return !!at && now - Date.parse(at) < 72 * 3_600_000;
}

/**
 * Stamp or clear profiles.stripe_payout_checking_at from a live account read, so claim_payout_setup_reminders does
 * not ask a member to redo setup. Best effort: only reminders read it, so a failure is logged, never thrown, and
 * zero rows is legitimate (the profile no longer points at this account).
 */
export async function recordPayoutChecking(admin: SupabaseClient, userId: string, account: AccountLike): Promise<void> {
  try {
    const { error } = await admin
      .from("profiles")
      .update({ stripe_payout_checking_at: stripeIsCheckingBank(account) ? new Date().toISOString() : null })
      .eq("user_id", userId)
      .eq("stripe_account_id", account.id)
      .select("id");
    if (error) console.error(`[payoutChecking] stamp failed for ${userId}: ${error.message}`);
  } catch (e) {
    console.error(`[payoutChecking] stamp failed for ${userId}: ${caughtMessage(e)}`);
  }
}

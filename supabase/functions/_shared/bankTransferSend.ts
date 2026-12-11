// OWN-8 (owner 2026-12-11): send a member's Stripe balance to their bank.
//
// One path for both callers:
//   - send-to-bank, when the member presses Send (free at $100 or more, $2.25 under);
//   - the hourly free sweep (bankTransferSweep.ts), which sends a balance of $100
//     or more on its own, so nobody has to press anything to be paid for free.
//
// Money safety, the same machinery the old instant cash-out fee used, because a
// bank transfer is recorded in the same table (instant_payouts, kind 'bank'):
//   1. ONE row per attempt, written BEFORE any money moves. The table allows one
//      pending row per member (instant_payouts_one_pending_per_helper), and refuses
//      a new row while an earlier fee is still owed back
//      (refuse_instant_payout_while_fee_owed), so two sends can never overlap.
//   2. The fee and the payout each carry an idempotency key built from that row's
//      id, so a retry of the same attempt can never take the fee twice or pay twice.
//   3. The fee is taken BEFORE the payout. If the fee cannot be taken, nothing is
//      sent. If the payout fails after the fee was taken, the fee goes straight
//      back (returnInstantFee), and if that fails the hourly run returns it
//      (redriveInstantFeeReturns). If the bank returns the payout later,
//      stripe-webhook's payout.failed marks the fee owed again and the hourly run
//      returns it. A failed or returned transfer never keeps its fee.
//   4. The amounts are worked out here, from the balance Stripe reports right now;
//      a member's own number is only compared with it, never used.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { returnInstantFee, type FeeOutcome } from "../_shared/instantPayoutFeeReturn.ts";
import { quoteBankTransfer, type BankTransferQuote } from "../_shared/bankTransferFee.ts";
import { isUnusableConnectAccountError } from "../_shared/stripeAccountUsable.ts";
import { checkIdentityHold, checkPayoutHold } from "../_shared/payoutHold.ts";

// deno-lint-ignore no-explicit-any
type Db = { from: (t: string) => any; rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> };

export interface SendDeps {
  stripe: Stripe;
  db: Db;
  /** A test account: its alerts go to the digest, never the owner's phone. */
  seed: boolean;
}

export interface SendArgs {
  helperId: string;
  stripeAccount: string;
  /** The gross the member saw and confirmed; a different live balance is refused. Null for the sweep. */
  confirmedGrossCents: number | null;
  /** The sweep sends only free transfers. */
  onlyIfFree: boolean;
}

export type SendOutcome =
  | { ok: true; rowId: string; payoutId: string; quote: BankTransferQuote; arrivalDate: number | null }
  | {
      ok: false;
      status: number;
      code:
        | "nothing_to_send"
        | "too_small"
        | "not_free"
        | "balance_changed"
        | "already_sending"
        | "fee_unresolved"
        | "payouts_not_enabled"
        | "account_unusable"
        | "held"
        | "send_failed";
      quote: BankTransferQuote | null;
      /** What happened to the fee on a failed send. */
      fee?: FeeOutcome | "pending" | "none";
    };

/**
 * The member's available USD balance, in cents, as Stripe reports it now. Null when
 * Stripe says the stored account can't be used (gone, or a test id under the live key).
 */
export async function availableUsdCents(stripe: Stripe, stripeAccount: string): Promise<number | null> {
  try {
    const balance = await stripe.balance.retrieve({ stripeAccount });
    return balance?.available?.find((b) => b.currency === "usd")?.amount ?? 0;
  } catch (err) {
    if (isUnusableConnectAccountError(err)) return null;
    throw err;
  }
}

/** Can this account receive a payout at all? Read before any fee is taken. */
async function payoutsEnabled(stripe: Stripe, stripeAccount: string): Promise<"yes" | "no" | "unusable"> {
  try {
    const acct = await stripe.accounts.retrieve(stripeAccount);
    return acct?.payouts_enabled ? "yes" : "no";
  } catch (err) {
    if (isUnusableConnectAccountError(err)) return "unusable";
    throw err;
  }
}

export async function sendToBank(deps: SendDeps, args: SendArgs): Promise<SendOutcome> {
  const { stripe, db, seed } = deps;
  const { helperId, stripeAccount } = args;

  // Holds first, here as well as in each caller: no path into this sends a held member's money.
  const hold = await checkPayoutHold(db, helperId);
  if (hold.kind === "error") throw new Error(`payout hold read failed: ${hold.message}`);
  if (hold.kind === "held") return { ok: false, status: 409, code: "held", quote: null };
  const idHold = await checkIdentityHold(db, helperId);
  if (idHold.kind === "error") throw new Error(`identity hold read failed: ${idHold.message}`);
  if (idHold.kind === "waits") return { ok: false, status: 409, code: "held", quote: null };

  const enabled = await payoutsEnabled(stripe, stripeAccount);
  if (enabled === "unusable") return { ok: false, status: 409, code: "account_unusable", quote: null };
  if (enabled === "no") return { ok: false, status: 409, code: "payouts_not_enabled", quote: null };

  const available = await availableUsdCents(stripe, stripeAccount);
  if (available === null) return { ok: false, status: 409, code: "account_unusable", quote: null };
  const quote = quoteBankTransfer(available);
  if (!quote.sendable) return { ok: false, status: 409, code: quote.reason === "too_small" ? "too_small" : "nothing_to_send", quote };
  if (args.onlyIfFree && quote.feeCents > 0) return { ok: false, status: 409, code: "not_free", quote };
  if (args.confirmedGrossCents !== null && args.confirmedGrossCents !== quote.grossCents) {
    return { ok: false, status: 409, code: "balance_changed", quote };
  }

  // 1. The attempt's row, before any money moves.
  const { data: inserted, error: insertErr } = await db
    .from("instant_payouts")
    .insert({
      helper_id: helperId,
      kind: "bank",
      gross_amount: quote.grossCents / 100,
      fee_amount: quote.feeCents / 100,
      net_amount: quote.netCents / 100,
      status: "pending",
      fee_state: quote.feeCents > 0 ? "attempting" : "none",
    })
    .select("id, created_at")
    .single();
  if (insertErr) {
    if (insertErr.code === "23505") return { ok: false, status: 409, code: "already_sending", quote };
    if (insertErr.code === "IP001") return { ok: false, status: 409, code: "fee_unresolved", quote };
    throw new Error(`could not record the bank transfer: ${insertErr.message}`);
  }
  const row = inserted as { id: string; created_at: string };

  const update = async (patch: Record<string, unknown>, onlyPending = true) => {
    let q = db.from("instant_payouts").update(patch).eq("id", row.id);
    if (onlyPending) q = q.eq("status", "pending");
    const { data, error } = await q.select("id");
    return { ok: !error && Array.isArray(data) && data.length > 0, error: error?.message ?? (data?.length ? null : "zero rows") };
  };

  // 2. The fee, from the member's own balance to the platform, keyed on the attempt.
  let feeTransferId: string | null = null;
  if (quote.feeCents > 0) {
    try {
      const platformId = (await stripe.accounts.retrieve()).id;
      const fee = await stripe.transfers.create(
        {
          amount: quote.feeCents,
          currency: "usd",
          destination: platformId,
          description: "Bank transfer fee",
          metadata: { helper_id: helperId, instant_payout_id: row.id, type: "bank_transfer_fee" },
        },
        { stripeAccount, idempotencyKey: `bank-transfer-fee-${row.id}` },
      );
      feeTransferId = fee.id;
      const taken = await update({ fee_state: "taken", fee_transfer_id: fee.id });
      if (!taken.ok) console.error(`[bank-transfer] could not record the fee taken on ${row.id}: ${taken.error}`);
    } catch (feeErr) {
      // No payout without the fee. Whether Stripe took it is unknown on a
      // connection or 5xx error, so the row stays "attempting" and the return
      // path looks the transfer up by this attempt's id; a clear refusal is
      // "not_taken". Either way nothing is sent.
      const info = feeErr as { type?: string; statusCode?: number } | null;
      const unknown = info?.type === "StripeConnectionError" || info?.type === "StripeAPIError" ||
        (typeof info?.statusCode === "number" && info.statusCode >= 500);
      const msg = caughtMessage(feeErr);
      const marked = await update({ status: "failed", fee_state: unknown ? "attempting" : "not_taken", error_message: `fee not taken: ${msg}`.slice(0, 500) });
      if (!marked.ok) console.error(`[bank-transfer] could not mark ${row.id} failed after the fee error: ${marked.error}`);
      // Review (lh-money-escrow on 07d587b408 #1): an unknown result is NOT looked up now. Stripe may not list a
      // transfer it made a moment ago, and a lookup that finds nothing records "not_taken" for good, which could keep a
      // fee with no payout. The row stays "attempting"; the hourly run (redriveInstantFeeReturns) returns it.
      const fee: "pending" | "none" = unknown ? "pending" : "none";
      return { ok: false, status: 502, code: "send_failed", quote, fee };
    }
  }

  // 3. The payout to the bank, keyed on the attempt. Standard: no instant option exists.
  try {
    const payout = await stripe.payouts.create(
      {
        amount: quote.netCents,
        currency: "usd",
        method: "standard",
        description: "Helpr bank transfer",
        metadata: {
          helper_id: helperId,
          instant_payout_id: row.id,
          kind: "bank",
          gross_cents: String(quote.grossCents),
          fee_cents: String(quote.feeCents),
        },
      },
      { stripeAccount, idempotencyKey: `bank-transfer-payout-${row.id}` },
    );
    const done = await update({
      status: "completed",
      stripe_payout_id: payout.id,
      fee_state: quote.feeCents > 0 ? "kept" : "none",
      fee_transfer_id: feeTransferId,
    });
    if (!done.ok) {
      console.error(`CRITICAL: [bank-transfer] payout ${payout.id} sent but row ${row.id} not completed: ${done.error}`);
      await postSlackOpsAlert({
        seed,
        kind: "payout_failed",
        severity: "critical",
        title: "Bank transfer sent but its record was not completed",
        message: "The payout went to the member's bank but its instant_payouts row could not be marked completed. The reaper releases it within about 90 minutes; check the row against Stripe.",
        fields: { "Row": row.id, "Helper ID": helperId, "Stripe payout": payout.id, Reason: String(done.error).slice(0, 200) },
      });
    }
    return { ok: true, rowId: row.id, payoutId: payout.id, quote, arrivalDate: payout.arrival_date ?? null };
  } catch (payoutErr) {
    // Not swallowed: the failure is written on the row, logged, the fee goes back, and the caller tells the member.
    const msg = caughtMessage(payoutErr);
    console.error("[bank-transfer] payout failed:", msg);
    const marked = await update({ status: "failed", error_message: `payout failed: ${msg}`.slice(0, 500), fee_transfer_id: feeTransferId });
    if (!marked.ok) console.error(`[bank-transfer] could not mark ${row.id} failed after the payout error: ${marked.error}`);
    const fee = quote.feeCents > 0
      ? await giveFeeBack(deps, row, stripeAccount, quote.feeCents, feeTransferId, msg, helperId)
      : "none";
    return { ok: false, status: 502, code: "send_failed", quote, fee };
  }
}

/** The payout did not go: the fee goes back now, or the hourly run returns it. */
async function giveFeeBack(
  deps: SendDeps,
  row: { id: string; created_at: string },
  stripeAccount: string,
  feeCents: number,
  feeTransferId: string | null,
  why: string,
  helperId: string,
): Promise<FeeOutcome | "pending"> {
  try {
    return await returnInstantFee(deps.stripe, deps.db, {
      id: row.id,
      created_at: row.created_at,
      fee_amount: feeCents / 100,
      fee_state: feeTransferId ? "taken" : "attempting",
      fee_transfer_id: feeTransferId,
      error_message: why.slice(0, 300),
    }, stripeAccount);
  } catch (err) {
    const msg = caughtMessage(err);
    console.error(`[bank-transfer] fee return failed for ${row.id}: ${msg}`);
    await postSlackOpsAlert({
      seed: deps.seed,
      kind: "money_at_risk",
      severity: "critical",
      title: "Bank transfer fee taken but the transfer failed",
      message: "The $2.25 fee was taken, the payout to the bank failed, and the automatic return failed too. The hourly payout run tries again; reverse the fee transfer by hand if it stays owed.",
      fields: { "Row": row.id, "Helper ID": helperId, "Fee (cents)": String(feeCents), "Payout error": why.slice(0, 200), "Return error": msg.slice(0, 200) },
    });
    return "pending";
  }
}

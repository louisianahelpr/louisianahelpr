// Q1222: a tip paid while its Helpr is on a payout hold.
//
// A tip is a DESTINATION charge, so Stripe moves it to the Helpr the moment
// the poster pays; create-payment checks the hold only when it opens the
// Checkout. Tips are final (Q781): the poster is never refunded. Instead:
//
//   holdBackPaidTip   (stripe-webhook, checkout.session.completed) records a
//                     public.tip_hold_redrives claim row ('owed') and reverses
//                     the tip's transfer back to the platform ('reversed').
//   redriveHeldTips   (process-scheduled-payouts, every run) re-pays each
//                     reversed tip once its Helpr's hold is released:
//                     compare-and-set 'reversed' -> 'repaying' (the claim),
//                     adopt a transfer Stripe already holds for it (its own
//                     tip_<id> transfer group) or create one under a fixed
//                     key, then 'repaid'.
//
// Stripe, not the row, decides whether money moved: before an 'owed' row is
// marked 'kept' or reversed again, the transfer's own reversals are listed
// and OUR reversal (metadata.tip_id) is adopted when it exists (review of
// Q1222: a reversal whose row update failed must not be stranded, and a
// re-reversal after Stripe's ~24h key window is refused). The re-pay lives
// in tip_<id>, never job_<id>: the original tip has no transfer group, so a
// job_<id> transfer would be read by payoutClaim's unrecorded-transfer check
// (refusing the Helpr's job payout) and by the chargeback clawback as job money.
//
// Every Stripe call carries a fixed idempotency key, and every state change is
// a compare-and-set on the row's status (and, for a stale claim, on the
// updated_at it was read at), so a second run, a redelivery or a concurrent
// copy moves nothing twice.
//
// Q2459: the same ledger holds a Declutter DELIVERY tip (public.helpr_task_tips,
// tip_source 'delivery', 20261102052443), also a destination charge. The
// difference is only where the tip row lives: a delivery tip has no job (its
// Stripe mode is the Helpr's own, stripeForJob(null, ...)), and its Helpr was
// already told about the tip when it was paid (helpr_task_tip_paid), so the
// kept/re-paid notice is a job tip's only.

import type Stripe from "https://esm.sh/stripe@18.5.0";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { checkIdentityHold, checkPayoutHold, loadPayoutHolds } from "../_shared/payoutHold.ts";
import { insertNotifications } from "../_shared/insertNotifications.ts";
import { memberDisplayNameOf } from "../_shared/memberDisplayName.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { holdUnlessPayable } from "../_shared/livePayoutHold.ts";
import { modeFromLivemode, storedStripeMode, type StripeMode } from "../_shared/stripeMode.ts";
import { keptTipNotice } from "./heldTipNotice.ts";
import { tipLeftToSend } from "./tipLeftToSend.ts";
// seed-policy: the only jobs read here (JOB-399) names the job in the Helpr's tip notice; every alert in this file is a
// Stripe transfer vs tip_hold_redrives mismatch that needs the same hand fix for a test tip as for a real one.

type Db = {
  from: (t: string) => any;
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

/** A stale claim: older than this, the run that took it is gone. */
const STALE_MS = 10 * 60 * 1000;
/** A held tip still owed after this long pages a warning (once a day). */
const HELD_TIP_AGE_ALERT_MS = 14 * 24 * 60 * 60 * 1000;

/** Which table a tip_hold_redrives row's tip_id is in: public.tips ('job') or public.helpr_task_tips ('delivery'). */
export type TipSource = "job" | "delivery";

export type HoldBackResult =
  | { kind: "not_held" }
  | { kind: "held_back"; reversalId: string }
  /** The hold was released before the reversal ran: the Helpr keeps it and has been told. */
  | { kind: "kept" }
  | { kind: "not_reversed"; reason: string };

/**
 * Worth retrying on the same key. NOT StripeIdempotencyError: it means this
 * key was used with different parameters (a changed destination account), a
 * thing that never fixes itself; a person decides (review of Q1222).
 */
function isTransient(err: unknown): boolean {
  const e = err as { type?: string; statusCode?: number } | null;
  const type = String(e?.type ?? "");
  // A concurrent request with the SAME key still in flight: it settles.
  if ((err as { code?: string } | null)?.code === "idempotency_key_in_use") return true;
  return type === "StripeConnectionError" || type === "StripeAPIError" || type === "StripeRateLimitError" ||
    (typeof e?.statusCode === "number" && e.statusCode >= 500);
}

/** The platform balance cannot fund the re-pay right now: wait, never final. */
function isBalanceShort(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "balance_insufficient";
}

function message(err: unknown): string {
  return caughtMessage(err);
}

const nowIso = () => new Date().toISOString();

/** OUR reversal of this tip's transfer, if Stripe holds one. */
async function ourReversal(stripe: Stripe, transferId: string, tipId: string): Promise<Stripe.TransferReversal | null> {
  const list = await stripe.transfers.listReversals(transferId, { limit: 100 });
  return (list?.data ?? []).find((r) => r.metadata?.tip_id === tipId) ?? null;
}

/**
 * Record a reversal Stripe holds on an 'owed' row. Zero rows is checked
 * (second review of Q1222): a row another copy already moved on is fine; any
 * other state means the money came back with no record of it, so it pages.
 */
async function markReversed(supabase: Db, tipId: string, reversalId: string): Promise<void> {
  const { data, error } = await supabase
    .from("tip_hold_redrives")
    .update({ status: "reversed", reversal_id: reversalId, failure_reason: null, updated_at: nowIso() })
    .eq("tip_id", tipId).eq("status", "owed").select("tip_id");
  if (error) throw new Error(`tip ${tipId} reversed (${reversalId}) but its row was not updated: ${error.message}`);
  if (data && data.length > 0) return;
  const { data: cur, error: curErr } = await supabase.from("tip_hold_redrives").select("status").eq("tip_id", tipId).maybeSingle();
  if (!curErr && ["reversed", "repaying", "repaid"].includes(String(cur?.status ?? ""))) return;
  // Q1358: an unreadable row is not a 'missing' one; say which it was.
  const curLabel = curErr ? `unreadable (${curErr.message})` : String(cur?.status ?? "missing");
  await postSlackOpsAlert({
    kind: "money_at_risk",
    severity: "critical",
    title: "Held tip reversed, but its record did not move to 'reversed'",
    message: `Tip ${tipId}'s transfer was reversed back to the platform (${reversalId}), but its tip_hold_redrives row is '${curLabel}', so the re-drive will not re-pay it. Set the row to 'reversed' with reversal_id ${reversalId} by hand; do NOT pay the Helpr by hand.`,
    fields: { tip_id: tipId, reversal_id: reversalId },
  });
}

async function notifyKept(supabase: Db, helperId: string, jobId: string | null, tipperId: string | null, tipId: string, wasWaitingForBank = false, sentCents?: number): Promise<void> {
  const tipperName = await memberDisplayNameOf(supabase, tipperId, helperId, "Someone");
  const { data: tip } = await supabase.from("tips").select("amount").eq("id", tipId).maybeSingle();
  const { data: job } = jobId ? await supabase.from("jobs").select("title").eq("id", jobId).maybeSingle() : { data: null };
  // Refunds or an earlier part re-pay can leave less than the tip: the Helpr is told what they get.
  const amount = tip?.amount == null ? null : Math.min(Number(tip.amount), (sentCents ?? Infinity) / 100);
  const notice = keptTipNotice(tipperName, tipId, amount, (job?.title as string | undefined) ?? null, wasWaitingForBank);
  await insertNotifications(supabase, {
    user_id: helperId,
    ...(jobId ? { job_id: jobId } : {}),
    title: notice.title,
    message: notice.message,
    // NOID-15: same row as the paid-tip notice (checkoutSessionCompleted).
    type: "financial_alerts",
    link: notice.link,
  });
}

/**
 * Called for a PAID tip session. When the Helpr is on a payout hold the tip's
 * transfer is reversed back to the platform and a claim row records the debt.
 * Throws on anything Stripe should redeliver (an unreadable hold, a transient
 * Stripe or DB fault). Idempotent across redeliveries.
 */
export async function holdBackPaidTip(
  stripe: Stripe,
  supabase: Db,
  args: {
    tipId: string; helperId: string; paymentIntentId: string; jobId: string | null; tipperId?: string | null;
    /** Q2459: 'delivery' for a helpr_task_tips row (default 'job'). */
    source?: TipSource;
  },
): Promise<HoldBackResult> {
  const source: TipSource = args.source ?? "job";
  const hold = await checkPayoutHold(supabase, args.helperId);
  if (hold.kind === "error") throw new Error(`payout hold read failed for a paid tip ${args.tipId}: ${hold.message}`);

  // An existing row is the state a previous delivery left.
  const { data: existing, error: readErr } = await supabase
    .from("tip_hold_redrives")
    .select("tip_id, status, transfer_id, reversal_id")
    .eq("tip_id", args.tipId)
    .maybeSingle();
  if (readErr) throw new Error(`tip_hold_redrives read failed for tip ${args.tipId}: ${readErr.message}`);
  if (existing && existing.status !== "owed") {
    if (existing.status === "kept") return { kind: "kept" };
    return existing.status === "not_reversed"
      ? { kind: "not_reversed", reason: "recorded earlier" }
      : { kind: "held_back", reversalId: String(existing.reversal_id ?? "") };
  }
  if (hold.kind === "clear") {
    if (!existing) return { kind: "not_held" };
    // Released between deliveries: ask Stripe whether our reversal went out.
    const found = await ourReversal(stripe, String(existing.transfer_id), args.tipId);
    if (found) {
      await markReversed(supabase, args.tipId, found.id);
      return { kind: "held_back", reversalId: found.id };
    }
    const { data: k } = await supabase.from("tip_hold_redrives").update({ status: "kept", updated_at: nowIso() })
      .eq("tip_id", args.tipId).eq("status", "owed").select("tip_id");
    // Second review of Q1222: the delivery that wrote 'owed' told nobody, so
    // the Helpr is told here, once (the row moves to 'kept' once).
    // A delivery tip's Helpr was told when it was paid (helpr_task_tip_paid).
    if (k && k.length > 0 && source === "job") await notifyKept(supabase, args.helperId, args.jobId, args.tipperId ?? null, args.tipId);
    return { kind: "kept" };
  }

  let transferId = existing?.transfer_id as string | undefined;
  if (!transferId) {
    const pi = await stripe.paymentIntents.retrieve(args.paymentIntentId, { expand: ["latest_charge"] });
    const charge = (pi.latest_charge && typeof pi.latest_charge === "object") ? pi.latest_charge as Stripe.Charge : null;
    const transfer = charge?.transfer;
    transferId = typeof transfer === "string" ? transfer : transfer?.id;
    if (!transferId) throw new Error(`paid tip ${args.tipId} for a held Helpr has no transfer on its charge yet`);
    const t = await stripe.transfers.retrieve(transferId);
    const amountCents = Number(t.amount ?? 0);
    const { error: insErr } = await supabase
      .from("tip_hold_redrives")
      .insert({
        tip_id: args.tipId, helper_id: args.helperId, transfer_id: transferId, amount_cents: amountCents, status: "owed",
        tip_source: source,
        // Q1908: where the tip's money sits (the PaymentIntent's livemode); the re-pay runs on it.
        stripe_mode: modeFromLivemode(pi.livemode),
      });
    if (insErr && (insErr as { code?: string }).code !== "23505") {
      throw new Error(`tip_hold_redrives insert failed for tip ${args.tipId}: ${insErr.message}`);
    }
  }
  return reverseOwed(stripe, supabase, { tipId: args.tipId, transferId: transferId!, jobId: args.jobId ?? undefined });
}

/**
 * Reverse an 'owed' tip's transfer and move the row on. Stripe is asked first:
 * a reversal of ours that already exists is adopted, never repeated.
 */
async function reverseOwed(
  stripe: Stripe,
  supabase: Db,
  a: { tipId: string; transferId: string; jobId?: string },
): Promise<HoldBackResult> {
  const found = await ourReversal(stripe, a.transferId, a.tipId);
  if (found) {
    await markReversed(supabase, a.tipId, found.id);
    return { kind: "held_back", reversalId: found.id };
  }
  let reversal: Stripe.TransferReversal;
  try {
    reversal = await stripe.transfers.createReversal(
      a.transferId,
      { metadata: { reason: "payout_hold", tip_id: a.tipId } },
      { idempotencyKey: `tip-hold-reverse-${a.tipId}` },
    );
  } catch (err) {
    if (isTransient(err)) throw err;
    const why = message(err);
    await supabase.from("tip_hold_redrives")
      .update({ status: "not_reversed", failure_reason: why.slice(0, 500), updated_at: nowIso() })
      .eq("tip_id", a.tipId).eq("status", "owed").select("tip_id");
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "critical",
      title: "Tip reached a Helpr on a payout hold and could not be pulled back",
      message: `A tip${a.jobId ? ` on job ${a.jobId}` : ""} (tip ${a.tipId}) was paid while its Helpr's payouts were on hold. Stripe shows no reversal of its transfer ${a.transferId} and refused one: ${why.slice(0, 300)}. The Helpr has the money; decide by hand.`,
      fields: { tip_id: a.tipId, ...(a.jobId ? { job_id: a.jobId } : {}), transfer_id: a.transferId },
    });
    return { kind: "not_reversed", reason: why };
  }
  await markReversed(supabase, a.tipId, reversal.id);
  return { kind: "held_back", reversalId: reversal.id };
}

/** JOB-389: the reason on a tip still waiting for the Helpr's bank (money-reconciliation skips it). */
const NO_BANK_REASON = "no_payout_account";

/**
 * JOB-389 (owner 2026-12-22): a tip paid while the Helpr had no working bank. It was charged to the platform
 * (no transfer), so the row starts at 'reversed': we hold it, and redriveHeldTips sends it once they add a bank.
 * Safe on every redelivery: tip_id is the primary key, and a row already there is left as it is.
 */
export async function recordTipForNoBank(
  supabase: Db,
  a: { tipId: string; helperId: string; amountCents: number; mode: StripeMode | null },
): Promise<void> {
  if (!Number.isInteger(a.amountCents) || a.amountCents <= 0) throw new Error(`waiting tip ${a.tipId} has no amount`);
  const { error } = await supabase.from("tip_hold_redrives").insert({
    tip_id: a.tipId, helper_id: a.helperId, transfer_id: null, amount_cents: a.amountCents,
    status: "reversed", held_for: "no_bank", tip_source: "job", stripe_mode: a.mode,
  });
  if (error && (error as { code?: string }).code !== "23505") {
    throw new Error(`waiting tip ${a.tipId} was not recorded: ${error.message}`);
  }
}

export type RedriveResult = { repaid: number; kept: number; waiting: number; defects: string[] };

type RedriveRow = {
  tip_id: string; helper_id: string; amount_cents: number; status: string;
  /** Empty only on a held_for 'no_bank' row, which never starts 'owed' (a CHECK in 20261222200101). */
  transfer_id: string;
  /** JOB-389: 'no_bank' = never sent, the Helpr had no working bank. Absent or 'payout_hold' = sent and pulled back. */
  held_for?: string | null;
  updated_at: string | null; created_at: string | null;
  first_repay_attempt_at?: string | null;
  /** Q2459: absent on a row read before 20261102052443 means 'job'. */
  tip_source?: string | null;
  /** Q1908: the mode the tip was charged in (NULL on a row written before 20261103112413). */
  stripe_mode?: string | null;
};

/** The tip's job, which decides its Stripe mode. A delivery tip (helpr_task_tips) has none. */
async function tipJobId(supabase: Db, r: RedriveRow): Promise<string | null> {
  if (r.tip_source === "delivery") return null;
  const { data, error } = await supabase.from("tips").select("job_id").eq("id", r.tip_id).maybeSingle();
  if (error) throw new Error(`tip job read: ${error.message}`);
  return (data?.job_id as string | undefined) ?? null;
}

/**
 * Re-pay every held-back tip whose Helpr is no longer on hold. Never throws:
 * a fault is a defect the caller counts; the row is left for the next run.
 */
export async function redriveHeldTips(
  liveStripe: Stripe,
  supabase: Db,
  /**
   * Q1753: the client for this job's money (its own Stripe mode); throws StripeModeRefused on a mix.
   * Q1908: given the row's stored mode, the caller uses it (payees still checked) and reads no job.
   */
  stripeForJob?: (jobId: string | null, payees: string[], storedMode?: StripeMode | null) => Promise<Stripe>,
): Promise<RedriveResult> {
  const out: RedriveResult = { repaid: 0, kept: 0, waiting: 0, defects: [] };
  const { data, error } = await supabase
    .from("tip_hold_redrives")
    .select("tip_id, helper_id, transfer_id, amount_cents, status, updated_at, created_at, first_repay_attempt_at, tip_source, stripe_mode, held_for")
    .in("status", ["owed", "reversed", "repaying"])
    .limit(200);
  if (error) {
    out.defects.push(`tip_hold_redrives read: ${error.message}`);
    return out;
  }
  const rows = (data ?? []) as RedriveRow[];
  if (rows.length === 0) return out;
  const holds = await loadPayoutHolds(supabase, rows.map((r) => r.helper_id));
  if (!holds.ok) {
    out.defects.push(`payout hold read for held tips: ${holds.message}`);
    return out;
  }
  const now = Date.now();
  for (const r of rows) {
    const stale = !r.updated_at || now - Date.parse(r.updated_at) > STALE_MS;
    const held = holds.holds.has(r.helper_id);
    // Q1753: each row's tip job decides its Stripe mode, resolved only when a
    // Stripe call is about to run (a waiting row reads nothing more).
    let rowStripe: Stripe | null = stripeForJob ? null : liveStripe;
    const stripeForRow = async (): Promise<Stripe> => {
      if (rowStripe) return rowStripe;
      // Q1908: the mode the tip was charged in, when the row recorded it; else
      // the job decides (a delivery tip has no job: the Helpr's own mode).
      const stored = storedStripeMode(r.stripe_mode);
      rowStripe = stored
        ? await stripeForJob!(null, [r.helper_id], stored)
        : await stripeForJob!(await tipJobId(supabase, r), [r.helper_id]);
      return rowStripe;
    };
    try {
      if (r.status === "owed") {
        if (!stale) continue; // the webhook is mid-way
        if (!held) {
          // Released before the row moved on: Stripe says whether it did.
          const found = await ourReversal(await stripeForRow(), r.transfer_id, r.tip_id);
          if (found) {
            await markReversed(supabase, r.tip_id, found.id);
            out.waiting++;
            continue;
          }
          const { data: k } = await supabase.from("tip_hold_redrives")
            .update({ status: "kept", updated_at: nowIso() })
            .eq("tip_id", r.tip_id).eq("status", "owed").select("tip_id");
          if (k && k.length) {
            out.kept++;
            // A delivery tip's Helpr was told when it was paid (helpr_task_tip_paid).
            if (r.tip_source !== "delivery") {
              const { data: tipRow } = await supabase.from("tips").select("job_id, tipper_id").eq("id", r.tip_id).maybeSingle();
              await notifyKept(supabase, r.helper_id, (tipRow?.job_id as string | undefined) ?? null, (tipRow?.tipper_id as string | undefined) ?? null, r.tip_id);
            }
          }
          continue;
        }
        const res = await reverseOwed(await stripeForRow(), supabase, { tipId: r.tip_id, transferId: r.transfer_id });
        if (res.kind === "not_reversed") out.defects.push(`tip ${r.tip_id} reversal refused: ${res.reason}`);
        out.waiting++;
        continue;
      }
      if (held) {
        out.waiting++;
        await ageAlert(r, now, "the Helpr is still on a payout hold");
        continue;
      }
      if (r.status === "repaying" && !stale) continue; // another run holds it
      // The key BEFORE the claim: a refused mode or a failed job read leaves
      // the row as it was (a defect, retried next run), never a stranded claim.
      const repayStripe = await stripeForRow();
      // The claim: 'reversed' -> 'repaying', or re-take a stale 'repaying' row
      // pinned to the updated_at it was read at, so two runs that both read it
      // stale cannot both take it (review of Q1222).
      let claimQ = supabase
        .from("tip_hold_redrives")
        // first_repay_attempt_at: the clock money-reconciliation measures a
        // stuck re-pay from (updated_at moves on every hourly attempt).
        .update({ status: "repaying", updated_at: nowIso(), first_repay_attempt_at: r.first_repay_attempt_at ?? nowIso() })
        .eq("tip_id", r.tip_id).eq("status", r.status)
        // A part refund (stripe-webhook) can have lowered it since we read it: the old amount is never sent.
        .eq("amount_cents", r.amount_cents);
      if (r.status === "repaying") claimQ = claimQ.eq("updated_at", r.updated_at);
      const { data: claimed, error: claimErr } = await claimQ.select("tip_id");
      if (claimErr) { out.defects.push(`tip ${r.tip_id} claim: ${claimErr.message}`); continue; }
      if (!claimed || claimed.length === 0) continue; // another run took it
      if (await repayOne(repayStripe, supabase, r, out, now)) out.repaid++;
    } catch (err) {
      out.defects.push(`tip ${r.tip_id}: ${message(err)}`);
    }
  }
  return out;
}

/** A held tip still owed after HELD_TIP_AGE_ALERT_MS: a warning, once a day. */
async function ageAlert(r: RedriveRow, now: number, why: string): Promise<void> {
  const since = Date.parse(r.created_at ?? "");
  if (!Number.isFinite(since) || now - since < HELD_TIP_AGE_ALERT_MS) return;
  await postSlackOpsAlert({
    kind: "payout_failed",
    severity: "warning",
    title: "A tip held back during a payout hold is still owed",
    message: `Tip ${r.tip_id} (${r.amount_cents}c) has waited ${Math.floor((now - since) / 86_400_000)} days: ${why}. It is re-paid automatically once that clears; do NOT pay it by hand (it would be paid twice).`,
    fields: { tip_id: r.tip_id, helper_id: r.helper_id, amount_cents: r.amount_cents },
    oncePerDayKey: `held-tip-age:${r.tip_id}`,
  });
}

/** Put a claimed row back to 'reversed' (waiting), compare-and-set. */
async function backToWaiting(supabase: Db, tipId: string, reason?: string, clearRepayClock = false): Promise<void> {
  await supabase.from("tip_hold_redrives")
    .update({
      status: "reversed", updated_at: nowIso(),
      ...(reason ? { failure_reason: reason.slice(0, 500) } : {}),
      ...(clearRepayClock ? { first_repay_attempt_at: null } : {}),
    })
    .eq("tip_id", tipId).eq("status", "repaying").select("tip_id");
}

/**
 * A tip can be part refunded after it was sent and before the hold took it back: no refund event comes later to lower its
 * row. So every NEW transfer asks Stripe first, and a lower amount is on the row before any money moves. Returns what is
 * left of the tip itself (for the notice), or null when nothing may be sent now.
 */
async function lowerToWhatIsLeft(
  stripe: Stripe, supabase: Db, r: RedriveRow,
  jobTip: { amount?: unknown; stripe_payment_intent_id?: unknown } | null, repayIds: string[], out: RedriveResult,
): Promise<number | null> {
  let left: { send: number; tipLeft: number };
  try {
    let cents = Math.round(Number(jobTip?.amount) * 100);
    let piId = jobTip?.stripe_payment_intent_id;
    let paidOut: string | null = null;
    if (r.tip_source === "delivery") {
      const { data, error } = await supabase.from("helpr_task_tips").select("tip_cents, stripe_payment_intent_id, payout_transfer_id").eq("id", r.tip_id).maybeSingle();
      if (error) throw new Error(error.message);
      cents = Number(data?.tip_cents);
      piId = data?.stripe_payment_intent_id;
      paidOut = (data?.payout_transfer_id as string | null | undefined) ?? null;
    }
    if (typeof piId !== "string" || !piId || !(cents > 0)) throw new Error("its payment or amount is not on the tip");
    left = await tipLeftToSend(stripe, { id: r.tip_id, cents, stored: r.amount_cents, piId, transferIds: [r.transfer_id, paidOut, ...repayIds] });
  } catch (err) {
    // No money moved and nothing was refused: it waits, and nobody is asked to pay it by hand.
    await backToWaiting(supabase, r.tip_id, `refunds_unread: ${message(err)}`);
    out.defects.push(`tip ${r.tip_id}: what refunds left of it could not be read: ${message(err)}`);
    return null;
  }
  if (left.send >= r.amount_cents) return left.tipLeft;
  const none = left.send <= 0;
  const { data: lowered, error: lowerErr } = await supabase.from("tip_hold_redrives")
    .update({ ...(none ? { status: "cancelled", failure_reason: "refunded" } : { amount_cents: left.send }), updated_at: nowIso() })
    .eq("tip_id", r.tip_id).eq("status", "repaying").eq("amount_cents", r.amount_cents).select("tip_id");
  if (lowerErr || !lowered?.length) {
    // Left 'repaying': the next run takes it over and works it out again.
    out.defects.push(`tip ${r.tip_id}: refunds leave ${left.send}c of its ${r.amount_cents}c, not recorded: ${lowerErr?.message ?? "matched 0 rows"}`);
    return null;
  }
  if (none) return null;
  r.amount_cents = left.send;
  return left.tipLeft;
}

async function repayOne(stripe: Stripe, supabase: Db, r: RedriveRow, out: RedriveResult, now: number): Promise<boolean> {
  // Re-checked under the claim: a hold placed since the read stops it.
  const hold = await checkPayoutHold(supabase, r.helper_id);
  if (hold.kind !== "clear") {
    await backToWaiting(supabase, r.tip_id);
    if (hold.kind === "error") out.defects.push(`tip ${r.tip_id} hold re-check: ${hold.message}`);
    return false;
  }
  const { data: prof, error: profErr } = await supabase
    .from("profiles").select("stripe_account_id").eq("user_id", r.helper_id).maybeSingle();
  if (profErr || !prof?.stripe_account_id) {
    // JOB-389: a Helpr with no bank yet is the plain wait this row is for: no failed attempt, no alert.
    if (!profErr && r.held_for === "no_bank") {
      await backToWaiting(supabase, r.tip_id, NO_BANK_REASON, true);
      out.waiting++;
      return false;
    }
    await backToWaiting(supabase, r.tip_id);
    if (profErr) out.defects.push(`tip ${r.tip_id} profile read: ${profErr.message}`);
    else await ageAlert(r, now, "the Helpr has no payout account to send it to");
    return false; // waits; retried next run
  }
  const isDelivery = r.tip_source === "delivery";
  const { data: tipRow } = isDelivery
    ? { data: null }
    : await supabase.from("tips").select("job_id, tipper_id, amount, stripe_payment_intent_id").eq("id", r.tip_id).maybeSingle();
  const group = `tip_${r.tip_id}`;
  let transfer: Stripe.Transfer | undefined;
  let tipLeft = Infinity;
  try {
    const prior = await stripe.transfers.list({ transfer_group: group, limit: 10 });
    const repays = (prior?.data ?? []).filter((t) => t.metadata?.type === "tip_hold_repay" && t.metadata?.tip_id === r.tip_id);
    // Only the newest (Stripe lists newest first) can be this claim's own unrecorded one. The one the row names is the
    // transfer the money came back FROM: a part dispute leaves it "not reversed", and it is not a new payment.
    transfer = repays.slice(0, 1).find((t) => !t.reversed && t.id !== r.transfer_id);
    // JOB-379: a re-payment a chargeback took back, then won, is sent again on a NEW key (the old one would replay it).
    const takenBack = repays.length;
    if (!transfer) {
      // Owner 2026-10-30: no money reaches a Helpr who has not verified their ID, and that includes a tip
      // held back before the switch went on. A NEW transfer only: one Stripe already holds moves no money.
      const idHold = await checkIdentityHold(supabase, r.helper_id);
      if (idHold.kind !== "clear") {
        // Waiting on the Helpr is no failed attempt: money-reconciliation's stuck clock starts again once they verify.
        if (idHold.kind === "waits") await backToWaiting(supabase, r.tip_id, "identity_not_verified", true);
        else await backToWaiting(supabase, r.tip_id);
        if (idHold.kind === "error") out.defects.push(`tip ${r.tip_id} ID check: ${idHold.message}`);
        else {
          out.waiting++;
          await ageAlert(r, now, "the Helpr has not verified their ID");
        }
        return false;
      }
      // Lead 2026-10-23 (Stripe rejected the platform and its connected accounts): a NEW
      // transfer only when Stripe says the account is payable (an existing one
      // above is adopted whatever the account reads: no money moves).
      const live = await holdUnlessPayable({
        stripe,
        supabaseAdmin: supabase,
        helperId: r.helper_id,
        accountId: prof.stripe_account_id,
        fn: "held-tip-repay",
        what: "a held tip's re-payment",
        then: "It waits and is retried on the next run.",
        fields: { tip_id: r.tip_id, amount_cents: r.amount_cents },
      });
      if (live.held) {
        // JOB-389: half-finished bank details are the same wait as none (a failed read stays a defect).
        if (r.held_for === "no_bank" && !live.defect) await backToWaiting(supabase, r.tip_id, NO_BANK_REASON, true);
        else await backToWaiting(supabase, r.tip_id, `payee_not_payable: ${live.kind}`);
        // Counted (lh-silent-failure review of the live gate, LOW): a held
        // re-payment is waiting, or a defect when the read itself failed.
        if (live.defect) out.defects.push(`tip ${r.tip_id}: ${live.defect}`);
        else out.waiting++;
        return false;
      }
      const left = await lowerToWhatIsLeft(stripe, supabase, r, tipRow, repays.map((t) => t.id), out);
      if (left === null) return false;
      tipLeft = left;
    }
    // The amount is in the key: a try Stripe refused (no balance) is followed by a smaller one after a part refund, and
    // Stripe refuses one key with two amounts. While the row is 'repaying' only lowerToWhatIsLeft changes it, just above.
    transfer ??= await stripe.transfers.create(
      {
        amount: r.amount_cents,
        currency: "usd",
        destination: prof.stripe_account_id,
        transfer_group: group,
        metadata: { type: "tip_hold_repay", tip_id: r.tip_id },
      },
      { idempotencyKey: `tip-hold-repay-${r.tip_id}${takenBack ? `-${takenBack}` : ""}-${r.amount_cents}c` },
    );
  } catch (err) {
    if (isTransient(err)) {
      // Left 'repaying': the next run resumes it with the SAME key.
      out.defects.push(`tip ${r.tip_id} re-pay (transient): ${message(err)}`);
      return false;
    }
    if (isBalanceShort(err)) {
      // No source charge to draw on (the tip's own was reversed): the platform
      // balance is short right now. Waits; never a final failure.
      await backToWaiting(supabase, r.tip_id, `balance_insufficient: ${message(err)}`);
      await ageAlert(r, now, "the platform balance could not fund the re-pay: top up the platform balance");
      return false;
    }
    const why = message(err);
    // Q1293: the 'failed' write is what stops a later run re-taking this row.
    // Unchecked, a failed write left it 'repaying'; once stale a later run
    // re-took it and, past Stripe's ~24h key window, could pay alongside the
    // manual payment the page below asks for. So its result is read, and a
    // row that is still 'repaying' says so in the page (mark it first).
    const { data: failedRows, error: failErr } = await supabase.from("tip_hold_redrives")
      .update({ status: "failed", failure_reason: why.slice(0, 500), updated_at: nowIso() })
      .eq("tip_id", r.tip_id).eq("status", "repaying").select("tip_id");
    const unmarked = !!failErr || !failedRows || failedRows.length === 0;
    if (unmarked) out.defects.push(`tip ${r.tip_id} refused re-pay not marked 'failed': ${failErr?.message ?? "matched 0 rows"}`);
    await postSlackOpsAlert({
      kind: "payout_failed",
      severity: "critical",
      title: unmarked
        ? "Held tip could not be re-paid, and its row was NOT marked failed"
        : "Held tip could not be re-paid after the hold was released",
      message: unmarked
        ? `Tip ${r.tip_id} was held back during a payout hold; Stripe refused re-paying it to the Helpr: ${why.slice(0, 300)}. Its tip_hold_redrives row could not be marked 'failed' (${(failErr?.message ?? "matched 0 rows").slice(0, 200)}), so process-scheduled-payouts may re-try it. FIRST set that row's status to 'failed', THEN pay it by hand and mark it repaid with that transfer id.`
        : `Tip ${r.tip_id} was held back during a payout hold; Stripe refused re-paying it to the Helpr: ${why.slice(0, 300)}. Pay it by hand and mark the tip_hold_redrives row repaid with that transfer id.`,
      fields: { tip_id: r.tip_id, helper_id: r.helper_id, amount_cents: r.amount_cents },
    });
    return false;
  }
  const { data: done, error: doneErr } = await supabase
    .from("tip_hold_redrives")
    .update({ status: "repaid", repay_transfer_id: transfer.id, failure_reason: null, updated_at: nowIso() })
    .eq("tip_id", r.tip_id).eq("status", "repaying").select("tip_id");
  if (doneErr || !done || done.length === 0) {
    // The transfer exists; the next run adopts it from its transfer group.
    out.defects.push(`tip ${r.tip_id} re-paid (${transfer.id}) but the row was not marked: ${doneErr?.message ?? "matched 0 rows"}`);
    return false;
  }
  // The same notice as a kept tip (it was insertNotifications with the same row, inline). A delivery tip's
  // Helpr was told when it was paid (helpr_task_tip_paid).
  if (!isDelivery) await notifyKept(supabase, r.helper_id, (tipRow?.job_id as string | undefined) ?? null, (tipRow?.tipper_id as string | undefined) ?? null, r.tip_id, r.held_for === "no_bank", Math.min(tipLeft, transfer.amount ?? Infinity));
  return true;
}

/**
 * Is this transfer reversal one of OUR held-tip reversals? transferReversed
 * (the webhook) then logs it instead of raising its generic "investigate"
 * warning. A read failure answers false (the warning fires: never quieter
 * than before).
 */
export async function isHeldTipReversal(supabase: Db, transferId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("tip_hold_redrives")
    .select("tip_id, transfer_id")
    .eq("transfer_id", transferId)
    .limit(1);
  if (error) return false;
  return ((data ?? []) as Array<{ transfer_id?: string }>).some((r) => r.transfer_id === transferId);
}

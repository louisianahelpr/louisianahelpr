// OWN-8 (owner 2026-12-11): the hourly side of "free at $100 or more".
//
// Run by process-scheduled-payouts every hour. While the `bank_transfer_fee`
// switch is on for a member:
//   1. their Stripe account's automatic daily payouts are turned off (schedule
//      "manual"), because Stripe would otherwise send every balance the next day,
//      free, whatever its size (stripe-connect created every account on "daily");
//   2. a balance of $100 or more goes to their bank, free, through the same path a
//      member's own send takes (bankTransferSend.ts). Under $100 it waits, unless
//      the member pays $2.25 to send it now.
// When the switch goes off for a member again, their account is put back on daily
// automatic payouts, so turning the switch off restores today's behaviour.
//
// What is changed at Stripe is recorded in public.bank_transfer_schedules, so only
// accounts this module set to manual are ever set back. An account frozen by a
// payout hold (public.payout_schedule_freezes, _shared/payoutFreeze.ts) is left to
// that module: it owns the schedule while the hold lasts. A held member is sent
// nothing.
//
// While the switch is OFF for everyone and nothing was ever changed (today), this
// reads two tables and returns: no Stripe call at all.
//
// US rule that bounds waiting: Stripe holds a manual-payout balance for up to 2
// years in the US (docs.stripe.com/connect/manual-payouts, read 2026-12-11).
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { featureEnabledForUser, type FeatureSwitchClient } from "../_shared/featureSwitch.ts";
import { BANK_TRANSFER_FEE_SWITCH } from "../_shared/bankTransferFee.ts";
import { sendToBank, type SendDeps } from "../_shared/bankTransferSend.ts";

// deno-lint-ignore no-explicit-any
type Db = { from: (t: string) => any } & FeatureSwitchClient;

export interface BankSweepResult {
  sent: number;
  setManual: number;
  setDaily: number;
  defects: string[];
  seedDefects: string[];
}

export async function sweepBankTransfers(
  db: Db,
  clientFor: (helperId: string) => Promise<{ stripe: Stripe; seed: boolean }>,
): Promise<BankSweepResult> {
  const out: BankSweepResult = { sent: 0, setManual: 0, setDaily: 0, defects: [], seedDefects: [] };

  const { data: sw, error: swErr } = await db.from("feature_switches").select("audience").eq("key", BANK_TRANSFER_FEE_SWITCH).maybeSingle();
  if (swErr) {
    out.defects.push(`bank transfers: switch read failed: ${swErr.message}`);
    return out;
  }
  const { data: changed, error: chErr } = await db.from("bank_transfer_schedules").select("user_id, stripe_account_id");
  if (chErr) {
    out.defects.push(`bank transfers: schedule rows read failed: ${chErr.message}`);
    return out;
  }
  const changedBy = new Map<string, string>(((changed ?? []) as Array<{ user_id: string; stripe_account_id: string }>).map((r) => [r.user_id, r.stripe_account_id]));
  const audience = (sw as { audience?: string } | null)?.audience ?? "off";
  if (audience === "off" && changedBy.size === 0) return out;

  const { data: profiles, error: pErr } = await db
    .from("profiles")
    .select("user_id, stripe_account_id")
    .not("stripe_account_id", "is", null);
  if (pErr) {
    out.defects.push(`bank transfers: payout accounts read failed: ${pErr.message}`);
    return out;
  }
  const { data: frozen, error: fErr } = await db.from("payout_schedule_freezes").select("helper_id");
  if (fErr) {
    out.defects.push(`bank transfers: freezes read failed: ${fErr.message}`);
    return out;
  }
  const frozenIds = new Set(((frozen ?? []) as Array<{ helper_id: string }>).map((r) => r.helper_id));
  const hour = new Date().toISOString().slice(0, 13);

  for (const p of (profiles ?? []) as Array<{ user_id: string; stripe_account_id: string }>) {
    let seed = false;
    try {
      const on = await featureEnabledForUser(db, BANK_TRANSFER_FEE_SWITCH, { id: p.user_id });
      const wasChanged = changedBy.has(p.user_id);
      if (!on && !wasChanged) continue;
      const c = await clientFor(p.user_id);
      seed = c.seed;
      const frozenNow = frozenIds.has(p.user_id);

      if (!on) {
        // Switch off again: back to Stripe's daily automatic payouts.
        if (frozenNow) continue;
        await c.stripe.accounts.update(
          changedBy.get(p.user_id)!,
          { settings: { payouts: { schedule: { interval: "daily" } } } },
          { idempotencyKey: `bank-transfer-daily-${p.user_id}-${hour}` },
        );
        const { error } = await db.from("bank_transfer_schedules").delete().eq("user_id", p.user_id).select("user_id");
        if (error) throw new Error(`could not clear the schedule row: ${error.message}`);
        out.setDaily++;
        continue;
      }

      if (!wasChanged && !frozenNow) {
        // Record first, then tell Stripe: a row with no Stripe change is set back
        // harmlessly; a Stripe change with no row could never be undone.
        const { error } = await db.from("bank_transfer_schedules")
          .upsert({ user_id: p.user_id, stripe_account_id: p.stripe_account_id }, { onConflict: "user_id" })
          .select("user_id");
        if (error) throw new Error(`could not record the schedule change: ${error.message}`);
        await c.stripe.accounts.update(
          p.stripe_account_id,
          { settings: { payouts: { schedule: { interval: "manual" } } } },
          { idempotencyKey: `bank-transfer-manual-${p.user_id}-${hour}` },
        );
        out.setManual++;
      }

      // sendToBank checks the payout and ID holds itself (a held member is sent nothing).
      const sent = await sendToBank({ stripe: c.stripe, db: db as unknown as SendDeps["db"], seed: c.seed }, {
        helperId: p.user_id,
        stripeAccount: p.stripe_account_id,
        confirmedGrossCents: null,
        onlyIfFree: true,
      });
      if (sent.ok) out.sent++;
      else if (!["not_free", "nothing_to_send", "too_small", "payouts_not_enabled", "already_sending", "held"].includes(sent.code)) {
        (seed ? out.seedDefects : out.defects).push(`bank transfers: ${p.user_id}: ${sent.code}`);
      }
    } catch (err) {
      // Not swallowed: one member's failure is a defect the payout cron alerts on; the next member still runs.
      (seed ? out.seedDefects : out.defects).push(`bank transfers: ${p.user_id}: ${caughtMessage(err).slice(0, 200)}`);
    }
  }
  return out;
}

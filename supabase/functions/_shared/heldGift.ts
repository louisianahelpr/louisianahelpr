// JOB-099 (owner 2026-12-22): a gift card that covers PART of a job. The rest is HELD on the poster's card, as any
// other card job is, and the gift stays 'reserved' for the job. Hired: the card is captured and the gift is spent
// in the same step (cardHold.ts captureCardHold). Nobody hired: the hold is let go and void-cancelled-payments
// (Part C) gives the gift back. The gift's id travels on the hold row's intent_metadata (gift_card_id).
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
type GiftRow = { status?: string | null; job_id?: string | null; payment_status?: string | null };

export function heldGiftId(hold: { intent_metadata?: Record<string, unknown> | null } | null | undefined): string | null {
  const id = hold?.intent_metadata?.gift_card_id;
  return typeof id === "string" && id !== "" ? id : null;
}

async function readGift(db: Db, giftId: string): Promise<GiftRow | null> {
  const { data, error } = await db.from("gift_cards").select("id, status, job_id, payment_status").eq("id", giftId).maybeSingle();
  if (error) throw new Error(`gift_cards read failed for held gift ${giftId}: ${error.message}`);
  return data as GiftRow | null;
}

/** Paid for, not spent, and not set aside for another job. */
function free(g: GiftRow | null, jobId: string): boolean {
  return !!g && (g.status === "sent" || g.status === "available") && g.payment_status === "paid" && (g.job_id == null || g.job_id === jobId);
}

/** Can this job still count on its gift? Read BEFORE the card is charged. Throws when it cannot be read. */
export async function heldGiftReady(db: Db, jobId: string, giftId: string): Promise<boolean> {
  const g = await readGift(db, giftId);
  if (g?.status === "redeemed" && g.job_id === jobId) return true;
  if (g?.status === "reserved" && g.job_id === jobId && g.payment_status === "paid") return true;
  return free(g, jobId);
}

/**
 * The card is now on hold: the gift must be set aside for this job. An earlier checkout's expiry can have freed it in
 * between (Q1417), so a free one is set aside again. Zero rows on a gift that is neither is not fixed here: the capture
 * checks again before it charges anything.
 */
export async function keepGiftForHold(db: Db, jobId: string, giftId: string): Promise<boolean> {
  const g = await readGift(db, giftId);
  if (!free(g, jobId)) return heldGiftReady(db, jobId, giftId);
  const { data, error } = await db.from("gift_cards").update({ status: "reserved", job_id: jobId })
    .eq("id", giftId).eq("status", g?.status).eq("payment_status", "paid").select("id");
  if (error) throw new Error(`gift ${giftId} not set aside again for held job ${jobId}: ${error.message}`);
  return (data ?? []).length > 0 || heldGiftReady(db, jobId, giftId);
}

/**
 * The card hold failed, so this job no longer uses its gift: the poster gets it back to use again. Nothing else would
 * free it (void-cancelled-payments does so only for a cancelled job). Zero rows is fine: it was never set aside for this
 * job, or is already back. Throws when the write fails.
 */
export async function giveBackHeldGift(db: Db, jobId: string, giftId: string): Promise<void> {
  const { error } = await db.from("gift_cards").update({ status: "sent", job_id: null })
    .eq("id", giftId).eq("status", "reserved").eq("job_id", jobId).eq("payment_status", "paid");
  if (error) throw new Error(`gift ${giftId} not given back after the card hold on job ${jobId} failed: ${error.message}`);
}

/**
 * Spends the gift once the card is captured. Safe to run again: a gift already spent on this job is done. A gift that
 * is gone leaves the job short, so its payout is held and ops is paged. Throws when a write fails, so the claim stays
 * 'capturing' and card-hold-sweep finishes it.
 */
export async function consumeHeldGift(db: Db, jobId: string, giftId: string, seed: boolean): Promise<void> {
  const spend = async (from: string): Promise<boolean> => {
    let q = db.from("gift_cards").update({ status: "redeemed", redeemed_at: new Date().toISOString(), job_id: jobId })
      .eq("id", giftId).eq("status", from).eq("payment_status", "paid");
    if (from === "reserved") q = q.eq("job_id", jobId);
    const { data, error } = await q.select("id");
    if (error) {
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "critical",
        title: "Card charged at the hire but its gift card was not marked spent",
        message: "A job paid part by gift card was funded, and gift_cards could not be updated. The hold stays claimed and card-hold-sweep tries again.",
        fields: { job_id: jobId, gift_card_id: giftId, db_error: error.message },
        seed,
      });
      throw new Error(`gift ${giftId} not marked spent on job ${jobId}: ${error.message}`);
    }
    return (data ?? []).length > 0;
  };
  if (await spend("reserved")) return;
  const g = await readGift(db, giftId);
  if (g?.status === "redeemed" && g.job_id === jobId) return;
  if (free(g, jobId) && await spend(String(g?.status))) return;
  // No .select(): a hold already placed is fine (ignoreDuplicates), and the error is checked.
  const { error: holdErr } = await db.from("job_payout_holds").upsert(
    { job_id: jobId, reason: `JOB-099: gift ${giftId} was not set aside for this job when its card was charged (${g?.status ?? "missing"})` },
    { onConflict: "job_id", ignoreDuplicates: true },
  );
  await postSlackOpsAlert({
    kind: "money_at_risk",
    severity: "critical",
    title: "Gift card gone when the card was charged: job underfunded",
    message: "A job paid part by gift card was hired and its card charged, but the gift was no longer set aside for it. The job is funded by the card part alone and its payout is on hold (job_payout_holds). Reconcile, then release it with admin_release_job_payout_hold.",
    fields: { job_id: jobId, gift_card_id: giftId, gift_status: g?.status ?? "missing", payout_hold: holdErr ? `NOT PLACED: ${holdErr.message}` : "placed" },
    seed,
  });
  if (holdErr) throw new Error(`job_payout_holds insert failed for job ${jobId}: ${holdErr.message}`);
}

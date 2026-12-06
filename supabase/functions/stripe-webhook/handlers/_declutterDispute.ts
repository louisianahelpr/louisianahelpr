// DEC-282: a card dispute on a Declutter order's charge. The job lookup in chargeDisputeCreated never sees a Declutter
// PaymentIntent, so the seller's and the manager's payouts on that order kept their place in the queue and used up
// their tries. Here every still-unpaid one (pending or failed) is held for review at once with the reason, and ops is
// paged with the order, its transfer group and whether a transfer already went out. One PaymentIntent can pay a whole
// cart (several orders). A failed read THROWS, so Stripe redelivers the event; payout_hold_for_review only moves a
// pending or failed row, so a redelivery changes nothing twice.
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";

type PayoutRow = { id: string; order_id: string; status: string; amount_cents: number; stripe_transfer_id: string | null; attempts: number | null };
type PayoutKind = "declutter" | "declutter_manager";

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * The payout run's "sending" marks for these rows, as "kind:id". A failed read counts every row as marked: the hold
 * then says to search Stripe first, which is the safe wording when we cannot tell.
 */
async function sendMarks(
  supabase: WebhookContext["supabase"],
  kind: PayoutKind,
  ids: string[],
  logStep: WebhookContext["logStep"],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.rpc("payout_send_marks_for", { p_kind: kind, p_ids: ids });
  if (error) {
    logStep("Declutter dispute: send marks unreadable, holding as needs_reconcile", { kind, error: error.message });
    return ids.map((id) => `${kind}:${id}`);
  }
  return ((data ?? []) as Array<string | { payout_send_marks_for?: string }>)
    .map((x) => (typeof x === "string" ? x : x?.payout_send_marks_for ?? ""))
    .filter(Boolean)
    .map((id) => `${kind}:${id}`);
}

export async function declutterDisputeOpened(
  supabase: WebhookContext["supabase"],
  piId: string | null,
  disputeId: string,
  logStep: WebhookContext["logStep"],
): Promise<void> {
  if (!piId) return;
  const { data: orders, error } = await supabase.from("declutter_orders").select("id").eq("stripe_payment_intent_id", piId);
  if (error) throw new Error(`declutter order read for dispute ${disputeId} failed: ${error.message}`);
  const orderIds = ((orders ?? []) as Array<{ id: string }>).map((o) => o.id);
  if (orderIds.length === 0) return;

  const cols = "id, order_id, status, amount_cents, stripe_transfer_id, attempts";
  const [sellers, managers] = await Promise.all([
    supabase.from("declutter_payouts").select(cols).in("order_id", orderIds),
    supabase.from("declutter_manager_payouts").select(cols).in("order_id", orderIds),
  ]);
  if (sellers.error) throw new Error(`declutter payout read for dispute ${disputeId} failed: ${sellers.error.message}`);
  if (managers.error) throw new Error(`declutter manager payout read for dispute ${disputeId} failed: ${managers.error.message}`);

  const reason = `card dispute ${disputeId} open on this order`;
  const rows: Array<PayoutRow & { kind: PayoutKind }> = [
    ...((sellers.data ?? []) as PayoutRow[]).map((r) => ({ ...r, kind: "declutter" as const })),
    ...((managers.data ?? []) as PayoutRow[]).map((r) => ({ ...r, kind: "declutter_manager" as const })),
  ];
  // A row the payout run already tried, or marked as sending, may have a transfer in flight. It is held as
  // needs_reconcile, as the run itself does, so the admin page says to search Stripe for that payout first.
  const unpaid = rows.filter((r) => r.status === "pending" || r.status === "failed");
  const marked = new Set([
    ...(await sendMarks(supabase, "declutter", unpaid.filter((r) => r.kind === "declutter").map((r) => r.id), logStep)),
    ...(await sendMarks(supabase, "declutter_manager", unpaid.filter((r) => r.kind === "declutter_manager").map((r) => r.id), logStep)),
  ]);
  const held: string[] = [];
  const alreadySent: string[] = [];
  for (const r of rows) {
    if (r.status === "pending" || r.status === "failed") {
      const maybeSent = Number(r.attempts ?? 0) > 0 || marked.has(`${r.kind}:${r.id}`);
      const { error: holdErr } = await supabase.rpc("payout_hold_for_review", {
        p_kind: r.kind, p_id: r.id, p_category: maybeSent ? "needs_reconcile" : "data_defect", p_reason: reason,
      });
      if (holdErr) throw new Error(`payout_hold_for_review failed for ${r.kind} ${r.id}: ${holdErr.message}`);
      held.push(`${r.kind} ${r.id} (${dollars(r.amount_cents)})`);
    } else if (r.status === "succeeded" || r.stripe_transfer_id) {
      alreadySent.push(`${r.kind} ${r.id} (${dollars(r.amount_cents)}, ${r.stripe_transfer_id ?? "no transfer id"})`);
    }
  }
  logStep("Declutter payouts held for a card dispute", { dispute: disputeId, held: held.length, already_sent: alreadySent.length });

  await postSlackOpsAlert({
    kind: "custom",
    severity: "critical",
    oncePerDayKey: `declutter-dispute-${disputeId}`,
    title: "Card dispute on a Declutter order",
    message: `Card dispute ${disputeId} on Declutter order ${orderIds.join(", ")}. `
      + (held.length ? `Held for review (not sent): ${held.join("; ")}. ` : "No unpaid payout to hold. ")
      + (alreadySent.length
        ? `A transfer already went out: ${alreadySent.join("; ")}. Decide in Stripe whether to reverse it.`
        : "No transfer has gone out yet.")
      + " Respond to the dispute in Stripe before its evidence due date.",
    fields: { Group: orderIds.map((id) => `declutter_order_${id}`).join(", "), "Payment intent": piId },
  });
}

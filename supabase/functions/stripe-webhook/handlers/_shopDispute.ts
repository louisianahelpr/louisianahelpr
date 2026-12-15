// SHO-293 (Shops deep audit 12-03): a card dispute on a Shops order's charge. The job lookup in the dispute handlers
// never sees a Shops PaymentIntent, and shop_digital_dispute_event answers only for downloads, so an ordinary Shops
// order's payout kept its place in the queue, failed 12 times on the disputed charge and gave up with nobody told why.
// Like Declutter's DEC-282 (_declutterDispute.ts): on a dispute, every still-unpaid shop payout on the order is held
// for review at once with the reason, and ops is paged with the shop, the order and whether a transfer already went
// out. When the dispute closes, ops is paged with the outcome and what to do: a WON dispute's payout is released from
// Admin > Payouts held for review (declutter-money then pays it: a charge whose disputes are all won or
// warning_closed counts as whole again); a LOST one after the shop was paid names the transfer to decide on in Stripe.
// A failed read THROWS, so Stripe redelivers the event; payout_hold_for_review only moves a pending or failed row, so a
// redelivery changes nothing twice. An order may be paid in two charges (deposit + rest): either PaymentIntent finds it.
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";

type ShopOrderRow = { id: string; shop_id: string | null };
type ShopPayoutRow = { id: string; order_id: string; status: string; amount_cents: number; stripe_transfer_id: string | null; attempts: number | null };

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

async function shopOrdersFor(supabase: WebhookContext["supabase"], piId: string, disputeId: string): Promise<ShopOrderRow[]> {
  const cols = "id, shop_id";
  const [first, rest] = await Promise.all([
    supabase.from("shop_orders").select(cols).eq("stripe_payment_intent_id", piId),
    supabase.from("shop_orders").select(cols).eq("balance_payment_intent_id", piId),
  ]);
  if (first.error) throw new Error(`shop order read for dispute ${disputeId} failed: ${first.error.message}`);
  if (rest.error) throw new Error(`shop order read (rest charge) for dispute ${disputeId} failed: ${rest.error.message}`);
  const byId = new Map<string, ShopOrderRow>();
  for (const o of [...((first.data ?? []) as ShopOrderRow[]), ...((rest.data ?? []) as ShopOrderRow[])]) byId.set(o.id, o);
  return [...byId.values()];
}

async function shopPayoutsFor(supabase: WebhookContext["supabase"], orderIds: string[], disputeId: string): Promise<ShopPayoutRow[]> {
  const { data, error } = await supabase.from("shop_payouts")
    .select("id, order_id, status, amount_cents, stripe_transfer_id, attempts").in("order_id", orderIds);
  if (error) throw new Error(`shop payout read for dispute ${disputeId} failed: ${error.message}`);
  return (data ?? []) as ShopPayoutRow[];
}

/** The payout run's "sending" marks for these rows. A failed read counts every row as marked (search Stripe first). */
async function sendMarks(supabase: WebhookContext["supabase"], ids: string[], logStep: WebhookContext["logStep"]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase.rpc("payout_send_marks_for", { p_kind: "shop", p_ids: ids });
  if (error) {
    logStep("Shops dispute: send marks unreadable, holding as needs_reconcile", { error: error.message });
    return new Set(ids);
  }
  return new Set(((data ?? []) as Array<string | { payout_send_marks_for?: string }>)
    .map((x) => (typeof x === "string" ? x : x?.payout_send_marks_for ?? ""))
    .filter(Boolean));
}

const fieldsFor = (orders: ShopOrderRow[], piId: string) => ({
  Shop: [...new Set(orders.map((o) => o.shop_id ?? "unknown"))].join(", "),
  Order: orders.map((o) => o.id).join(", "),
  Group: orders.map((o) => `shop_order_${o.id}`).join(", "),
  "Payment intent": piId,
});

export async function shopDisputeOpened(
  supabase: WebhookContext["supabase"],
  piId: string | null,
  disputeId: string,
  logStep: WebhookContext["logStep"],
): Promise<void> {
  if (!piId) return;
  const orders = await shopOrdersFor(supabase, piId, disputeId);
  if (orders.length === 0) return;
  const rows = await shopPayoutsFor(supabase, orders.map((o) => o.id), disputeId);

  const reason = `card dispute ${disputeId} open on this order`;
  const unpaid = rows.filter((r) => r.status === "pending" || r.status === "failed");
  const marked = await sendMarks(supabase, unpaid.map((r) => r.id), logStep);
  const held: string[] = [];
  const alreadySent: string[] = [];
  for (const r of rows) {
    if (r.status === "pending" || r.status === "failed") {
      // A row the payout run already tried, or marked as sending, may have a transfer in flight: needs_reconcile.
      const maybeSent = Number(r.attempts ?? 0) > 0 || marked.has(r.id);
      const { error: holdErr } = await supabase.rpc("payout_hold_for_review", {
        p_kind: "shop", p_id: r.id, p_category: maybeSent ? "needs_reconcile" : "data_defect", p_reason: reason,
      });
      if (holdErr) throw new Error(`payout_hold_for_review failed for shop ${r.id}: ${holdErr.message}`);
      held.push(`shop payout ${r.id} (${dollars(r.amount_cents)})`);
    } else if (r.status === "succeeded" || r.stripe_transfer_id) {
      alreadySent.push(`shop payout ${r.id} (${dollars(r.amount_cents)}, ${r.stripe_transfer_id ?? "no transfer id"})`);
    }
  }
  logStep("Shop payouts held for a card dispute", { dispute: disputeId, held: held.length, already_sent: alreadySent.length });

  await postSlackOpsAlert({
    kind: "custom",
    severity: "critical",
    oncePerDayKey: `shop-dispute-${disputeId}`,
    title: "Card dispute on a Shops order",
    message: `Card dispute ${disputeId} on Shops order ${orders.map((o) => o.id).join(", ")}. `
      + (held.length ? `Held for review (not sent): ${held.join("; ")}. ` : "No unpaid shop payout to hold (an order not handed over yet is held by the payout run when it comes due). ")
      + (alreadySent.length
        ? `The shop was already paid: ${alreadySent.join("; ")}. Decide in Stripe whether to reverse it.`
        : "No transfer to the shop has gone out yet.")
      + " Respond to the dispute in Stripe before its evidence due date.",
    fields: fieldsFor(orders, piId),
  });
}

export async function shopDisputeClosed(
  supabase: WebhookContext["supabase"],
  piId: string | null,
  disputeId: string,
  outcome: string,
  logStep: WebhookContext["logStep"],
): Promise<void> {
  if (!piId) return;
  const orders = await shopOrdersFor(supabase, piId, disputeId);
  if (orders.length === 0) return;
  const rows = await shopPayoutsFor(supabase, orders.map((o) => o.id), disputeId);
  const held = rows.filter((r) => r.status === "held_for_review").map((r) => `shop payout ${r.id} (${dollars(r.amount_cents)})`);
  const sent = rows.filter((r) => r.status === "succeeded" || !!r.stripe_transfer_id)
    .map((r) => `shop payout ${r.id} (${dollars(r.amount_cents)}, ${r.stripe_transfer_id ?? "no transfer id"})`);
  logStep("Card dispute closed on a Shops order", { dispute: disputeId, outcome, held: held.length, sent: sent.length });

  const won = outcome === "won" || outcome === "warning_closed";
  const what = won
    ? (held.length
      ? `Release ${held.join("; ")} in Admin > Payouts held for review: the shop did the work and is owed it, and the payout run now pays a charge whose disputes are all won.`
      : "Nothing is held for this order.")
    : outcome === "lost"
      ? (sent.length
        ? `The bank took the money back, but the shop was already paid: ${sent.join("; ")}. Decide in Stripe whether to reverse that transfer.`
        : held.length
          ? `Keep ${held.join("; ")} unpaid: settle it by hand in Admin > Payouts held for review (not owed: the bank returned the buyer's money).`
          : "No shop payout went out for this order.")
      : `Outcome '${outcome}': check the order in Stripe.`;
  await postSlackOpsAlert({
    kind: "custom",
    severity: won ? "warning" : "critical",
    oncePerDayKey: `shop-dispute-closed-${disputeId}`,
    title: won ? "Card dispute won on a Shops order" : "Card dispute closed on a Shops order",
    message: `Card dispute ${disputeId} on Shops order ${orders.map((o) => o.id).join(", ")} closed: ${outcome}. ${what}`,
    fields: fieldsFor(orders, piId),
  });
}

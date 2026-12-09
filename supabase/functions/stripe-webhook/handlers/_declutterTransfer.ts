// DEC-283: a Declutter seller payout (metadata.kind "declutter_payout"), a manager's share
// ("declutter_manager_payout"), a shop's payout ("shop_payout", one or two legs) or a delivery Helpr's pay
// ("helpr_task_payout", one transfer per part) that Stripe reverses, fails or cancels. The three transfer
// handlers only knew payout_transfers (job payouts), so the row stayed 'succeeded': the sale card said paid,
// Money > Earned still counted it, the payee heard nothing and ops got a "Helpr payout" page with no order.
//
// Here the row is held for review with the reason and amount. held_notified_at is cleared, so the next
// payout run's payout_held_check tells the payee (bell) and pages ops daily until an admin settles it by
// hand on the admin money page. NOT release: admin_payout_release leaves stripe_transfer_id as it was, and
// the payout run's reconcile step (and the send's idempotency key) would find this same transfer and record
// it as paid again with no money moving. So the page and the review reason both say "settle it by hand".
// Ops is also paged now with the order or task and its transfer group. Only a 'succeeded' row for THIS
// transfer moves, so a redelivery changes nothing twice. A failed write THROWS, so Stripe redelivers the event.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";

type DeclutterTransferKind = "declutter" | "declutter_manager" | "shop" | "helpr_task";
export type DeclutterTransferEnd = "reversed" | "failed" | "canceled";

const TABLES: Record<DeclutterTransferKind, string> = {
  declutter: "declutter_payouts",
  declutter_manager: "declutter_manager_payouts",
  shop: "shop_payouts",
  helpr_task: "helpr_task_payouts",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Declutter, Shops or delivery payout kind a transfer pays (from the metadata declutter-money sets), or null. */
export function declutterTransferKind(transfer: Stripe.Transfer): DeclutterTransferKind | null {
  const kind = (transfer.metadata ?? {}).kind;
  if (kind === "declutter_payout") return "declutter";
  if (kind === "declutter_manager_payout") return "declutter_manager";
  if (kind === "shop_payout") return "shop";
  if (kind === "helpr_task_payout") return "helpr_task";
  return null;
}

/**
 * Which row column names this transfer. A shop order paid in two charges is paid in two legs: the deposit leg is
 * the row's stripe_transfer_id, the rest leg (metadata.leg "rest") its rest_transfer_id. A delivery payout's raise
 * or tip part is recorded on the raise or tip, not on the row (the row keeps its first part's transfer), so it is
 * matched by the row id declutter-money put in its metadata. Null: no row can be named.
 */
function rowMatch(kind: DeclutterTransferKind, transfer: Stripe.Transfer): { column: string; value: string } | null {
  const meta = transfer.metadata ?? {};
  if (kind === "shop" && meta.leg === "rest") return { column: "rest_transfer_id", value: transfer.id };
  if (kind === "helpr_task" && (meta.raise_id || meta.tip_id)) {
    const payoutId = String(meta.payout_id ?? "");
    return UUID.test(payoutId) ? { column: "id", value: payoutId } : null;
  }
  return { column: "stripe_transfer_id", value: transfer.id };
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Holds the payout this transfer paid. Returns false when the transfer is not a Declutter, Shops or delivery
 * payout (the caller goes on to payout_transfers); true when it was handled here (the caller stops).
 */
export async function holdDeclutterTransfer(
  transfer: Stripe.Transfer,
  end: DeclutterTransferEnd,
  { supabase, logStep }: Pick<WebhookContext, "supabase" | "logStep">,
): Promise<boolean> {
  const kind = declutterTransferKind(transfer);
  if (!kind) return false;
  const table = TABLES[kind];
  const meta = transfer.metadata ?? {};
  const orderId = String(meta.order_id ?? "");
  const taskId = String(meta.task_id ?? "");
  const fallbackGroup = !orderId || kind === "helpr_task" ? "" : kind === "shop" ? `shop_order_${orderId}` : `declutter_order_${orderId}`;
  const group = transfer.transfer_group || fallbackGroup;
  const what = kind === "helpr_task" ? `task ${taskId || "—"}` : `order ${orderId || "—"}`;
  const cents = end === "reversed"
    ? Math.max(0, Math.round(Number(transfer.amount_reversed ?? transfer.amount) || 0))
    : Math.max(0, Math.round(Number(transfer.amount) || 0));
  const reason = `transfer ${end} ${dollars(cents)} (Stripe ${transfer.id}). Settle it by hand: a release would read this transfer as paid again.`;
  const fields: Record<string, string> = {
    "Transfer ID": transfer.id,
    [end === "reversed" ? "Amount reversed" : "Amount"]: dollars(cents),
    "Payout": `${kind} ${String(meta.payout_id ?? "—")}`,
    ...(kind === "helpr_task" ? { "Task": taskId || "—" } : { "Order": orderId || "—" }),
    ...(meta.leg ? { "Leg": String(meta.leg) } : {}),
    ...(meta.raise_id ? { "Raise": String(meta.raise_id) } : {}),
    ...(meta.tip_id ? { "Tip": String(meta.tip_id) } : {}),
    "Group": group || "—",
  };
  const alertKind = end === "reversed" ? "payout_reversed" : "payout_failed";
  const label = kind === "shop" ? "Shops payout" : kind === "helpr_task" ? "Delivery Helpr payout" : "Declutter payout";

  const match = rowMatch(kind, transfer);
  if (!match) {
    await postSlackOpsAlert({
      kind: alertKind,
      severity: "critical",
      title: `${label} ${end}: payout row unknown`,
      message: `Stripe transfer ${transfer.id} (${kind} payout for ${what}) was ${end}, but its metadata names no payout row to hold. Find it on the admin money page and settle it by hand.`,
      fields,
      oncePerDayKey: `declutter-transfer-${end}-${transfer.id}`,
    });
    return true;
  }

  const { data, error } = await supabase
    .from(table)
    .update({ status: "held_for_review", review_reason: reason, review_held_at: new Date().toISOString(), held_notified_at: null })
    .eq(match.column, match.value)
    .eq("status", "succeeded")
    .select("id, amount_cents");
  if (error) {
    await postSlackOpsAlert({
      kind: alertKind,
      severity: "critical",
      title: `${label} ${end}: HOLD FAILED, it still reads paid`,
      message: `Stripe transfer ${transfer.id} (${kind} payout for ${what}) was ${end}, but holding ${table} for review failed. Stripe will retry this webhook.`,
      fields: { ...fields, "DB error": error.message.slice(0, 200) },
    });
    throw new Error(`${table} hold failed for ${end} transfer ${transfer.id}: ${error.message}`);
  }

  const held = (data ?? []) as Array<{ id: string; amount_cents: number }>;
  logStep(`${label} transfer ${end}`, { transfer: transfer.id, kind, held: held.length });
  if (held.length === 0) {
    // Already held (a redelivery), settled by hand, or never recorded as sent: nothing moved here.
    await postSlackOpsAlert({
      kind: alertKind,
      severity: "warning",
      title: `${label} ${end}: no paid row to hold`,
      message: `Stripe transfer ${transfer.id} (${kind} payout for ${what}) was ${end}, but no ${table} row recorded as paid by it was found. Check it on the admin money page.`,
      fields,
      oncePerDayKey: `declutter-transfer-${end}-${transfer.id}`,
    });
    return true;
  }
  await postSlackOpsAlert({
    kind: alertKind,
    severity: "critical",
    title: `${label} ${end}`,
    message: `Stripe transfer ${transfer.id} (${kind} payout for ${what}) was ${end}. `
      + `The payout is held for review (no longer shown as paid) and the payee is told on the next payout run. `
      + `Settle it by hand on the admin money page. Do not release it: the payout run would find this same transfer and record it as paid again, with no money sent.`,
    fields,
  });
  return true;
}

// DEC-283: a Declutter seller payout (metadata.kind "declutter_payout") or a manager's share
// ("declutter_manager_payout") that Stripe reverses, fails or cancels. The three transfer handlers only
// knew payout_transfers (job payouts), so the Declutter row stayed 'succeeded': the sale card said paid,
// Money > Earned still counted it, the payee heard nothing and ops got a "Helpr payout" page with no order.
//
// Here the row is held for review with the reason and amount. held_notified_at is cleared, so the next
// payout run's payout_held_check tells the payee (bell) and pages ops daily until an admin decides it on
// the admin money page (release = send again, or settle by hand). Ops is also paged now with the order and
// its transfer group. Only a 'succeeded' row for THIS transfer moves, so a redelivery changes nothing twice.
// A failed write THROWS, so Stripe redelivers the event.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";

type DeclutterTransferKind = "declutter" | "declutter_manager";
export type DeclutterTransferEnd = "reversed" | "failed" | "canceled";

const TABLES: Record<DeclutterTransferKind, string> = {
  declutter: "declutter_payouts",
  declutter_manager: "declutter_manager_payouts",
};

/** The Declutter payout kind a transfer pays (from the metadata declutter-money sets), or null. */
export function declutterTransferKind(transfer: Stripe.Transfer): DeclutterTransferKind | null {
  const kind = (transfer.metadata ?? {}).kind;
  if (kind === "declutter_payout") return "declutter";
  if (kind === "declutter_manager_payout") return "declutter_manager";
  return null;
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Holds the Declutter payout this transfer paid. Returns false when the transfer is not a Declutter payout
 * (the caller goes on to payout_transfers); true when it was handled here (the caller stops).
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
  const cents = end === "reversed"
    ? Math.max(0, Math.round(Number(transfer.amount_reversed ?? transfer.amount) || 0))
    : Math.max(0, Math.round(Number(transfer.amount) || 0));
  const reason = `transfer ${end} ${dollars(cents)} (Stripe ${transfer.id})`;
  const fields = {
    "Transfer ID": transfer.id,
    [end === "reversed" ? "Amount reversed" : "Amount"]: dollars(cents),
    "Payout": `${kind} ${String(meta.payout_id ?? "—")}`,
    "Order": orderId || "—",
    "Group": orderId ? `declutter_order_${orderId}` : "—",
  };

  const { data, error } = await supabase
    .from(table)
    .update({ status: "held_for_review", review_reason: reason, review_held_at: new Date().toISOString(), held_notified_at: null })
    .eq("stripe_transfer_id", transfer.id)
    .eq("status", "succeeded")
    .select("id, order_id, amount_cents");
  if (error) {
    await postSlackOpsAlert({
      kind: end === "reversed" ? "payout_reversed" : "payout_failed",
      severity: "critical",
      title: `Declutter payout ${end}: HOLD FAILED, the sale still reads paid`,
      message: `Stripe transfer ${transfer.id} (${kind} payout) was ${end}, but holding ${table} for review failed. Stripe will retry this webhook.`,
      fields: { ...fields, "DB error": error.message.slice(0, 200) },
    });
    throw new Error(`${table} hold failed for ${end} transfer ${transfer.id}: ${error.message}`);
  }

  const held = (data ?? []) as Array<{ id: string; order_id: string | null; amount_cents: number }>;
  logStep(`Declutter transfer ${end}`, { transfer: transfer.id, kind, held: held.length });
  if (held.length === 0) {
    // Already held (a redelivery), settled by hand, or never recorded as sent: nothing moved here.
    await postSlackOpsAlert({
      kind: end === "reversed" ? "payout_reversed" : "payout_failed",
      severity: "warning",
      title: `Declutter payout ${end}: no paid row to hold`,
      message: `Stripe transfer ${transfer.id} (${kind} payout) was ${end}, but no ${table} row recorded as paid by it was found. Check the order on the admin money page.`,
      fields,
      oncePerDayKey: `declutter-transfer-${end}-${transfer.id}`,
    });
    return true;
  }
  await postSlackOpsAlert({
    kind: end === "reversed" ? "payout_reversed" : "payout_failed",
    severity: "critical",
    title: `Declutter payout ${end}`,
    message: `Stripe transfer ${transfer.id} (${kind} payout for order ${held[0].order_id ?? orderId}) was ${end}. `
      + `The payout is held for review (no longer shown as paid) and the payee is told on the next payout run. `
      + `Decide it on the admin money page: release to send it again, or settle it by hand.`,
    fields,
  });
  return true;
}

/**
 * What may still be sent to the Helpr for a tip once refunds are counted. One answer for the two places that need it:
 * a won chargeback or a refund (stripe-webhook/_tipDispute.ts) and the hourly re-pay itself (heldTipRepay.ts).
 */
import type Stripe from "https://esm.sh/stripe@18.5.0";

/**
 * What refunds leave of the tip. The charge is the tip plus the card fee and nothing else (tipFees.ts), so a refund uses up
 * the fee first and only the rest comes off the tip. No charge size: the fee is not known, so all of it comes off the tip.
 */
export function leftAfterRefunds(cents: number, charge: Stripe.Charge | null): number {
  return Math.min(cents, (charge?.amount ?? cents) - (charge?.amount_refunded ?? 0));
}

/**
 * send: the most that may leave now. Never over what the row stores, nor over what refunds leave of the tip once what the
 * Helpr already holds (or is out) on this tip's transfers is counted. 0 or less: nothing may be sent.
 * tipLeft: what refunds leave of the tip itself, for the words the Helpr reads.
 * Read from Stripe now (its refund total, not an event's), so late or repeated events cannot subtract twice. Unreadable throws.
 */
export async function tipLeftToSend(
  stripe: Stripe,
  tip: { id: string; cents: number; stored: number; piId: string; transferIds: Array<string | null | undefined> },
): Promise<{ send: number; tipLeft: number }> {
  const pi = await stripe.paymentIntents.retrieve(tip.piId, { expand: ["latest_charge.application_fee"] });
  // Money leaves only on a payment that cleared (a refund or a dispute leaves the status at succeeded).
  if (pi?.status !== "succeeded") throw new Error(`tip ${tip.id}: its payment is not settled`);
  const charge = pi.latest_charge as Stripe.Charge | null;
  if (!charge || typeof charge !== "object") throw new Error(`tip ${tip.id}: its charge could not be read`);
  const tipLeft = leftAfterRefunds(tip.cents, charge);
  if (tipLeft >= tip.cents) return { send: tip.stored, tipLeft };
  if (tipLeft <= 0) return { send: 0, tipLeft: 0 };
  let left = tipLeft;
  const own = typeof charge.transfer === "string" ? charge.transfer : charge.transfer?.id ?? null;
  for (const id of new Set([own, ...tip.transferIds])) {
    if (!id) continue;
    const t = await stripe.transfers.retrieve(id);
    if (typeof t?.amount !== "number") throw new Error(`tip ${tip.id}: transfer ${id} could not be read`);
    // The charge's own transfer carries the card fee too, and Stripe hands that part back to us. When all of that transfer
    // was taken back, the Helpr is out the fee as well: the count goes below zero and the fee is theirs again.
    const fee = charge.application_fee as Stripe.ApplicationFee | null;
    const feeOurs = id === own ? (charge.application_fee_amount ?? 0) - (fee?.amount_refunded ?? 0) : 0;
    left -= t.amount - (t.amount_reversed ?? 0) - feeOurs;
  }
  return { send: Math.min(tip.stored, left), tipLeft };
}

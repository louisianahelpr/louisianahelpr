import { formatPriceExact } from "@/lib/format";

/**
 * The /payment-success sentence for a funded (captured) job, by where its money is. `formatPriceExact`, never
 * `formatPrice`: a receipt states the exact sum (see PaymentSuccess.tsx).
 *   released   the payout went out: "was paid and has already been released to your Helpr" (ME-041).
 *   payingOut  payout_pending, both sides confirmed (Q2087): "on its way to your Helpr", never "held until you confirm".
 *   otherwise  escrow: "is held securely — released when you confirm the work is done".
 */
/**
 * JOB-103 (audit 12-03): the held sum is the budget plus the urgent bonus (what escrow holds for the Helpr). When the
 * poster paid more in all (sales tax, the one-time setup fee), one more sentence says the total and what is in it,
 * so the receipt is exact about both.
 */
export function paidInAllSentence(held: number | null, paidInAll: number | null, setupFee: number | null, salesTax: number | null): string | null {
  if (held == null || paidInAll == null || !(paidInAll - held > 0.005)) return null;
  const parts: string[] = [];
  if (setupFee != null && setupFee > 0) parts.push(`the one-time $${formatPriceExact(setupFee)} setup fee`);
  if (salesTax != null && salesTax > 0) parts.push(`$${formatPriceExact(salesTax)} sales tax`);
  return `You paid $${formatPriceExact(paidInAll)} in all${parts.length ? `, including ${parts.join(" and ")}` : ""}.`;
}

export function PaidAmountLine({ amount, released, payingOut, paidInAll = null, setupFee = null, salesTax = null }: { amount: number | null; released: boolean; payingOut: boolean; paidInAll?: number | null; setupFee?: number | null; salesTax?: number | null }) {
  const total = paidInAllSentence(amount, paidInAll, setupFee, salesTax);
  const line = <PaidAmountMain amount={amount} released={released} payingOut={payingOut} />;
  return total ? <>{line} {total}</> : line;
}

function PaidAmountMain({ amount, released, payingOut }: { amount: number | null; released: boolean; payingOut: boolean }) {
  const sum = amount != null ? (
    <>
      <span className="font-semibold" style={{ color: "hsl(var(--accent-ink))" }}>
        ${formatPriceExact(amount)}
      </span>{" "}
    </>
  ) : null;
  if (released) return sum ? <>{sum}was paid and has already been released to your Helpr.</> : <>This payment was already released to your Helpr.</>;
  if (payingOut) {
    return sum
      ? <>{sum}was paid. The work is confirmed, and the money is on its way to your Helpr.</>
      : <>The work is confirmed, and the money is on its way to your Helpr.</>;
  }
  return sum ? <>{sum}is held securely — released when you confirm the work is done.</> : <>Held securely until you confirm the work is done.</>;
}

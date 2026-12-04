import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import { PAYOUT_TRIES } from "@/lib/declutter/payoutWords";

/**
 * DEC-293: You › Money's "On its way" tile counted only job pay, so a seller owed $40 for a chair read "$0.00" at the
 * top of the page and found the sale far below. This adds the seller's Declutter payouts still to send (the same rows
 * Declutter sales lists as "Not sent yet" / "Didn't go through": pending or failed, above $0 and still in the run's
 * tries) to the tile, from the read the page already makes (salePayouts), so no new request. `sales` names them for
 * the caption; `jobCents` keeps the job part so the caption can tell a sale-only tile from a mixed one.
 */
export function withSalesComing(money: HomeMoney, rows: SalePayout[], payoutReady: boolean): HomeMoney {
  const toSend = rows.filter((r) => (r.status === "pending" || r.status === "failed") && r.amount_cents > 0 && (r.attempts ?? 0) < PAYOUT_TRIES);
  const cents = toSend.reduce((n, r) => n + r.amount_cents, 0);
  if (cents <= 0) return money;
  const sales = { cents, titles: toSend.map((r) => r.title) };
  if (money.coming) return { ...money, coming: { ...money.coming, cents: money.coming.cents + cents, sales } };
  return { ...money, coming: { cents, at: null, overdue: false, severalDates: false, hasPayoutAccount: payoutReady, sales } };
}

import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import type { CartLine } from "@/lib/declutter/api";
import type { MyPayout } from "@/lib/declutter/payoutReads";
import type { OrderManagerShare } from "@/lib/declutter/managerMode";
import type { FeeOwed } from "@/components/money/payoutProblems";
import { saleStillToSend } from "@/lib/declutter/payoutWords";
import { declutterPromptAmounts, declutterSalesBeforeHandover } from "@/components/declutter/declutterSaleMoney";
import { shareCentsOf } from "@/lib/declutter/managerMode";

/**
 * DEC-293: the seller's paid sales not handed over yet (no payout row), at what the handover will pay. `count` is the
 * number of sales (orders); `titles` their item titles.
 */
export type SalesBeforeHandover = { cents: number; count: number; titles: string[] };

/**
 * DEC-293 review: a paid sale gets its payout row only at the handover, so before it the Money page had nothing to
 * count. This is the same money SellerPayoutPrompt counts for those sales (declutterSalesBeforeHandover over the
 * Selling tab's cart read, less the manager's share and an open card-fee debt: declutterPromptAmounts), with the
 * items it is for. Null when nothing waits on a handover.
 */
export function salesBeforeHandoverNet(cart: CartLine[], payouts: MyPayout[], shares: OrderManagerShare[], owed: FeeOwed[], openProblems: readonly string[]): SalesBeforeHandover | null {
  const before = declutterSalesBeforeHandover(cart, payouts, openProblems);
  if (before.length === 0) return null;
  const shareCents = before.reduce((n, b) => {
    const s = shares.find((x) => x.order_id === b.orderId);
    return n + (s ? shareCentsOf(s, b.itemsCents, b.count) : 0);
  }, 0);
  const debtCents = owed.filter((d) => d.kind === "seller").reduce((n, d) => n + d.cents, 0);
  const { later } = declutterPromptAmounts(0, before, shareCents, debtCents);
  if (later <= 0) return null;
  const orders = new Set(before.map((b) => b.orderId));
  const titles = cart.filter((l) => l.my_side === "seller" && l.status === "paid" && l.price_cents > 0 && !!l.order_id && orders.has(l.order_id)).map((l) => l.item_title);
  return { cents: later, count: orders.size, titles };
}

/**
 * DEC-293: You › Money's "On its way" tile counted only job pay, so a seller owed $40 for a chair read "$0.00" at the
 * top of the page and found the sale far below. This adds the seller's Declutter payouts still to send (the same rows
 * Declutter sales lists as "Not sent yet" / "Didn't go through": pending or failed, above $0 and still in the run's
 * tries) to the tile, from the read the page already makes (salePayouts), and the paid sales not handed over yet
 * (`before`: salesBeforeHandoverNet). `sales` counts and names them for the caption; `afterHandoverCents` is the part that waits
 * on a handover, so the caption can say so.
 */
export function withSalesComing(money: HomeMoney, rows: SalePayout[], payoutReady: boolean, before: SalesBeforeHandover | null, openProblems: readonly string[] | undefined): HomeMoney {
  // Not known which sales have a problem open (loading, or the read failed): no figure, never one that counts held money.
  if (!openProblems) return money;
  const sales = salesComingOf(rows, before, openProblems);
  if (sales.cents <= 0) return money;
  const cents = sales.cents;
  if (money.coming) return { ...money, coming: { ...money.coming, cents: money.coming.cents + cents, sales } };
  return { ...money, coming: { cents, at: null, overdue: false, severalDates: false, hasPayoutAccount: payoutReady, sales } };
}

/**
 * W-MONEY3 (walk 12-29): Home said $367.00 from 17 sales and Money $367.28 from 18: Home left out a shop order. The one
 * sum of a member's sale money still to come, for You › Money and Home both, over the same rows
 * (fetchMyEarnedSalePayouts: their sales, their manager shares, their shop's orders).
 */
export function salesComingOf(rows: SalePayout[], before: SalesBeforeHandover | null, openProblems: readonly string[]): { cents: number; count: number; titles: string[]; afterHandoverCents?: number } {
  const toSend = rows.filter((r) => saleStillToSend(r) && !openProblems.includes(r.order_id));
  const laterCents = before && before.cents > 0 ? before.cents : 0;
  const cents = toSend.reduce((n, r) => n + r.amount_cents, 0) + laterCents;
  // Q4-31 review: one sale per payout row and per order before its handover (not per item), and each sale's own item
  // titles (never a row's shortened English label), so the caption counts sales and names a single one.
  const count = toSend.length + (laterCents > 0 && before ? before.count : 0);
  const titles = [...toSend.flatMap((r) => r.items ?? []), ...(laterCents > 0 && before ? before.titles : [])];
  return { cents, count, titles, ...(laterCents > 0 ? { afterHandoverCents: laterCents } : {}) };
}

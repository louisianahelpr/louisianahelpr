/**
 * SHO-454: what "Hide shop" says before and after, shared by the reports queue (ShopReportPanel) and Admin > Shops
 * orders (AdminShopsHide). The numbers come from shops_admin_reported (open_charged_count, open_charged_cents,
 * waiting_count) and from what shops_admin_set_hidden answers (20261221208030). An older server sends neither; the
 * words then stay general.
 */
import { formatCents } from "@/lib/shops/formatCents";
import type { ReportedShop } from "@/lib/shops/reports";

/** What a hide did: orders refunded in full, orders cancelled before a charge. */
export type HideOutcome = { refunded: number; closed: number };

export function hideShopSentence(name: string, shop: Pick<ReportedShop, "open_charged_count" | "open_charged_cents" | "waiting_count"> | undefined): string {
  const leaves = `${name} leaves Shops now: members can no longer find it or open its page.`;
  const n = shop?.open_charged_count;
  const w = shop?.waiting_count;
  if (typeof n !== "number" || typeof w !== "number") {
    return `${leaves} Open orders are refunded in full, and orders still waiting are cancelled with no charge. The owner reads your reason.`;
  }
  const paid = n === 0 ? "No paid orders are open, so nothing is refunded."
    : `${n} paid ${n === 1 ? "order" : "orders"} (${formatCents(shop?.open_charged_cents ?? 0)}) ${n === 1 ? "is refunded to its buyer" : "are refunded to the buyers"} in full, and the shop pays the card cost.`;
  const waiting = w === 0 ? "" : ` ${w} waiting ${w === 1 ? "order is" : "orders are"} cancelled with no charge.`;
  return `${leaves} ${paid}${waiting} The owner reads your reason.`;
}

export function shopHiddenToast(did: HideOutcome | null): string {
  if (!did) return "Shop hidden. The owner was told why.";
  const parts = [
    ...(did.refunded > 0 ? [`${did.refunded} ${did.refunded === 1 ? "order" : "orders"} refunded`] : []),
    ...(did.closed > 0 ? [`${did.closed} ${did.closed === 1 ? "order" : "orders"} cancelled`] : []),
  ];
  return `Shop hidden. ${parts.length ? `${parts.join(", ")}. ` : ""}The owner was told why.`;
}

/** shops_admin_set_hidden's answer; null from an older server (a bare true). */
export function readHideOutcome(data: unknown): HideOutcome | null {
  const d = data as Partial<HideOutcome> | null;
  return d && typeof d === "object" && typeof d.refunded === "number" && typeof d.closed === "number"
    ? { refunded: d.refunded, closed: d.closed } : null;
}

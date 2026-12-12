/**
 * The manager's payout views, split out of ManagerPanel (DEC-278, DEC-532):
 *   - payoutWord: one plain phrase for every status the payout row can hold, never "undefined";
 *   - MyShares: inside "Managing", the manager's share of each of the seller's sales;
 *   - OwedShares: "Your shares from <seller>" once the grant has ended, for every share still owed (not yet sent,
 *     on hold, or failed), so ending a grant never hides money the notice promises ("Sales already paid for still go through").
 */
import type { ReactNode } from "react";
import { formatPrice } from "@/lib/declutter/distance";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import { useOrderManagerShares, useShareSales, type ManagerGrant, type ManagerPayoutStatus, type OrderManagerShare } from "@/lib/declutter/managerMode";
import { shareLine } from "./managerWords";

/** The payout row's tries: the queue gives up after this many (declutter_manager_payouts_due takes attempts < 12). */
export const PAYOUT_MAX_TRIES = 12;

const PAYOUT_WORDS: Record<ManagerPayoutStatus, () => string> = {
  pending: () => t("dsl.mgr.pay.pending"),
  succeeded: () => t("dsl.mgr.pay.succeeded"),
  failed: () => t("dsl.mgr.pay.failed"),
  nothing_due: () => t("dsl.mgr.pay.nothingDue"),
  held_for_review: () => t("dsl.mgr.pay.held"),
  settled_by_hand: () => t("dsl.mgr.pay.byHand"),
};

/** What a payout row's status says, in words; a failed row that used all its tries says it stopped. */
export function payoutWord(status: ManagerPayoutStatus, attempts?: number | null): string {
  if (status === "failed" && (attempts ?? 0) >= PAYOUT_MAX_TRIES) return t("dsl.mgr.pay.stopped");
  return PAYOUT_WORDS[status]();
}

function payoutLine(s: OrderManagerShare): string {
  return s.paid_cents != null && s.payout_status
    ? `${formatPrice(s.paid_cents)} · ${payoutWord(s.payout_status, s.payout_attempts)}`
    : t("dsl.mgr.soldNotFinal");
}

function shareDay(s: OrderManagerShare): string | null {
  if (!s.locked_at) return null;
  return new Date(s.locked_at).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
}

function shareRow(s: OrderManagerShare): string {
  const line = payoutLine(s);
  const day = shareDay(s);
  return day ? `${day} · ${line}` : line;
}

/** The manager's payout screen: their share of each of the seller's sales. */
export function MyShares({ g }: { g: ManagerGrant }) {
  const { data } = useOrderManagerShares();
  const mine = (data ?? []).filter((s) => s.manager_id === g.manager_id && s.seller_id === g.seller_id);
  const sales = useShareSales(mine.map((s) => s.order_id));
  const sale = new Map((sales.data ?? []).map((x) => [x.order_id, x]));
  return (
    <div className="mt-2" data-manager-shares="">
      <p className="text-ds-14 text-muted-foreground">{t("dsl.mgr.yourShareOf", { seller: g.seller_first_name, share: shareLine(g) })}</p>
      {mine.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {mine.map((s) => {
            // DEC-557: which sale each share is: the item, the day, and what the sale came to.
            const x = sale.get(s.order_id);
            if (!x) return <li key={s.order_id} className="py-2 text-ds-14" data-manager-share={s.order_id}>{shareRow(s)}</li>;
            const what = x.first_title ? (x.item_count > 1 ? t("dsl.mgr.shareItemMore", { title: x.first_title, n: x.item_count - 1 }) : x.first_title) : null;
            const top = [what, shareDay(s)].filter(Boolean).join(" · ");
            return (
              <li key={s.order_id} className="py-2 text-ds-14" data-manager-share={s.order_id}>
                {top && <p className="truncate font-medium" data-manager-share-sale="">{top}</p>}
                <p className="text-muted-foreground">{t("dsl.mgr.shareOfSale", { line: payoutLine(s), sale: formatPrice(x.items_cents) })}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A share is still owed to the manager until the payout is sent, settled by hand, or nothing is due. */
const OWED: (ManagerPayoutStatus | null)[] = [null, "pending", "failed", "held_for_review"];

export type OwedGroup = { sellerId: string; name: string; rows: OrderManagerShare[] };

/**
 * DEC-532: the sellers whose manager grant is over (ended, declined or withdrawn) but who still owe the member a share.
 * `grants` is every grant the member has; the member is the manager on the ones with role "manager".
 */
export function owedBySeller(grants: ManagerGrant[], shares: OrderManagerShare[] | undefined): OwedGroup[] {
  const mine = grants.filter((g) => g.role === "manager");
  const stillManaging = new Set(mine.filter((g) => g.status === "active").map((g) => g.seller_id));
  const by = new Map<string, OwedGroup>();
  for (const s of shares ?? []) {
    const g = mine.find((x) => x.manager_id === s.manager_id && x.seller_id === s.seller_id);
    if (!g || !s.seller_id || stillManaging.has(s.seller_id) || !OWED.includes(s.payout_status)) continue;
    const entry = by.get(s.seller_id) ?? { sellerId: s.seller_id, name: g.seller_first_name, rows: [] };
    entry.rows.push(s);
    by.set(s.seller_id, entry);
  }
  return [...by.values()];
}

/** One "Your shares from <seller>" card per group. */
export function OwedShares({ groups, footer }: { groups: OwedGroup[]; footer?: ReactNode }) {
  return (
    <>
      {groups.map(({ sellerId, name, rows }) => (
        <section key={sellerId} className="rounded-[20px] border border-border bg-card p-4" aria-labelledby={`owed-${sellerId}`} data-manager-owed={sellerId}>
          <h2 id={`owed-${sellerId}`} className="text-base font-semibold">{t("dsl.mgr.owedTitle", { seller: name })}</h2>
          <ul className="mt-2 divide-y divide-border">
            {rows.map((s) => <li key={s.order_id} className="py-2 text-ds-14" data-manager-share={s.order_id}>{shareRow(s)}</li>)}
          </ul>
          {footer}
        </section>
      ))}
    </>
  );
}

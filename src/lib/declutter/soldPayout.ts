/**
 * Deep audit #60 (2026-10-28): a sold listing on Selling says where its payout stands, on the row's one status line
 * ("Handed over · Paid out Oct 29"), from the seller's own payout row (declutter_payouts, read with fetchMyPayouts).
 * Never a fee figure (owner: members see no fee numbers but the one-time setup fee); only where the money is.
 * The live rule (20261026155251): a payout is offered once the sale is final, 24 hours after the handover with no
 * refund request open.
 */
import type { MyPayout } from "./handover";
import { PAYOUT_TRIES, payoutWentOut } from "./payoutWords";
import "@/lib/i18n/enDeclutter";
import { getLang, t } from "@/lib/i18n/language";

/**
 * DEC-277 (folded duplicate): what else the row needs to know, from the sources the sale card reads.
 * - needsBank: the seller has no payout account ready (payoutAccountReady) and setup is not paused, so a waiting payout
 *   waits on their bank, not on the sale.
 * - sellerSaid: the seller tapped "Picked up" / "Handed over" and the buyer has not answered (declutter_my_handover's
 *   seller_confirmed_at, the card's dho.saidPicked / dho.saidHanded), so the money goes out in about 48 hours, not 24.
 */
export interface SoldPayoutWait {
  needsBank?: boolean;
  sellerSaid?: boolean;
}

/** The payout words for a sold or handed-over listing, or null when there is nothing to say (a free item, no sale read). */
export function soldPayoutWords(
  status: "sold" | "completed",
  saleCents: number | undefined,
  payout: Pick<MyPayout, "status" | "executed_at" | "attempts"> | null | undefined,
  // "Oct 29" never breaks across lines (a no-break space).
  formatDay: (iso: string) => string = (iso) => new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : [], { timeZone: "America/Chicago", month: "short", day: "numeric" }).replace(/ /g, "\u00a0"),
  /** Audit 1b D2-2: the order has an open problem, so the money is held until Louisiana Helpr decides. */
  problemOpen = false,
  wait: SoldPayoutWait = {},
): string | null {
  // A free item is claimed, never paid out; an unread sale has no words yet.
  if (saleCents === undefined || saleCents === 0) return null;
  // DEC-277: "went out" is payoutWentOut, the answer the sale card and Money > Earned read, so a sale paid by hand
  // reads "Paid out" here too and is never "held" by an open problem after the money left.
  if (problemOpen && !(payout && payoutWentOut(payout.status))) return t("decl.pay.held");
  if (status === "sold") return t(wait.sellerSaid ? "decl.pay.after48" : "decl.pay.after24");
  if (!payout) return null;
  if (payoutWentOut(payout.status)) {
    return payout.executed_at ? t("decl.pay.paidOn", { day: formatDay(payout.executed_at) }) : t("decl.pay.paid");
  }
  // DEC-277: after the last try nothing restarts the payout on its own (the sale card says so too).
  if ((payout.status === "failed" || payout.status === "pending") && (payout.attempts ?? 0) >= PAYOUT_TRIES) return t("decl.pay.stopped");
  switch (payout.status) {
    case "held_for_review":
      return t("decl.pay.onHold");
    case "pending":
      return t(wait.needsBank ? "decl.pay.needsBank" : "decl.pay.pending");
    case "failed":
      return t("decl.pay.failed");
    case "nothing_due":
      return t("decl.pay.nothing");
  }
  return null;
}

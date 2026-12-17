/** The order sheet's two computed lines: the refund cutoff for the day picked (SHO-195) and what is still missing (SHO-200). */
import { getLang, t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";
import { refundCutoffMs, type OrderTerms, type ReadyDateProblem } from "@/lib/shops/orders";

const LOUISIANA = "America/Chicago";
const MINUTE_MS = 60_000;

/**
 * SHO-195: the shop's refund rule as a real day for the ready date picked, or that the time has already passed (the
 * rule's own words read as a refund the buyer could never get when the day is today or tomorrow). null: no date yet, or
 * a rule with no date in it (until_accept). The same cutoff the order card reads (refundCutoffMs).
 */
export function refundTimeLine(terms: Pick<OrderTerms, "cancel_policy" | "ready_tap_cancel">, readyDate: string, now: Date = new Date()): string | null {
  if (!readyDate || terms.cancel_policy === "until_accept") return null;
  const cutoff = refundCutoffMs({ cancel_policy: terms.cancel_policy, ready_date: readyDate });
  if (!Number.isFinite(cutoff)) return null;
  const locale = getLang() === "es" ? "es-US" : "en-US";
  const day = { timeZone: LOUISIANA, weekday: "long", month: "short", day: "numeric" } as const;
  if (now.getTime() >= cutoff) {
    // Noon of the ready day, so the Louisiana day never slips to a neighbour.
    return tr("sho.sheet.refundPassed", { date: new Date(`${readyDate}T18:00:00Z`).toLocaleDateString(locale, day) });
  }
  // The last minute it is still open ("Thursday, Oct 22 at 11:59 PM"): "12:00 AM Friday" reads as Friday night.
  const when = new Date(cutoff - MINUTE_MS).toLocaleString(locale, { ...day, hour: "numeric", minute: "2-digit" });
  const tapEndsIt = terms.cancel_policy === "until_handover" && terms.ready_tap_cancel !== "never_shortens";
  return tr(tapEndsIt ? "sho.sheet.refundUntilTap" : "sho.sheet.refundUntil", { when });
}

/** SHO-200: the first thing still missing before the order can be sent, top of the sheet first; null when nothing is. */
export function orderMissingLine(o: {
  preorder: boolean;
  preorderMixed: boolean;
  items: number;
  service: boolean;
  anyOpenDay: boolean;
  readyDate: string;
  dateProblem: ReadyDateProblem | null;
  atHome: boolean;
  atHomeMixed: boolean;
  workAddressOk: boolean;
  addressProblem: string | null;
  needsHelprPrice: boolean;
  noteTooLong: boolean;
}): string | null {
  if (!o.preorder) {
    if (o.items === 0) return tr("sho.need.item");
    if (o.preorderMixed) return tr("sho.sheet.preorderAlone");
    if (!o.anyOpenDay) return tr("sho.sheet.noOpenDays");
    if (!o.readyDate) return tr(o.service ? "sho.need.serviceDay" : "sho.need.date");
    if (o.dateProblem !== null) return tr("sho.need.otherDay");
    if (o.atHomeMixed) return tr("sho.need.mixed");
    if (o.atHome && !o.workAddressOk) return tr("sho.need.workAddress");
    if (o.addressProblem !== null) return o.addressProblem;
    if (o.needsHelprPrice) return tr("sho.need.helprPrice");
  }
  return o.noteTooLong ? tr("sho.need.note") : null;
}

/** The day picker's help line: why the picked day can't be used, or the standing hint (greyed days are closed or full). */
export function dateHelpLine(problem: ReadyDateProblem | null): string {
  if (problem === "too_soon") return tr("sho.sheet.tooSoon");
  if (problem === "closed") return tr("sho.sheet.closedDay");
  if (problem === "full") return tr("sho.sheet.dayFull");
  if (problem === "too_far") return tr("sho.sheet.tooFar");
  return tr("sho.sheet.greyed");
}

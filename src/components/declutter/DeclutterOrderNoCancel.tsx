/**
 * Declutter first-time-user audit 12-11.
 *
 * FTUD-8: the owner's rule (Q2477, 10-29) is that a paid order can be moved once and never cancelled (both cancel RPCs
 * refuse since 20261030002630). The paid card never said so, and "Report a problem" waits for the pickup time, so a
 * buyer or seller who can't go through with it had nothing to tap. One quiet line, from payment on: the rule, and a way
 * to tell us with the order named.
 *
 * FTUD-45: a trade (a $0 order, paid_with 'free') has no payout row, so the server's 24-hour problem window never opens
 * for it after the handover (declutter_problem_window_open needs declutter_payout_unsent), and "Refund me" makes no sense
 * where no money changed hands. The handed-over trade says that plainly and points to the other person, then to us.
 */
import { Link } from "react-router-dom";
import { t, useLanguage } from "@/lib/i18n/language";
import { useBuyerCheckWindow } from "./BuyerCheckWindow";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclRefund";

const supportHref = (subject: string) => `/support?topic=message&subject=${encodeURIComponent(subject)}`;

/** FTUD-8: on a paid, not yet handed-over order (never a free claim, which has its own Cancel). */
export function PaidOrderNoCancel({ title }: { title: string }) {
  useLanguage();
  return (
    <p className="text-ds-12 text-muted-foreground" data-paid-no-cancel="">
      {t("dho.noCancel")}{" "}
      <Link to={supportHref(t("dho.cantGoSubject", { title }))} className="link-standard font-semibold text-foreground" data-cant-go-through="">
        {t("dho.cantGo")}
      </Link>
    </p>
  );
}

/** FTUD-45: a handed-over trade, on the side that received an item, in the same 24 hours a sale has to check it. */
export function TradeAfterNote({ orderId, who, title }: { orderId: string; who: string; title: string }) {
  useLanguage();
  const endsAt = useBuyerCheckWindow(orderId, true);
  if (!endsAt) return null;
  return (
    <div className="space-y-1 border-t border-border pt-3" data-trade-after="">
      <p className="text-sm">{t("drf.trade.noMoney")}</p>
      <p className="text-ds-12 text-muted-foreground">
        {t("drf.trade.tellUs", { who })}{" "}
        <Link to={supportHref(title)} className="link-standard font-semibold text-foreground" data-trade-tell-us="">{t("dho.tellUs")}</Link>
      </p>
    </div>
  );
}

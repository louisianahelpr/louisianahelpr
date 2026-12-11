import { useNavigate } from "react-router-dom";
import { LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { helpOrderSubject } from "@/lib/supportSubject";
import { SUPPORT_REPLY_PROMISE } from "@/lib/supportTopics";
import { useLanguage } from "@/lib/i18n/language";
// Audit 11-30 #7 (High): Get help now and the 911 line on a held Declutter card in the reader's language ("dpr.*").
import "@/lib/i18n/enDeclSell";

/* The job page's "Get help now" came off (owner 2026-10-31, LEAD-JOBPAGE-LAYOUT: help is the top-right icon, PageHeader's
   HelpEntry on every back-arrow screen). Declutter orders keep their button below. */
/**
 * The same one tap on a Declutter order (CMP-3; both sides of the order, never role-based). Only while the order
 * needs help: a problem is open on a paid or handed-over order. BUY-22 (audit, 11-03): it showed on every paid card;
 * every other order has the top bar's help icon (AppTopBar's HelpEntry), so it shows once. Named as a list of what shows,
 * so every other status stays off: a refunded, expired or superseded order is over, and a handed-over order with no
 * problem has its own "Something's not right" and refund window on the card.
 */
export function OrderGetHelpNow({ order, problemOpen }: { order: { orderId: string; title: string; status: string | null }; problemOpen: boolean }) {
  const active = problemOpen && (order.status === "paid" || order.status === "handed_over");
  if (!active) return null;
  return <GetHelpButton subject={helpOrderSubject({ id: order.orderId, title: order.title })} />;
}

/**
 * Deep audit 11-22 #39: "I felt unsafe" on a Declutter problem report gave no safety help. Picking it shows the 911
 * line (a phone link, as the SOS sheet's) and the same Get help now, before the general report box.
 */
export function SafetyHelp({ orderId }: { orderId: string }) {
  const { t } = useLanguage();
  return (
    <div role="note" data-problem-safety="" className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
      <p className="text-sm font-semibold text-foreground">
        {t("dpr.danger")} <a href="tel:911" className="underline underline-offset-2" data-problem-call-911="">{t("dpr.call911")}</a>.
      </p>
      <p className="text-ds-13 text-muted-foreground" data-problem-send-first="">{t("dpr.sendFirst")}</p>
      <GetHelpButton subject={helpOrderSubject({ id: orderId })} />
    </div>
  );
}

function GetHelpButton({ subject }: { subject: string }) {
  const navigate = useNavigate();
  const { lang, t } = useLanguage();
  const go = () => navigate(`/support?topic=message&subject=${encodeURIComponent(subject)}`);
  return (
    <div data-get-help-now="" className="flex flex-col items-start gap-1.5">
      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={go}>
        <LifeBuoy className="w-4 h-4" aria-hidden="true" />
        {t("dpr.getHelpNow")}
      </Button>
      {/* The promise's English stays the one SUPPORT_REPLY_PROMISE (Help and Get help now say the same); Spanish from the dictionary. */}
      <p className="text-ds-13 text-muted-foreground">{lang === "es" ? t("dpr.replyPromise") : SUPPORT_REPLY_PROMISE}</p>
    </div>
  );
}

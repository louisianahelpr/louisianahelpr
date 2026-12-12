/**
 * Audit 11-10 F376 (High): a handed-over order in the buyer's 24 hours to check it showed only "Handed over. It's
 * yours." and "Leave a review": no deadline and no way to report a problem from the order. The server takes a buyer's
 * problem report in those 24 hours whatever the refund switch says (declutter_report_problem:
 * declutter_problem_window_open), and the seller's payout waits for them (declutter_sale_final). This block says until
 * when, and opens the same "Report a problem" form the rest of the card uses.
 *
 * The order card shows it on a handed-over buyer order when the refund panel is not there (that panel's "Ask for a
 * refund" line already names the deadline) and no problem is open. Once the 24 hours are over it renders nothing.
 */
import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAskRefundListener } from "@/lib/declutter/askRefundEvent";
import { fetchMyHandover } from "@/lib/declutter/handover";
import { checkWindowEnds, orderWhen } from "@/lib/declutter/timeLeft";
import { ProblemForm } from "./DeclutterProblemForm";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclRefund";

/** When the buyer's 24 hours end, from the handover row (the same key the order card reads); null once over. */
export function useBuyerCheckWindow(orderId: string, enabled: boolean): string | null {
  const row = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId), enabled });
  return enabled ? checkWindowEnds(row.data?.confirmed_at) : null;
}

export function BuyerCheckWindow({ orderId }: { orderId: string }) {
  useLanguage();
  const endsAt = useBuyerCheckWindow(orderId, true);
  const box = useRef<HTMLDivElement>(null);
  // DEC-504 (Q4-34): the review sheet's "Ask for a refund" brings this block (its "Report a problem") into view.
  useAskRefundListener(orderId, () => box.current?.scrollIntoView({ block: "center" }));
  if (!endsAt) return null;
  return (
    <div ref={box} className="space-y-2 border-t border-border pt-3" data-check-window="">
      <p className="text-ds-13 font-semibold">{t("drf.check.until", { when: orderWhen(endsAt) })}</p>
      <p className="text-ds-12 text-muted-foreground">{t("drf.check.final")}</p>
      <ProblemForm orderId={orderId} side="buyer" stage="handover" />
    </div>
  );
}

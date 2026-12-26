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
import { lazy, Suspense, useRef } from "react";
import { Button } from "@/components/ui/button";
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

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

/**
 * DEC-262 (owner 2026-12-15 Q17 "A": "Let the seller report too, for safety or other problems, during that window.
 * It goes to the team only, with no money change."). The Terms say either side can report a problem until the sale
 * is final; the seller's handed-over card had no way to. In the buyer's same 24 hours the seller gets "Report a
 * problem", which opens the shared member report on the buyer (ReportDialog, type "user": "Unsafe or threatening
 * behavior" ... "Something else", with the 911 line for danger). It lands in the admin Reports queue only: no order
 * problem is opened, so the payout, any refund request and the buyer's own report are untouched, and the buyer is
 * not told. Nothing shows once the 24 hours are over, or without the other person's id.
 *
 * SELL-02: the same report is what someone who got an item free or by trade gets (side "buyer"). There is no money to
 * give back, so there is no refund to ask for, and the server closes the order's own problem report at the handover
 * (declutter_problem_window_open needs an unsent payout, and a $0 order has none: sale_final). Their card's "Something
 * wrong?" opens it (`open`).
 */
export function MemberReportWindow({ orderId, personId, side, open, onOpenChange: setOpen }: { orderId: string; personId: string | null; side: "buyer" | "seller"; open: boolean; onOpenChange: (open: boolean) => void }) {
  useLanguage();
  const endsAt = useBuyerCheckWindow(orderId, !!personId);
  if (!endsAt || !personId) return null;
  return (
    <div className="space-y-2 border-t border-border pt-3" data-seller-report-window={side === "seller" ? "" : undefined} data-free-report-window={side === "buyer" ? "" : undefined}>
      <p className="text-ds-13 text-muted-foreground">{t(side === "seller" ? "drf.sellerCheck.until" : "drf.freeCheck.until", { when: orderWhen(endsAt) })}</p>
      <Button type="button" variant="link" className="h-auto p-0 text-ds-14" onClick={() => setOpen(true)}>{t("drf.sellerCheck.report")}</Button>
      {open && (
        <Suspense fallback={null}>
          <ReportDialog open={open} onClose={() => setOpen(false)} reportedType="user" reportedId={personId} />
        </Suspense>
      )}
    </div>
  );
}

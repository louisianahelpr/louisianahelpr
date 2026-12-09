/**
 * The buyer's return label on a shipped order (20261103212046). An admin asks for the item back after a refund for
 * damaged or not as described (declutter_admin_request_return_label); the worker buys the label and the buyer's
 * notice says "Print it from your order". This is that place: on the buyer's card of a shipped order, while
 * declutter_shipping is on for them. No return asked (the server's order_not_found) shows nothing at all.
 * Guard: src/components/declutter/returnLabelPanel.test.tsx.
 */
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useFeature } from "@/hooks/useFeature";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchMyReturnLabel, returnLabelKey } from "@/lib/declutter/returnLabel";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclRefund";

export function ReturnLabelPanel({ orderId }: { orderId: string }) {
  useLanguage();
  const on = useFeature("declutter_shipping");
  const q = useQuery({ queryKey: returnLabelKey(orderId), queryFn: () => fetchMyReturnLabel(orderId), enabled: on });
  if (!on || q.isPending) return null;
  if (q.isError) {
    return <ErrorState variant="inline" title={t("drt.label.loadErr")} body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />;
  }
  const r = q.data;
  if (!r) return null;
  if (r.state === "requested") {
    return <p className="text-ds-13 text-muted-foreground" data-return-label="requested">{t("drt.label.making")}</p>;
  }
  if (r.state === "failed" || !r.label_url) {
    return <p className="text-ds-13 text-muted-foreground" data-return-label="failed">{t("drt.label.failed")}</p>;
  }
  const url = r.label_url;
  return (
    <div className="space-y-2 rounded-ds-sm border border-border p-3" data-return-label="ready">
      <p className="text-ds-14 font-semibold">{t("drt.label.sendBack")}</p>
      <p className="text-ds-13 text-muted-foreground">
        {t("drt.label.how")}
      </p>
      {r.tracking_code && <p className="text-ds-13 text-muted-foreground">{t("drt.label.tracking")} <span className="font-mono">{r.tracking_code}</span></p>}
      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={() => void openExternalUrl(url)} data-print-return-label="">
          {t("drt.label.print")}
        </Button>
      </div>
    </div>
  );
}

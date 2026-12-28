/**
 * DBU-09: a porch item changed hands and there is no porch photo. The buyer's "I got it" waits for that photo (owner
 * 11-03) and the seller can't post one after the pickup day (DEC-171), so neither could finish the sale. Once the pickup
 * window is over each side can say the buyer has it. It goes to our team as a report with the money held, and they finish
 * the sale: no new way to pay anyone. The other side gets to answer.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { reportProblem } from "@/lib/declutter/handover";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSell";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { invalidate, invalidateProblemReads } from "./paidOrders";
import { useOrderProblemRow } from "./useOrderProblemRow";

export function PorchNoPhotoFinish({ orderId, side, free = false }: { orderId: string; side: "buyer" | "seller"; free?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const buyer = side === "buyer";
  // Shown only with no problem open. Taken back once, the server takes no second report (problem_taken_back), so the
  // button would only be refused: Support finishes it instead.
  const { tookBack } = useOrderProblemRow(orderId, side, null);
  const send = useMutation({
    mutationFn: () => reportProblem(orderId, "other", t(buyer ? "pnp.noteBuyer" : "pnp.noteSeller"), []),
    onSuccess: () => { setAsking(false); invalidate(qc, orderId); invalidateProblemReads(qc, orderId); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (tookBack) {
    return (
      <p className="text-ds-13" data-porch-took-back={side}>
        {t("pnp.tookBack")}{" "}
        <Link to={`/support?topic=declutter_order&subject=${encodeURIComponent(t("pnp.tookBackSubject", { id: orderId.slice(0, 8) }))}`} className="font-semibold underline underline-offset-2">{t("dho.cantHandOverLink")}</Link>
      </p>
    );
  }
  return (
    <div className="space-y-2" data-porch-no-photo={side}>
      <p className="text-ds-13">{t(buyer ? "pnp.buyerLead" : "pnp.sellerLead")}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>{buyer ? t("pnp.buyerHas") : t("pnp.sellerHas")}</Button>
      <ConfirmSheet open={asking} title={t(buyer ? "pnp.buyerTitle" : "pnp.sellerTitle")} confirmLabel={buyer ? t("pnp.buyerHas") : t("pnp.sellerHas")} pending={send.isPending}
        onConfirm={() => send.mutate()} onClose={() => setAsking(false)} testId="porch-no-photo-finish">
        {t(free ? "pnp.bodyFree" : buyer ? "pnp.buyerBody" : "pnp.sellerBody")}
      </ConfirmSheet>
    </div>
  );
}

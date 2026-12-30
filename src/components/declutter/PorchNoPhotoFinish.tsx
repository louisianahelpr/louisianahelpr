/**
 * DBU-09: a porch item changed hands and there is no porch photo.
 *  - The BUYER finishes it: once the booked pickup has started, "I have it" is "I got it" without the photo (owner
 *    2026-12-29, 20261230002531). One sheet says the seller gets paid and that it can't be undone; after it, the usual
 *    24 hours to ask for a refund. The server refuses it before the start, and while a report is open.
 *  - The SELLER can't finish their own sale: "The buyer has it" (once the window is over) goes to our team as a report
 *    with the money held, and the buyer gets to answer.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { confirmHandover, reportProblem } from "@/lib/declutter/handover";
import { markReviewPrompt } from "@/lib/declutter/reviewPrompt";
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
  // Shown only with no problem open. The seller's button is a report: taken back once, the server takes no second one
  // (problem_taken_back), so Support finishes it instead. The buyer's is not a report, so it stays, with Support below it
  // for a buyer who doesn't have the item.
  const { tookBack } = useOrderProblemRow(orderId, side, null);
  const send = useMutation({
    mutationFn: async () => { await (buyer ? confirmHandover(orderId) : reportProblem(orderId, "other", t("pnp.noteSeller"), [])); },
    onSuccess: () => {
      if (buyer) { markReviewPrompt(orderId); toast(t("dho.done")); }
      setAsking(false);
      invalidate(qc, orderId);
      invalidateProblemReads(qc, orderId);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const support = tookBack ? (
    <p className="text-ds-13" data-porch-took-back={side}>
      {t("pnp.tookBack")}{" "}
      <Link to={`/support?topic=declutter_order&subject=${encodeURIComponent(t("pnp.tookBackSubject", { id: orderId.slice(0, 8) }))}`} className="font-semibold underline underline-offset-2">{t("dho.cantHandOverLink")}</Link>
    </p>
  ) : null;
  if (support && !buyer) return support;
  return (
    <div className="space-y-2" data-porch-no-photo={side}>
      <p className="text-ds-13">{t(buyer ? "pnp.buyerLead" : "pnp.sellerLead")}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>{buyer ? t("pnp.buyerHas") : t("pnp.sellerHas")}</Button>
      <ConfirmSheet open={asking} title={t(buyer ? "pnp.buyerTitle" : "pnp.sellerTitle")} confirmLabel={buyer ? t("pnp.buyerHas") : t("pnp.sellerHas")} pending={send.isPending}
        onConfirm={() => send.mutate()} onClose={() => setAsking(false)} testId="porch-no-photo-finish">
        {t(buyer ? (free ? "pnp.buyerBodyFree" : "pnp.buyerBody") : free ? "pnp.bodyFree" : "pnp.sellerBody")}
      </ConfirmSheet>
      {support}
    </div>
  );
}

/**
 * DEC-250 (deep audit 12-03): after the seller says no, the buyer asks Louisiana Helpr to decide in one tap, with an
 * optional note. It used to open the generic Report a problem form, which had no "I didn't get it" and made the buyer
 * type the note and add the photos again. The server sends the request itself (its reason, words and photos) to us
 * (declutter_refund_ask_admin), the way the "offered" state already did.
 */
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { askAdminAfterNo, RefundAskNotDeployed } from "@/lib/declutter/refundRequests";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclRefund";

const NOTE_MAX = 200;

export function DeclutterRefundAskUs({ requestId, who, onDone }: { requestId: string; who: string; onDone: () => void }) {
  const id = useId();
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const ask = useMutation({
    mutationFn: () => askAdminAfterNo(requestId, note),
    onSuccess: () => { toast(t("drf.askUsSent")); onDone(); },
    onError: (err) => toast.error(err instanceof RefundAskNotDeployed ? t("drf.askUsNotYet") : declutterErrorMessage(err)),
  });
  return (
    <div className="space-y-2" data-refund-ask-us="">
      <label htmlFor={`${id}-add`} className="block text-ds-13 font-medium">{t("drf.askUsAdd")}</label>
      <Textarea id={`${id}-add`} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13" maxLength={NOTE_MAX} rows={2}
        value={note} onChange={(e) => setNote(e.target.value)} disabled={ask.isPending} />
      <Button type="button" variant="primary" size="sm" disabled={ask.isPending} onClick={() => setConfirming(true)}>{t("drf.askUs")}</Button>
      <ConfirmSheet
        open={confirming}
        pending={ask.isPending}
        title={t("drf.askUsTitle")}
        confirmLabel={t("drf.askUsSend")}
        cancelLabel={t("drf.notNow")}
        onConfirm={() => ask.mutate(undefined, { onSettled: () => setConfirming(false) })}
        onClose={() => setConfirming(false)}
        testId="refund-ask-us"
      >
        {t("drf.askUsBody", { who })}
      </ConfirmSheet>
    </div>
  );
}

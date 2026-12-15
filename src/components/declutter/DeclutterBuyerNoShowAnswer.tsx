/**
 * DEC-175 (deep audit 12-03; owner 2026-12-15 Q14 "A"): the seller's second "They didn't show" no longer cancels the
 * sale on one tap. The buyer gets the same 24 hours to answer that a seller gets (declutter_report_no_show,
 * 20261215210440). The buyer's card has the answer box; the seller's says where it stands. No answer: the sale closes
 * as before (declutter_handover_sweep (g)). An answer: a problem for Louisiana Helpr with the money held
 * (declutter_answer_buyer_no_show).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { answerBuyerNoShow, fetchMyHandover } from "@/lib/declutter/handover";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { ProblemPhotoPicker, uploadProblemPhotos } from "./DeclutterProblemPhotos";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclPanels";

export function BuyerNoShowAnswer({ orderId, side, free }: { orderId: string; side: "buyer" | "seller"; free: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const handover = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const answer = useMutation({
    mutationFn: async () => answerBuyerNoShow(orderId, note.trim(), photos.length ? await uploadProblemPhotos(orderId, photos) : []),
    onSuccess: () => { setFailed(null); void qc.invalidateQueries({ queryKey: ["declutter"] }); },
    // On the card, beside the button: it is a deadline with a strike behind it.
    onError: (err) => setFailed(declutterErrorMessage(err)),
  });
  // A failed read must not hide a deadline with a strike behind it (DEC-247's rule).
  if (handover.isError) {
    return <ErrorState variant="inline" title={t("dns.loadErr")} body={declutterErrorMessage(handover.error)} onRetry={() => void handover.refetch()} />;
  }
  const by = handover.data?.buyer_no_show_answer_by;
  if (!by || handover.data?.status !== "paid") return null;
  if (side === "seller") {
    return (
      <p role="status" className="border-t border-border pt-3 text-ds-13" data-buyer-no-show-told="">
        {t(free ? "dbns.sellerToldFree" : "dbns.sellerToldPaid", { when: orderWhen(by) })}
      </p>
    );
  }
  const noteId = `buyer-no-show-answer-${orderId}`;
  return (
    <div className="space-y-2 border-t border-border pt-3" data-buyer-no-show-answer="">
      <p className="text-ds-14 font-semibold">{t(free ? "dbns.saysFree" : "dbns.saysPaid")}</p>
      <p className="text-ds-13 text-muted-foreground">
        {t("dns.answerBy", { when: orderWhen(by) })} {t(free ? "dbns.ifNotFree" : "dbns.ifNotPaid")} {t("dbns.ifAnswer")}
      </p>
      <label htmlFor={noteId} className="block text-ds-11 font-medium">{t("dns.whatHappened")}</label>
      <Textarea id={noteId} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15" />
      <ProblemPhotoPicker files={photos} onChange={setPhotos} disabled={answer.isPending} />
      {failed && <p role="alert" className="text-ds-13 text-destructive-ink">{failed}</p>}
      {!note.trim() && <p className="text-ds-12 text-muted-foreground" data-buyer-no-show-why="">{t("drr.sayWhatHappened")}</p>}
      <Button type="button" size="md" className="w-full rounded-full" disabled={answer.isPending || !note.trim()} onClick={() => answer.mutate()}>
        {t("dns.wasThere")}
      </Button>
    </div>
  );
}

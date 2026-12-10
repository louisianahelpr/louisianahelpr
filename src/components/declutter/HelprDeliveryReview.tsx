/**
 * DEC-207 (Declutter deep audit 12-03, small call S9: "Delivery Helprs can be reviewed after 'I got it'"). The buyer
 * rates the delivery Helpr on the done delivery card, beside the tip. Who may rate, when (under 14 days after the
 * delivery was confirmed), once, and never across a block are all decided in SQL (helpr_task_review_open,
 * helpr_task_leave_review, 20261210130000); this card only shows what the server allows.
 *
 * Right after this buyer's "I got it" (markHelprReviewPrompt) the stars are already open; any later visit shows the
 * quiet "Rate <name>'s delivery" button instead. The rating joins the Helpr's one star rating 14 days after the
 * delivery (the Declutter review's blind rule), so the sent line says so.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StarRow } from "@/components/reviewPanel/StarRow";
import { fetchHelprReviewOpen, leaveHelprReview } from "@/lib/helprTasks/api";
import { clearHelprReviewPrompt, helprReviewPromptWaiting } from "@/lib/declutter/reviewPrompt";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclDeliver";
import "@/lib/i18n/enDeclReview";

export function HelprDeliveryReview({ taskId, helprFirstName }: { taskId: string; helprFirstName: string | null }) {
  useLanguage();
  const qc = useQueryClient();
  const reviewOpen = useQuery({ queryKey: ["helpr-tasks", "review-open", taskId], queryFn: () => fetchHelprReviewOpen(taskId) });
  const [expanded, setExpanded] = useState(() => helprReviewPromptWaiting(taskId));
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const who = helprFirstName ?? t("ddw.tip.yourHelprLow");
  useEffect(() => { if (expanded || sent) clearHelprReviewPrompt(taskId); }, [expanded, sent, taskId]);
  const send = useMutation({
    mutationFn: () => leaveHelprReview(taskId, stars, comment.trim() || null),
    onSuccess: () => {
      setSent(true);
      toast(t("ddw.hr.thanks", { who }));
      void qc.invalidateQueries({ queryKey: ["helpr-tasks", "review-open", taskId] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (sent) return <p className="border-t border-border pt-3 text-ds-13 text-muted-foreground" data-helpr-review-sent="">{t("ddw.hr.shows", { who })}</p>;
  // Not this buyer's to rate (or already rated, or the 14 days ran out): nothing. A failed read hides it too; the
  // tip panel beside it carries the delivery's own error state.
  if (reviewOpen.data !== true) return null;
  if (!expanded) {
    return (
      <div className="border-t border-border pt-3">
        <Button type="button" variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => setExpanded(true)} data-helpr-review-open="">
          {t("ddw.hr.open", { who })}
        </Button>
      </div>
    );
  }
  const sendIt = () => {
    if (stars === 0) { toast(t("dcr.tapFirst")); return; }
    send.mutate();
  };
  return (
    <section className="space-y-3 border-t border-border pt-3" aria-label={t("ddw.hr.q", { who })} data-helpr-review="">
      <h3 className="text-ds-15 font-semibold">{t("ddw.hr.q", { who })}</h3>
      <StarRow value={stars} onChange={setStars} label={t("dcr.stars")} />
      <p className="text-ds-13 text-muted-foreground" aria-live="polite">
        {stars === 0 ? t("dcr.tapStar") : t(`dcr.star.${stars}` as MsgKey)}
      </p>
      <label className="block space-y-1">
        <span className="text-ds-13 font-medium">{t("ddw.hr.noteLabel")}</span>
        <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} placeholder={t("ddw.hr.note")} />
      </label>
      <Button type="button" size="sm" className="w-full sm:w-auto" disabled={send.isPending} onClick={sendIt}>
        {send.isPending ? t("ddw.hr.sending") : t("ddw.hr.send")}
      </Button>
    </section>
  );
}

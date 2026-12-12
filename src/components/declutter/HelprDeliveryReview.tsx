/**
 * DEC-207 (Declutter deep audit 12-03, small call S9: "Delivery Helprs can be reviewed after 'I got it'"). The buyer
 * rates the delivery Helpr on the done delivery card, beside the tip. Who may rate, when (under 14 days after the
 * delivery was confirmed), once, and never across a block are all decided in SQL (helpr_task_review_open,
 * helpr_task_leave_review, 20261210130000); this card only shows what the server allows.
 *
 * Right after this buyer's "I got it" (markHelprReviewPrompt) the stars are already open; any later visit shows the
 * quiet "Rate <name>'s delivery" button instead. The rating joins the Helpr's one star rating 14 days after the
 * delivery (the Declutter review's blind rule), so the sent line says so.
 *
 * Stars only (Q4-11 review): no screen reads a written note yet (no profile list, no admin read or report flow), so the
 * card asks for none rather than taking words nobody sees.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StarRow } from "@/components/reviewPanel/StarRow";
import { fetchHelprReviewOpen, leaveHelprReview } from "@/lib/helprTasks/api";
import { clearHelprReviewPrompt, helprReviewPromptWaiting } from "@/lib/declutter/reviewPrompt";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import { DeliveryTipPanel } from "./DeliveryTipPanel";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclDeliver";
import "@/lib/i18n/enDeclReview";

/** The rating window and the blind period both end 14 days after "I got it" (helpr_task_review_open, 20261211020000). */
const REVIEW_DAYS = 14;

/** "Dec 25": the day a rating closes and shows in the Helpr's stars, in the reader's language; null without a confirm time. */
export function reviewCloseDay(confirmedAt: string | null | undefined): string | null {
  const at = confirmedAt ? new Date(confirmedAt).getTime() : NaN;
  if (!Number.isFinite(at)) return null;
  return new Date(at + REVIEW_DAYS * 86_400_000).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", {
    timeZone: "America/Chicago", month: "short", day: "numeric",
  });
}

/**
 * FTUD-347: after "I got it" the buyer gets ONE card: the stars, then an optional tip, instead of a rating card and a
 * separate tip card. Hidden (:empty) when neither has anything to show.
 */
export function HelprThanksCard({ taskId, helprFirstName, confirmedAt }: { taskId: string; helprFirstName: string | null; confirmedAt: string | null }) {
  return (
    <section className="space-y-4 border-t border-border pt-3 empty:hidden" data-helpr-thanks="">
      <HelprDeliveryReview taskId={taskId} helprFirstName={helprFirstName} confirmedAt={confirmedAt} bare />
      <DeliveryTipPanel taskId={taskId} helprFirstName={helprFirstName} bare />
    </section>
  );
}

export function HelprDeliveryReview({ taskId, helprFirstName, confirmedAt = null, bare = false }: { taskId: string; helprFirstName: string | null; confirmedAt?: string | null; bare?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const reviewOpen = useQuery({ queryKey: ["helpr-tasks", "review-open", taskId], queryFn: () => fetchHelprReviewOpen(taskId) });
  const [expanded, setExpanded] = useState(() => helprReviewPromptWaiting(taskId));
  const [stars, setStars] = useState(0);
  const [sent, setSent] = useState(false);
  const who = helprFirstName ?? t("ddw.tip.yourHelprLow");
  useEffect(() => { if (expanded || sent) clearHelprReviewPrompt(taskId); }, [expanded, sent, taskId]);
  const send = useMutation({
    mutationFn: () => leaveHelprReview(taskId, stars),
    onSuccess: () => {
      setSent(true);
      toast(t("ddw.hr.thanks", { who }));
      void qc.invalidateQueries({ queryKey: ["helpr-tasks", "review-open", taskId] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const edge = bare ? "" : "border-t border-border pt-3";
  const closeDay = reviewCloseDay(confirmedAt);
  if (sent) {
    return (
      <p className={`${edge} text-ds-13 text-muted-foreground`} data-helpr-review-sent="">
        {closeDay ? t("ddw.hr.showsOn", { who, day: closeDay }) : t("ddw.hr.shows", { who })}
      </p>
    );
  }
  // Not this buyer's to rate (or already rated, or the 14 days ran out): nothing. A failed read hides it too; the
  // tip panel beside it carries the delivery's own error state.
  if (reviewOpen.data !== true) return null;
  if (!expanded) {
    return (
      <div className={edge}>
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
    <section className={`space-y-3 ${edge}`} aria-label={t("ddw.hr.q", { who })} data-helpr-review="">
      <div className="space-y-1">
        <h3 className="text-ds-15 font-semibold">{t("ddw.hr.q", { who })}</h3>
        {closeDay && <p className="text-ds-13 text-muted-foreground" data-helpr-review-until="">{t("ddw.hr.until", { day: closeDay })}</p>}
      </div>
      <StarRow value={stars} onChange={setStars} label={t("dcr.stars")} />
      <p className="text-ds-13 text-muted-foreground" aria-live="polite">
        {stars === 0 ? t("dcr.tapStar") : t(`dcr.star.${stars}` as MsgKey)}
      </p>
      <Button type="button" size="sm" className="w-full sm:w-auto" disabled={send.isPending} onClick={sendIt}>
        {send.isPending ? t("ddw.hr.sending") : t("ddw.hr.send")}
      </Button>
    </section>
  );
}

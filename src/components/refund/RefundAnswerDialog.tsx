import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHero, DialogFooter, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { RadioCardList, type RadioCardOption } from "@/components/ui/RadioCardList";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { queryKeys } from "@/lib/queryKeys";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import {
  answerRefundRequest,
  canOfferToFinish,
  earliestComeBackDate,
  latestComeBackDate,
  refundDollars,
  refundRushBackCents,
  refundTakeHomeDollars,
  type RefundAnswer,
  type RefundJob,
  type RefundRequest,
} from "@/lib/refundRequests";
import { RefundJobSummary, answerByLabel, firstNameOf, moneyInWords, withMoney } from "./refundParts";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

const DATE_TIME_FIELD =
  "block w-full min-w-0 appearance-none min-h-[44px] rounded-[14px] border border-border px-3 py-2.5 bg-background text-left [&::-webkit-date-and-time-value]:text-left";

/**
 * Board 141, Helpr side: "Refund request". Agree (the money moves on its own:
 * the refund back to how they paid, the rest to you after your fee), Come back
 * and finish (offered only where the existing date/time request can be sent:
 * a booked job not started yet), or I don't agree (Helpr decides). The
 * take-home shown is the split's own arithmetic
 * (src/test/refundRequestTakeHome.test.ts).
 */
export function RefundAnswerDialog({
  open,
  onOpenChange,
  job,
  request,
  posterName,
  feeFallbackPercent,
  userId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  job: RefundJob & { title: string };
  request: RefundRequest;
  /** The person who posted it, "First L.". */
  posterName: string;
  /** The Helpr's own fee rate when the job has no stamp (their tier). */
  feeFallbackPercent: number;
  userId: string;
}) {
  const queryClient = useQueryClient();
  const [answer, setAnswer] = useState<"" | RefundAnswer>("");
  useLanguage();
  const [date, setDate] = useState(job.date_needed ?? "");
  const [time, setTime] = useState((job.start_time ?? "").slice(0, 5));
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  const first = firstNameOf(posterName);
  // JWO-11 (12-28): cents, so Money prints both decimals ("$71.30"); the raw number read "$71.3".
  const takeHomeCents = Math.round(refundTakeHomeDollars(job, request, feeFallbackPercent) * 100);
  // Owner 2026-10-21: an agreed part also returns the same share of the rush fee.
  const rushBack = refundRushBackCents(job, request);
  const finishOffered = canOfferToFinish(job);
  const latestDate = latestComeBackDate();
  const earliestDate = earliestComeBackDate();
  const finishReady =
    answer !== "finish" ||
    (!!date && date >= earliestDate && date <= latestDate && !(date === job.date_needed && time === (job.start_time ?? "").slice(0, 5)));

  const options: RadioCardOption[] = [
    {
      value: "agree",
      label: moneyInWords(wordInLang("jw.refund.agree", "Agree · refund {amount}", { amount: refundDollars(request.amount_cents + rushBack) })),
      sub: request.refund_scope === "all"
        ? wordInLang("jw.refund.agreeAll", "All of it goes back. You're paid nothing for this job.")
        : rushBack > 0
          ? moneyInWords(wordInLang("jw.refund.agreeRush", "That is {price} of the price and {rush} of the rush fee. You take home the rest: {home}", { price: refundDollars(request.amount_cents), rush: refundDollars(rushBack), home: refundDollars(takeHomeCents) }))
          : moneyInWords(wordInLang("jw.refund.agreePart", "You take home the rest: {home}", { home: refundDollars(takeHomeCents) })),
    },
    ...(finishOffered
      ? [{ value: "finish", label: wordInLang("jw.refund.finish", "Come back and finish"), sub: wordInLang("jw.refund.finishSub", "Offer a time instead of a refund") }]
      : []),
    { value: "decline", label: wordInLang("jw.refund.decline", "I don't agree"), sub: wordInLang("jw.refund.declineSub", "Our team will decide") },
  ];

  const close = () => {
    if (!sending) onOpenChange(false);
  };

  const send = async () => {
    if (sendingRef.current || !answer || !finishReady) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const status = await answerRefundRequest(request.id, answer, answer === "finish" ? { date, time: time || null } : null);
      hapticSuccess();
      toast(
        status === "agreed"
          ? // JOB-481: an All-of-it refund pays the Helpr nothing, so never "your pay on the rest".
            request.refund_scope === "all"
            ? wordInLang("jw.refund.saidAll", "Agreed. {first} gets all of it back; you're paid nothing for this job.", { first })
            : wordInLang("jw.refund.saidPart", "Agreed. {first} gets the refund and you take home your pay on the rest.", { first })
          : status === "finish_offered"
          ? wordInLang("jw.refund.saidFinish", "Sent. {first} can accept or decline the new time.", { first })
          : wordInLang("jw.refund.saidDecline", "Sent. Our team will decide."),
      );
      try {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["refund-request", request.job_id] }),
          queryClient.invalidateQueries({ queryKey: ["schedule-change", request.job_id] }),
          queryClient.invalidateQueries({ queryKey: queryKeys.activity.applied(userId) }),
        ]);
      } catch (refreshErr) {
        // The answer IS recorded; a stale card is recoverable, a false failure is not.
        report(refreshErr, { tags: { source: "RefundAnswerDialog.refresh" }, context: { jobId: request.job_id } });
      }
      onOpenChange(false);
    } catch (err) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("jw.refund.answerFailed", "Couldn’t send your answer. Check your connection and try again.")));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHero title={wordInLang("jw.refund.answerTitle", "Refund request")} />
        <div className="space-y-3.5">
          <RefundJobSummary title={job.title} who={posterName} dateNeeded={job.date_needed} priceCents={request.budget_cents} />

          <div className="rounded-[20px] border border-border bg-card px-4 py-3" data-refund-ask="">
            <p className="font-sans text-ds-14 leading-relaxed" style={{ color: "hsl(var(--ink-deep))" }}>
              {withMoney(wordInLang("jw.refund.askedFirst", "{first} asked for {amount} back: “{reason}”", { first, amount: refundDollars(request.amount_cents), reason: request.reason }), request.amount_cents)}
            </p>
          </div>

          <RadioCardList required label={wordInLang("jw.refund.yourAnswer", "Your answer")} options={options} value={answer} onChange={(v) => setAnswer(v as RefundAnswer)} />

          {answer === "finish" && (
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
              <label className="min-w-0 space-y-1 font-sans text-ds-12" style={{ color: "hsl(var(--ink-deep))" }}>
                <span className="block font-semibold">{wordInLang("jw.refund.date", "Date")}</span>
                <input type="date" value={date} min={earliestDate} max={latestDate} onChange={(e) => setDate(e.target.value)} className={`${DATE_TIME_FIELD} min-w-0`} />
              </label>
              <label className="min-w-0 space-y-1 font-sans text-ds-12" style={{ color: "hsl(var(--ink-deep))" }}>
                <span className="block font-semibold">{wordInLang("jw.refund.startTime", "Start time")}</span>
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${DATE_TIME_FIELD} min-w-0`} />
              </label>
            </div>
          )}

          <p className="font-sans text-ds-12 leading-relaxed text-muted-foreground">
            {wordInLang("jw.refund.answerByOr", "Answer by {when} or our team decides.", { when: answerByLabel(request.answer_by) })}
          </p>
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={close} disabled={sending}>{wordInLang("jw.refund.cancel", "Cancel")}</DialogSecondaryAction>
          <DialogPrimaryAction onClick={send} disabled={sending || !answer || !finishReady}>
            {sending ? wordInLang("jw.refund.sending", "Sending…") : wordInLang("jw.refund.sendAnswer", "Send answer")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { lazy, Suspense, useState, type ReactNode } from "react";
import { HandCoins } from "lucide-react";
import { useRefundsOn } from "./RefundsSwitch";
import { formatName } from "@/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import {
  comeBackWhen,
  fetchRefundDispute,
  isWaiting,
  refundAgreementHeld,
  refundClosedLine,
  refundDollars,
  refundPartTotalCents,
  refundRushBackCents,
  withdrawRefundRequest,
  type RefundJob,
} from "@/lib/refundRequests";
import { refundAnswerDue } from "@/lib/refundRequests/cardRequest";
import { queryKeys } from "@/lib/queryKeys";
import { answerByLabel, moneyInWords, rushPartsWords, useRefundRequest, withMoney } from "./refundParts";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

const RefundAnswerDialog = lazy(() => import("./RefundAnswerDialog").then((m) => ({ default: m.RefundAnswerDialog })));

/**
 * Board 141: where a job's refund request stands, on both parties' cards
 * (the person who asked, and the Helpr asked: a person, not a role). Below the
 * job's own row, like the date-change request (ScheduleChangeControl), and
 * only while there is something to say. The Helpr answers from here; the
 * poster asks from the job's action row (InProgressStep). Behind the
 * refund_requests switch (on for everyone since JOB-454).
 */
export function RefundRequestPanel({
  job,
  userId,
  otherName,
  feeFallbackPercent,
  expanded,
}: {
  job: RefundJob & { title: string };
  userId: string;
  /** The other person on the job, as stored; shown as "First L.". */
  otherName: string | null | undefined;
  /** The Helpr's own fee rate when the job has no stamp (their tier). The
   *  Helpr's card passes it; the poster's card never answers, so passes null. */
  feeFallbackPercent: number | null;
  expanded: boolean;
}) {
  const on = useRefundsOn();
  const party = job.customer_id === userId || job.helper_id === userId;
  // Nothing below runs (no read, no query cache needed) unless the switch is
  // on for this viewer and the card is open on a job with a Helpr.
  // JOB-468: folded, the Helpr asked still gets the Answer button (the card's line says what and by when), and only
  // when the job already carries an open request, so no folded card reads anything for it.
  const answerFolded = !expanded && job.helper_id === userId && !!refundAnswerDue(job);
  if (!on || !(expanded || answerFolded) || !party || !job.helper_id) return null;
  return <RefundRequestPanelOpen job={job} userId={userId} otherName={otherName} feeFallbackPercent={feeFallbackPercent} folded={!expanded} />;
}

function RefundRequestPanelOpen({
  job,
  userId,
  otherName,
  feeFallbackPercent,
  folded,
}: {
  job: RefundJob & { title: string };
  userId: string;
  otherName: string | null | undefined;
  feeFallbackPercent: number | null;
  /** The card is folded: only the Answer button (JOB-468). */
  folded: boolean;
}) {
  // Drawn again when the language or its words arrive (wordInLang below).
  useLanguage();
  const { data: request } = useRefundRequest(job.id, true);
  // JOB-472 / JOB-464: an agreed request's money is the linked dispute's: held for our team, on its way, or moved.
  const { data: dispute } = useQuery({
    queryKey: ["refund-request", job.id, "dispute", request?.dispute_id ?? null],
    enabled: !!request?.dispute_id && request.status === "agreed",
    staleTime: 30_000,
    queryFn: () => fetchRefundDispute(request!.dispute_id as string),
  });
  const [answering, setAnswering] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const queryClient = useQueryClient();
  const withdraw = async () => {
    if (!request || withdrawing) return;
    setWithdrawing(true);
    try {
      await withdrawRefundRequest(request.id);
      toast(wordInLang("jw.refund.withdrawn", "Withdrawn. Nothing changes on the payment."));
      try {
        // The list too: the card's line and tab read the open request from it (JOB-468).
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["refund-request", job.id] }),
          queryClient.invalidateQueries({ queryKey: queryKeys.activity.posted(userId) }),
        ]);
      } catch (refreshErr) {
        // The request IS withdrawn; a stale card is recoverable, a false failure is not.
        report(refreshErr, { tags: { source: "RefundRequestPanel.refresh" }, context: { jobId: job.id } });
      }
    } catch (err) {
      toast.error(userFacingError(err, wordInLang("jw.refund.withdrawFailed", "Couldn’t withdraw that. Check your connection and try again.")));
    } finally {
      setWithdrawing(false);
    }
  };
  if (!request) return null;

  const asked = request.requester_id === userId;
  const askedOfMe = request.responder_id === userId;
  const other = formatName(otherName, asked ? wordInLang("jw.refund.yourHelpr", "Your Helpr") : wordInLang("jw.refund.thePoster", "The person who posted it"));
  const settled = job.payment_status === "released" || job.payment_status === "refunded";
  const dueOpen = request.status === "open" && Date.parse(request.answer_by) > Date.now();
  // Owner 2026-10-21: an agreed part also returns the same share of the rush fee.
  const rushBack = refundRushBackCents(job, request);
  const partTotal = refundPartTotalCents(job, request);
  const comeBack = comeBackWhen(job);

  let line: ReactNode = null;
  if (askedOfMe && dueOpen) {
    line = withMoney(wordInLang("jw.refund.askedYou", "{name} asked for {amount} back: “{reason}” Answer by {when}, or our team decides.",
      { name: other, amount: refundDollars(request.amount_cents), reason: request.reason, when: answerByLabel(request.answer_by) }), request.amount_cents);
  } else if (asked && request.status === "open") {
    line = withMoney(wordInLang("jw.refund.youAsked", "You asked {name} for {amount} back. {name} has until {when} to answer, or our team decides.",
      { name: other, amount: refundDollars(request.amount_cents), when: answerByLabel(request.answer_by) }), request.amount_cents);
  } else if (request.status === "agreed" && !settled && refundAgreementHeld(dispute)) {
    // JOB-472: refund_agreements_due handed it to our team (a party is held); nothing has moved.
    line = asked
      ? wordInLang("jw.refund.heldAsked", "{name} agreed. Our team needs to finish this refund; the payment stays on hold until then.", { name: other })
      : wordInLang("jw.refund.heldMine", "You agreed. Our team needs to finish this refund; your pay for this job waits until then.");
  } else if (request.status === "agreed" && !settled) {
    // JOB-472: "goes out in the next few minutes", never "is on its way" before anything moved; and how long a card takes.
    const all = request.refund_scope === "all";
    const amount = refundDollars(partTotal);
    const parts = rushPartsWords(request.amount_cents, rushBack);
    line = asked
      ? all
        ? wordInLang("jw.refund.goingAll", "{name} agreed to refund all of it. Most of what you paid goes back to how you paid in the next few minutes (everything except the card cost). Card refunds take 5-10 business days to show. Your receipt shows the exact amount.", { name: other })
        : moneyInWords(wordInLang("jw.refund.goingPart", "{name} agreed. Your {amount} refund goes back to how you paid in the next few minutes{parts}. Card refunds take 5-10 business days to show.", { name: other, amount, parts }))
      : all
        ? wordInLang("jw.refund.gaveAll", "You agreed to refund all of it. You're paid nothing for this job.")
        : moneyInWords(wordInLang("jw.refund.gavePart", "You agreed to give back {amount}{parts}. Your pay on the rest goes out once it's settled.", { amount, parts }));
  } else if (request.status === "agreed" && settled) {
    // JOB-464: the amounts execute-dispute-split stamped, when the read has them; never a recomputation.
    const back = dispute?.execution_refund_cents ?? null;
    const kept = dispute?.execution_helper_cents ?? null;
    const amount = refundDollars(back ?? 0);
    const keptAmount = refundDollars(kept ?? 0);
    line = asked
      ? back == null
        ? wordInLang("jw.refund.sentBack", "The refund {name} agreed to has been sent back to how you paid.", { name: other })
        : moneyInWords(`${wordInLang("jw.refund.cameBack", "{amount} came back to how you paid, the refund {name} agreed to.", { amount, name: other })}${
            kept != null && kept > 0 ? ` ${wordInLang("jw.refund.helprPaidRest", "Your Helpr was paid {amount} for the rest.", { amount: keptAmount })}` : ""}`)
      : back == null
        ? wordInLang("jw.refund.settled", "The refund you agreed to is settled.")
        : moneyInWords(kept == null
          ? wordInLang("jw.refund.settledBack", "The refund you agreed to is settled: {amount} went back to them.", { amount })
          : wordInLang("jw.refund.settledKept", "The refund you agreed to is settled: {amount} went back to them, and you take home {kept}.", { amount, kept: keptAmount }));
  } else if (isWaiting(request) && request.status === "declined") {
    line = asked
      ? wordInLang("jw.refund.declinedAsked", "{name} didn't agree to the refund. Our team will decide; the payment stays on hold until then.", { name: other })
      : wordInLang("jw.refund.declinedMine", "You didn't agree to the refund. Our team will decide; the payment stays on hold until then.");
  } else if (request.status === "finish_offered" && !settled) {
    line = asked
      ? wordInLang("jw.refund.finishAsked", "{name} offered to come back and finish instead of a refund. Accept the new time on this job, or decline it and our team will decide. The payment stays on hold until then.", { name: other })
      : wordInLang("jw.refund.finishMine", "You offered to come back and finish instead of a refund. The payment stays on hold until they answer.");
  } else if (request.status === "coming_back" || (request.status === "closed" && request.closed_reason === "coming_back" && comeBack?.ahead)) {
    // JOB-486 / JOB-491: the sweep closes an accepted come-back within 10 minutes; the line stays until the new start,
    // and names the person and the time.
    const at = comeBack ? wordInLang("jw.refund.onWhen", "on {when}", { when: comeBack.label }) : wordInLang("jw.refund.newTime", "at the new time");
    line = asked
      ? wordInLang("jw.refund.comingBack", "You accepted. {name} is coming back to finish {at}.", { name: other, at })
      : otherName?.trim()
        ? wordInLang("jw.refund.comeBackName", "{name} accepted. Come back {at}, then mark the job done again.", { name: other, at })
        : wordInLang("jw.refund.comeBack", "They accepted. Come back {at}, then mark the job done again.", { at });
  } else if (request.status === "closed" && asked && refundClosedLine(request.closed_reason)) {
    // JOB-485: a request the sweep closed no longer just vanishes from the asker's card.
    line = refundClosedLine(request.closed_reason);
  }
  if (!line || (folded && !(askedOfMe && dueOpen))) return null;
  // A3-21 (audit 11-01): the shared next-step line on both sides, deadline split out, above the panel's own details.
  const named = otherName?.trim() ? other : null;
  const when = answerByLabel(request.answer_by);
  const by = wordInLang("jw.refund.by", `by ${when}`, { when });
  const step: NextStepValue | null = askedOfMe && dueOpen
    ? { who: "you", text: named ? wordInLang("jw.refund.answerName", `Answer ${named}'s refund request`, { name: named }) : wordInLang("jw.refund.answer", "Answer the refund request"), by }
    : asked && request.status === "open"
      ? { who: "them", text: wordInLang(named ? "jw.refund.waitName" : "jw.refund.waitHelpr", `Waiting on ${named ?? "your Helpr"} to answer`, { name: named ?? "" }), by }
      : null;
  // The poster can take back a request still waiting (open, or declined
  // before Helpr's decision is filed): nothing moves either way.
  const canWithdraw = asked && isWaiting(request);

  return (
    <div className="px-4 py-2 border-t border-border/20 space-y-2" data-refund-request="" onClick={(e) => e.stopPropagation()}>
      {!folded && (
        <>
          <NextStep value={step} className="!text-ds-13" />
          <p className="font-sans text-ds-12 leading-snug" style={{ color: "hsl(var(--ink-deep))" }}>
            <HandCoins className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden style={{ color: "hsl(var(--bark))" }} />
            {line}
          </p>
        </>
      )}
      {canWithdraw && (
        <button
          type="button"
          disabled={withdrawing}
          onClick={() => void withdraw()}
          // SECONDARY, as Answer below: the card's ONE primary stays the job's own move.
          className="min-h-[44px] px-4 rounded-full font-sans text-ds-13 font-semibold border border-border disabled:opacity-40"
          style={{ color: "hsl(var(--ink-deep))" }}
        >
          {withdrawing ? wordInLang("jw.refund.withdrawing", "Withdrawing…") : wordInLang("jw.refund.withdraw", "Withdraw request")}
        </button>
      )}
      {askedOfMe && dueOpen && feeFallbackPercent !== null && (
        <>
          <button
            type="button"
            onClick={() => setAnswering(true)}
            // SECONDARY, never the solid primary: this block sits under a card
            // whose ONE primary is the job's own next move (as the date-change
            // request's Accept / Decline do; src/test/offerCardHierarchy.test.tsx).
            className="min-h-[44px] px-4 rounded-full font-sans text-ds-13 font-semibold border"
            style={{ color: "hsl(var(--primary))", borderColor: "hsl(var(--primary) / 0.35)" }}
          >
            {folded ? wordInLang("jw.refund.answer", "Answer the refund request") : wordInLang("jw.refund.answerBtn", "Answer")}
          </button>
          {answering && (
            <Suspense fallback={null}>
              <RefundAnswerDialog
                open={answering}
                onOpenChange={setAnswering}
                job={job}
                request={request}
                posterName={other}
                feeFallbackPercent={feeFallbackPercent}
                userId={userId}
              />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}

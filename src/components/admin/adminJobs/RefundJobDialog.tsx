import { useId, useState } from "react";
import { formatPrice } from "@/lib/format";
import { paymentStatusLabel } from "@/lib/statusLabels";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogDestructiveAction,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { Job } from "./types";
import { isSeriesJob } from "./EndSeriesSection";
import { HelprFaultFields } from "../helprFault/HelprFaultFields";
import type { HelprFaultKind } from "../helprFault/helprFault";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { formatTimestamp } from "@/lib/format";
import { refundPlan, refundRequest, usd } from "./refundPlan";
import type { RefundQuoteState } from "./useRefundQuote";

/** Q2082 (b): the "Helpr at fault" option of the refund (always a full refund). */
export interface RefundHelprFaultState {
  on: boolean;
  helperId: string | null;
  helperName?: string | null;
  loading: boolean;
  kind: HelprFaultKind;
  note: string;
  onToggle: (on: boolean) => void;
  onKindChange: (kind: HelprFaultKind) => void;
  onNoteChange: (note: string) => void;
}

interface RefundJobDialogProps {
  open: boolean;
  detailJob: Job | null;
  refundReason: string;
  refundAmount: string;
  refunding: boolean;
  /** A pending or paid payout_transfers row exists (the server's own test). undefined = unknown. */
  payoutMoved?: boolean;
  /** What can still go back and what already did (create-payment admin_refund_quote). */
  refundQuote: RefundQuoteState;
  onOpenChange: (open: boolean) => void;
  onReasonChange: (value: string) => void;
  onAmountChange: (value: string) => void;
  onCancel: () => void;
  /** What to ask create-payment for (null = a Helpr-at-fault refund, always everything), and its amount in cents. */
  onConfirm: (request: Record<string, unknown> | null, cents: number | null) => void;
  helprFault?: RefundHelprFaultState;
}

export const RefundJobDialog = ({
  open,
  detailJob,
  refundReason,
  refundAmount,
  refunding,
  payoutMoved,
  refundQuote,
  onOpenChange,
  onReasonChange,
  onAmountChange,
  onCancel,
  onConfirm,
  helprFault,
}: RefundJobDialogProps) => {
  const ids = useId();
  // create-payment refuses a FULL refund once a pending or paid
  // payout_transfers row exists; only a partial goodwill refund is allowed.
  // So such a job needs an amount before the refund can be issued. The
  // ledger answer wins; payment_status is only the fallback while unknown.
  const paidOut = payoutMoved ?? detailJob?.payment_status === "released";
  const faultOn = !!helprFault?.on && !paidOut;
  const { quote } = refundQuote;
  const plan = refundPlan(refundAmount, quote, paidOut);
  // "Send the same amount again" is ticked for one amount on top of one total: a newer refund, or another amount, unticks it.
  const againKey = plan.kind === "part" && plan.repeats ? `${plan.cents}+${quote?.alreadyRefundedCents}` : null;
  const [againFor, setAgainFor] = useState<string | null>(null);
  const again = againKey !== null && againFor === againKey;
  const needsAmount = !faultOn && (plan.kind === "none" || (againKey !== null && !again));
  // A Helpr-at-fault refund needs the Helpr and a note before it can be sent.
  const faultIncomplete = faultOn && (!helprFault?.helperId || !helprFault.note.trim());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHero
          title="Refund poster"
        />
        <div className="space-y-3">
          <DialogBody>
            <p>
              Leave the amount empty to send back everything that is left. That
              closes the job and tells both people. Type a smaller amount to
              send back part of it and keep the job going. The card fee Stripe
              charged can&apos;t be returned.
            </p>
          </DialogBody>
          {detailJob && (
            <div className="rounded-ds-sm bg-secondary/30 p-3 space-y-1">
              <p className="text-ds-11 text-muted-foreground">Refunding</p>
              <p className="text-ds-13 font-medium text-foreground">{detailJob.title}</p>
              <p className="text-ds-11 text-muted-foreground">
                ${detailJob.budget != null ? formatPrice(detailJob.budget) : "—"} · {paymentStatusLabel(detailJob.payment_status)}
                {detailJob.helper_id && " · Helpr assigned"}
              </p>
            </div>
          )}
          {helprFault && !paidOut && (
            <div className="rounded-ds-sm border border-border p-3 space-y-2">
              <label className="flex min-h-11 items-center gap-2 text-ds-13 font-medium text-foreground">
                <input
                  type="checkbox"
                  className="h-[18px] w-[18px] min-h-0 min-w-0 shrink-0"
                  style={{ accentColor: "hsl(var(--primary))" }}
                  aria-label="Helpr at fault"
                  checked={helprFault.on}
                  onChange={(e) => helprFault.onToggle(e.target.checked)}
                />
                Helpr at fault (no-show or backout): full refund
              </label>
              {helprFault.on && (
                <HelprFaultFields
                  helperId={helprFault.helperId}
                  helperName={helprFault.helperName}
                  loading={helprFault.loading}
                  kind={helprFault.kind}
                  note={helprFault.note}
                  onKindChange={helprFault.onKindChange}
                  onNoteChange={helprFault.onNoteChange}
                />
              )}
            </div>
          )}
          {!faultOn && (
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-amount`}>
              Refund amount <span className="text-muted-foreground font-normal">{paidOut ? "(the Helpr was paid, so only part of it)" : "(empty = everything)"}</span>
            </Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ds-13 text-muted-foreground pointer-events-none">$</span>
              {/* Text, not type="number": a number box hands back "" for a typo, which read as "everything" (ADM-01). */}
              <Input
                id={`${ids}-amount`}
                aria-label="Refund amount"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={plan.kind === "none" && !!plan.why}
                aria-describedby={`${ids}-says`}
                value={refundAmount}
                onChange={(e) => onAmountChange(e.target.value)}
                className="w-full pl-7"
              />
            </div>
            <p id={`${ids}-says`} role="status" className={`text-ds-13 ${plan.kind === "none" && plan.why ? "text-destructive-ink" : "text-foreground"}`} data-testid="refund-says">
              {refundQuote.error ? refundQuote.error
                : !quote ? "Checking what can be refunded…"
                  : plan.kind === "none" ? plan.why ?? `You can send back less than ${usd(quote.refundableCents)}.`
                    : plan.kind === "part" ? `${usd(plan.cents)} goes back to the poster. The job stays as it is.`
                      : plan.cents === 0 ? "Nothing is left to send back. This only closes the job."
                        : `All that is left, ${usd(plan.cents)}, goes back to the poster and the job is closed.`}
            </p>
            {refundQuote.error && <InlineTextButton onClick={refundQuote.reload}>Try again</InlineTextButton>}
            {quote && quote.refunds.length > 0 && (
              <div className="rounded-ds-sm bg-secondary/30 p-3" data-testid="refund-already">
                <p className="text-ds-11 text-muted-foreground">Already refunded on this job: {usd(quote.alreadyRefundedCents)}</p>
                <ul>
                  {quote.refunds.map((r, i) => (
                    <li key={i} className="text-ds-13 text-foreground">{usd(r.amountCents)}{r.at ? ` on ${formatTimestamp(r.at)}` : ""}</li>
                  ))}
                </ul>
              </div>
            )}
            {againKey !== null && plan.kind === "part" && (
              <Label htmlFor={`${ids}-again`} className="flex min-h-11 items-center gap-2">
                <Checkbox id={`${ids}-again`} checked={again} onCheckedChange={(v) => setAgainFor(v === true ? againKey : null)} />
                Yes, send another {usd(plan.cents)} on top of that
              </Label>
            )}
          </div>
          )}
          <Textarea
            aria-label="Refund reason (optional)"
            placeholder="Reason (optional, included in customer notification and audit log)"
            value={refundReason}
            onChange={(e) => onReasonChange(e.target.value)}
            rows={3}
          />
          {/* 12-27: a finished first visit stays completed, so its series is still live; only a visit not done yet is
              cancelled, and a cancelled first visit ends the series (charge-recurring-visits skips it). */}
          {!paidOut && detailJob && isSeriesJob(detailJob) && (
            <p className="rounded-ds-sm bg-secondary/30 p-3 text-ds-11 text-foreground" data-testid="refund-series-note">
              {detailJob.parent_job_id || detailJob.status === "completed"
                ? "This is one visit of a repeating job. Only this visit is refunded: later visits still get booked and charged. To stop them, end the recurring series on the job's page here."
                : "This is the first visit of a repeating job. A full refund cancels it and ends the series."}
            </p>
          )}
          {/* JOB-565: approved, payout not sent yet. A full refund stops it. */}
          {!paidOut && detailJob?.payment_status === "payout_pending" && (
            <p className="rounded-ds-sm bg-secondary/30 p-3 text-ds-11 text-foreground" data-testid="refund-payout-pending">
              Payout not sent yet. A full refund cancels it.
            </p>
          )}
          {paidOut && (
            <div className="rounded-ds-sm bg-destructive/5 border border-destructive/20 p-3">
              <p className="text-ds-11 text-[hsl(var(--destructive-ink))] font-medium mb-1">⚠️ Money already paid out</p>
              <p className="text-ds-11 text-foreground">
                This payment has already been transferred to the Helpr, so
                only a partial refund can be issued. The platform absorbs it
                unless you separately reverse the transfer in Stripe.
              </p>
            </div>
          )}
        </div>
        {/* `ghost` — a secondary sitting beside a primary is bare text in every
            other dialog footer in the app; `outline` is reserved for a footer
            whose only control is the dismiss. `gap-2` restated DialogFooter's
            own gap. */}
        <DialogFooter>
          <DialogSecondaryAction onClick={onCancel}>
            Cancel
          </DialogSecondaryAction>
          <DialogDestructiveAction
            onClick={() => onConfirm(faultOn ? null : refundRequest(plan, quote, again), faultOn || plan.kind === "none" ? null : plan.cents)}
            disabled={refunding || needsAmount || faultIncomplete}
          >
            {refunding ? "Refunding…" : faultOn ? "Refund (Helpr at fault)" : plan.kind === "part" ? `Refund ${usd(plan.cents)}` : plan.kind === "all" ? (plan.cents === 0 ? "Close the job" : `Refund all ${usd(plan.cents)}`) : "Refund"}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

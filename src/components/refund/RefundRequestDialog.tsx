import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHero, DialogFooter, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { queryKeys } from "@/lib/queryKeys";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { fetchRefundPartLimit, openRefundRequest, refundDollars, refundRushBackCents, type RefundScope } from "@/lib/refundRequests";
import { Money, RefundJobSummary, firstNameOf } from "./refundParts";

/** The shortest "what happened" the server takes (refund_request_needs_reason). */
const REASON_MIN = 15;

/**
 * Board 141, poster side: "Ask for a refund". Part of it (an amount, at least
 * $1 and no more than the payment can give back, MOQ-05) or all of it, and what happened. The server
 * checks the amount against the job's own price and uses the whole price for
 * All of it; nothing moves until the Helpr agrees.
 */
export function RefundRequestDialog({
  open,
  onOpenChange,
  job,
  helperName,
  userId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** urgent_fee: the rush fee, whose same share a part refund also returns (owner 2026-10-21). */
  job: { id: string; title: string; budget: number | null; urgent_fee?: number | null; date_needed?: string | null };
  /** The Helpr, "First L.". */
  helperName: string;
  userId: string;
}) {
  const queryClient = useQueryClient();
  useLanguage(); // redraws when the member's language arrives or changes
  const [scope, setScope] = useState<"" | RefundScope>("");
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [reason, setReason] = useState("");
  const [reasonFlagged, setReasonFlagged] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  const priceCents = Math.round((job.budget ?? 0) * 100);
  const amountCents = scope === "all" ? priceCents : Math.round((amount ?? 0) * 100);
  // MOQ-05: what the payment could never give back (the card cost, or any part on a gift card job) is refused here,
  // before the Helpr is asked and agrees to it. A read still out, failed or missing leaves it to the server's same check.
  const limitQ = useQuery({ queryKey: ["refund-part-limit", job.id], queryFn: () => fetchRefundPartLimit(job.id), enabled: open });
  const limit = limitQ.data ?? null;
  const mostCents = limit ? Math.min(limit.mostCents, priceCents - 1) : priceCents - 1;
  // Nothing can go back in part: a gift card job, or one with a refund on it already (the split settles neither).
  const nonePart = !!limit && (limit.giftCard || limit.mostCents < 100);
  const partOk = !nonePart && amountCents >= 100 && amountCents <= mostCents;
  const amountOk = scope === "all" || (scope === "part" && partOk);
  const reasonOk = reason.trim().length >= REASON_MIN;
  // Owner 2026-10-21: a part refund also returns the same share of the rush fee.
  const rushBackCents = scope === "part" && amountOk ? refundRushBackCents(job, { amount_cents: amountCents, budget_cents: priceCents }) : 0;
  const first = firstNameOf(helperName);

  const close = () => {
    if (!sending) onOpenChange(false);
  };

  const send = async () => {
    if (sendingRef.current || !scope || !amountOk || !reasonOk) return;
    sendingRef.current = true;
    setSending(true);
    try {
      // For All of it the library sends no amount at all (the server uses the price).
      await openRefundRequest(job.id, scope, amountCents, reason.trim());
      hapticSuccess();
      toast(wordInLang("jw.refund.sent", `Sent to ${first}. Nothing moves unless they agree.`, { first }));
      // The card's state is the request itself; the job lists may show it too.
      try {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["refund-request", job.id] }),
          queryClient.invalidateQueries({ queryKey: queryKeys.activity.posted(userId) }),
        ]);
      } catch (refreshErr) {
        // The request IS sent; a stale card is recoverable, a false failure is not.
        report(refreshErr, { tags: { source: "RefundRequestDialog.refresh" }, context: { jobId: job.id } });
      }
      onOpenChange(false);
    } catch (err) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("jw.refund.sendFailed", "Couldn’t send that. Check your connection and try again.")));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHero title={wordInLang("jw.refund.title", "Ask for a refund")} />
        <div className="space-y-3.5">
          <RefundJobSummary title={job.title} who={helperName} dateNeeded={job.date_needed} priceCents={priceCents} />

          <RadioCardList
            required
            label={wordInLang("jw.refund.howMuch", "How much do you want back?")}
            options={[
              { value: "part", label: wordInLang("jw.refund.part", "Part of it"), sub: wordInLang("jw.refund.partSub", "The job is partly done") },
              { value: "all", label: wordInLang("jw.refund.all", "All of it"), sub: wordInLang("jw.refund.allSub", "They didn't do the job") },
            ]}
            value={scope}
            onChange={(v) => setScope(v as RefundScope)}
          />

          {scope === "part" && limit?.giftCard && (
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--ink-deep))" }} data-refund-gift-card="">
              {wordInLang("jw.refund.partGift", "A gift card helped pay for this job, so a part refund has to go through our team. Pick All of it, or use Dispute on the job card.")}
            </p>
          )}
          {scope === "part" && nonePart && !limit?.giftCard && (
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--ink-deep))" }} data-refund-none-left="">
              {wordInLang("jw.refund.partNone", "Some of this payment already went back to you, so a part refund has to go through our team. Use Dispute on the job card.")}
            </p>
          )}
          {scope === "part" && !nonePart && (
            <div className="space-y-1.5">
              <Label htmlFor="refund-amount" className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
                {wordInLang("jw.refund.howMuchBack", "How much back?")}
              </Label>
              <div className="flex items-center gap-2">
                <CurrencyInput
                  id="refund-amount"
                  value={amount}
                  onChange={setAmount}
                  min={1}
                  placeholder={wordInLang("jw.refund.amountEg", "e.g. 20.00")}
                  aria-describedby="refund-amount-of"
                  className="max-w-[10rem] rounded-[14px] font-semibold text-[hsl(var(--burnt-sienna))]"
                />
                <span id="refund-amount-of" className="font-sans text-ds-14 text-muted-foreground">
                  {wordInLang("jw.refund.of", "of")} <Money cents={priceCents} />
                </span>
              </div>
              {limit ? (
                <p data-refund-most="" className="font-sans text-ds-12" style={{ color: amountCents > mostCents ? "hsl(var(--alert-ink))" : "hsl(var(--muted-foreground))" }}>
                  {limit.coversCard
                    ? wordInLang("jw.refund.partMostCard", "The most you can ask for in part is {amount}. The rest has to cover the card cost. For more than that, pick All of it.", { amount: refundDollars(mostCents) })
                    : wordInLang("jw.refund.partMost", "The most you can ask for in part is {amount}. For more than that, pick All of it.", { amount: refundDollars(mostCents) })}
                </p>
              ) : amount !== undefined && !amountOk && (
                <p className="font-sans text-ds-12" style={{ color: "hsl(var(--alert-ink))" }}>
                  {wordInLang("jw.refund.partRange", "Ask for at least $1 and less than {amount}, or pick All of it.", { amount: refundDollars(priceCents) })}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="refund-reason" className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
              {wordInLang("jw.refund.what", "What happened")}
            </Label>
            <Textarea
              id="refund-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => { if (reason.trim().length > 0) setReasonFlagged(true); }}
              placeholder={wordInLang("jw.refund.whatEg", "e.g. Two shelves are still missing their back panel.")}
              rows={3}
              maxLength={1000}
              aria-required="true"
              aria-describedby="refund-reason-hint"
              className="rounded-[14px] bg-card border-border font-sans text-ds-14 leading-relaxed"
            />
            {!reasonOk && reasonFlagged && (
              <p id="refund-reason-hint" className="font-sans text-ds-12" style={{ color: "hsl(var(--alert-ink))" }}>
                {wordInLang("jw.refund.whatShort", "Tell them what happened in a sentence or two.")}
              </p>
            )}
          </div>

          <p className="font-sans text-ds-12 leading-relaxed text-muted-foreground">
            {wordInLang("jw.refund.can", `${first} can agree, offer to come back and finish, or say no and let our team decide.`, { name: first })}{" "}
            {scope === "all"
              ? // JOB-482: say what "most" keeps (refundAmount.ts: the card cost; the one-time setup fee is retired, Q2895).
                wordInLang("jw.refund.ifAll", `If ${first} agrees, most of what you paid goes back to how you paid: everything except the card cost. Your receipt shows the exact amount.`, { name: first })
              : scope === "part" && nonePart
                ? null // Nothing in part can be sent from here, so no amount is promised back.
                : rushBackCents > 0
                  ? wordInLang("jw.refund.ifRush", `If ${first} agrees, the amount you ask for goes back to how you paid, with the same share of the rush fee ({rush}): {total} in all.`, { name: first, rush: refundDollars(rushBackCents), total: refundDollars(amountCents + rushBackCents) })
                  : wordInLang("jw.refund.ifPart", `If ${first} agrees, exactly the amount you ask for goes back to how you paid.`, { name: first })}
          </p>
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={close} disabled={sending}>{wordInLang("jw.refund.cancel", "Cancel")}</DialogSecondaryAction>
          <DialogPrimaryAction onClick={send} disabled={sending || !scope || !amountOk || !reasonOk}>
            {sending ? wordInLang("jw.refund.sending", "Sending…") : wordInLang("jw.refund.send", `Send to ${first}`, { name: first })}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

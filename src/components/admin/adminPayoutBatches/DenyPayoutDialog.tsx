import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog, DialogContent, DialogHero, DialogBody, DialogFooter, DialogSecondaryAction, DialogDestructiveAction,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { NESTED_EMPTY_SURFACE } from "@/components/admin/adminEmptyState";
import { formatPriceExact } from "@/lib/format";
import { requireBiometric } from "@/lib/biometricGate";
import { confirmConsequential } from "@/lib/toastPolicy";
import { loadDeniedJobs, refundDeniedJob } from "./denyRefunds";

/**
 * JOB-576: Deny in two steps. First the reason (the Helpr reads it), then the exact jobs whose customers get their money
 * back. Nothing is written before the second step. A refund that fails stays listed with Try Again, and the denial is
 * recorded once: recording it again would send the Helpr the same notice twice.
 */
export function DenyPayoutDialog({ helperId, alreadyDenied, denyHold, onRefunded, onClose }: {
  helperId: string;
  alreadyDenied: boolean;
  denyHold: (helperId: string, reason: string) => Promise<boolean>;
  onRefunded: () => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [denied, setDenied] = useState(alreadyDenied);
  const [step, setStep] = useState<"reason" | "confirm">(alreadyDenied ? "confirm" : "reason");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<Record<string, string>>({});
  // Read once when the dialog opens, so the jobs refunded are exactly the jobs shown.
  const { data: jobs, isError, refetch } = useQuery({
    queryKey: ["admin", "deny-payout-jobs", helperId],
    queryFn: () => loadDeniedJobs(helperId),
    meta: { persist: false },
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const left = (jobs ?? []).filter((j) => !j.crew && !done.has(j.id));
  const byHand = (jobs ?? []).filter((j) => j.crew);
  const hasFailures = Object.keys(failed).length > 0;

  const run = async () => {
    if (busy || !jobs) return;
    setBusy(true);
    try {
      if (left.length > 0) {
        const ok = await requireBiometric("Confirm this refund");
        if (!ok) return;
      }
      if (!denied) {
        // The hold is what stops the payout, so it is recorded before any money goes back.
        if (!(await denyHold(helperId, reason.trim()))) return;
        setDenied(true);
      }
      const problems: Record<string, string> = {};
      const finished = new Set(done);
      for (const job of left) {
        const problem = await refundDeniedJob(job.id);
        if (problem) problems[job.id] = problem;
        else finished.add(job.id);
      }
      setDone(finished);
      setFailed(problems);
      if (finished.size > done.size) onRefunded();
      if (Object.keys(problems).length > 0) return;
      if (left.length > 0) {
        confirmConsequential(left.length === 1 ? "The customer’s refund is on its way." : `Refunds for ${left.length} jobs are on their way.`);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent>
        <DialogHero title={step === "reason" ? "Deny this payout" : jobs && left.length === 0 ? !denied ? "Deny with no refund?" : byHand.length > 0 ? "Refund by hand" : "No refund to send" : "Refund the customer?"} />
        {step === "reason" ? (
          <div className="space-y-3">
            <DialogBody>
              <p>The Helpr isn't paid, and the customer gets their money back. You'll see which jobs before anything happens.</p>
              {/* FTU-1634: the deny sends this reason to the Helpr (bell + push, 20261215235305). No pre-filled reason. */}
              <p data-deny-member-reads="">The Helpr gets a notice with this reason, word for word. Write it for them.</p>
            </DialogBody>
            <Textarea aria-label="Denial reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
          </div>
        ) : isError ? (
          <ErrorState
            surfaceStyle={NESTED_EMPTY_SURFACE}
            variant="inline"
            title="Couldn't load the jobs to refund."
            body={denied ? "The denial is saved. Nothing was refunded here. Tap Try again." : "Nothing was denied or refunded. Tap Try again."}
            onRetry={() => void refetch()}
          />
        ) : !jobs ? (
          <Skeleton className="h-24 w-full rounded-ds-md" />
        ) : (
          <DialogBody>
            {left.length > 0 ? (
              <>
                <p>
                  {left.length === 1 ? "This job closes as refunded" : "These jobs close as refunded"} and the person who posted gets back
                  what they paid, less the card processing cost and any account setup fee. This can't be undone.
                </p>
                <ul className="mt-2 space-y-2" data-deny-refund-jobs="">
                  {left.map((j) => (
                    <li key={j.id} className="rounded-ds-md border border-border/60 p-3 text-ds-13">
                      <span className="flex justify-between gap-3">
                        <span className="min-w-0 break-words font-semibold text-foreground">{j.title}</span>
                        <span className="shrink-0">${formatPriceExact(j.budget)}</span>
                      </span>
                      {failed[j.id] && <span role="alert" className="mt-1 block text-destructive-ink">{failed[j.id]}</span>}
                    </li>
                  ))}
                </ul>
                {hasFailures && <p className="mt-2">The denial is saved. The jobs above still need their refund.</p>}
              </>
            ) : byHand.length === 0 && (
              <p>
                No job payment is waiting for this person, so nobody is refunded here. To refund a Declutter buyer, use Sales
                waiting on a check in Admin, Declutter.
              </p>
            )}
            {byHand.length > 0 && (
              <>
                <p className="mt-2">
                  {byHand.length === 1 ? "This is a crew job. It is" : "These are crew jobs. They are"} not refunded here, because that
                  would take the other Helprs' pay too. Refund this Helpr's part from Jobs.
                </p>
                <ul className="mt-2 space-y-1" data-deny-crew="">
                  {byHand.map((j) => <li key={j.id}>{j.title}</li>)}
                </ul>
              </>
            )}
          </DialogBody>
        )}
        <DialogFooter>
          <DialogSecondaryAction onClick={onClose} disabled={busy}>{hasFailures ? "Close" : "Cancel"}</DialogSecondaryAction>
          {step === "reason" ? (
            <DialogDestructiveAction onClick={() => setStep("confirm")} disabled={!reason.trim()}>Deny Payout</DialogDestructiveAction>
          ) : (
            <DialogDestructiveAction onClick={() => void run()} disabled={busy || !jobs || isError || (denied && left.length === 0)}>
              {busy ? "Working…" : hasFailures ? "Try Again" : left.length === 0 ? "Deny Payout" : denied ? "Refund" : "Deny and Refund"}
            </DialogDestructiveAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

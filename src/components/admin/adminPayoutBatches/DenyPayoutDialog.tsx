import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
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
import { ErrorState } from "@/components/ui/ErrorState";
import { formatPriceExact } from "@/lib/format";
import { requireBiometric } from "@/lib/biometricGate";
import { confirmConsequential } from "@/lib/toastPolicy";
import { fetchDeniedJobs, refundDeniedJobs } from "./refundDeniedJobs";

const countJobs = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;

/**
 * JOB-576 (owner, 2026-12-22): "Deny" refunds the customer, after a confirm step. Step one takes the reason; step two
 * names every job whose money goes back. The denial is recorded first and nothing is refunded if that fails.
 */
export function DenyPayoutDialog({ draft, onChange, onClose, denyHold, onSettled }: {
  draft: { helperId: string; reason: string };
  onChange: (reason: string) => void;
  onClose: () => void;
  denyHold: (helperId: string, reason: string) => Promise<boolean>;
  onSettled: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: jobs, isError, refetch } = useQuery({
    queryKey: ["admin", "deny-payout-jobs", draft.helperId],
    queryFn: () => fetchDeniedJobs(draft.helperId),
    staleTime: 0,
    gcTime: 0,
  });
  const reason = draft.reason.trim();
  const goingBack = (jobs ?? []).filter((j) => !j.crew);
  const byHand = (jobs ?? []).filter((j) => j.crew);

  const denyAndRefund = async () => {
    if (!jobs || busy) return;
    if (goingBack.length > 0 && !(await requireBiometric("Confirm this refund"))) return;
    setBusy(true);
    try {
      if (!(await denyHold(draft.helperId, reason))) return;
      const { refunded, failures } = await refundDeniedJobs(jobs, reason);
      if (refunded > 0) confirmConsequential(`Refunded ${countJobs(refunded)} to the customer.`);
      if (failures.length > 0) {
        toast.error(`${countJobs(failures.length)} not refunded. Press Deny again to retry. ${failures.join(" ")}`);
      }
      onClose();
    } finally {
      setBusy(false);
      onSettled();
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent>
        <DialogHero title={confirming ? "Refund the customer?" : "Deny this payout"} />
        {!confirming ? (
          <div className="space-y-3">
            <DialogBody>
              <p>
                The Helpr is not paid, and the customer gets their money back. You see which jobs before anything is
                refunded.
              </p>
              {/* FTU-1634: the deny sends this reason to the Helpr (bell + push, 20261215235305). No pre-filled reason. */}
              <p data-deny-member-reads="">The Helpr gets a notice with this reason, word for word. Write it for them.</p>
              <p>The customer sees the same reason with their refund.</p>
            </DialogBody>
            <Textarea
              aria-label="Denial reason"
              value={draft.reason}
              onChange={(e) => onChange(e.target.value)}
              rows={3}
            />
          </div>
        ) : isError ? (
          <ErrorState title="Couldn't load the held jobs" onRetry={() => void refetch()} />
        ) : !jobs ? (
          <DialogBody><p role="status">Loading the held jobs...</p></DialogBody>
        ) : (
          <DialogBody>
            {goingBack.length > 0 && (
              <>
                <p>These jobs are cancelled and refunded. This can't be undone.</p>
                <ul data-deny-refunds="" className="space-y-1">
                  {goingBack.map((j) => <li key={j.id}>{j.title}: ${formatPriceExact(j.budget)}</li>)}
                </ul>
                <p>Each customer gets back what they paid, less any card fee we already keep on refunds.</p>
              </>
            )}
            {byHand.length > 0 && (
              <>
                <p>
                  These are crew jobs. They are not refunded here, because that would take the other Helprs' pay too.
                  Refund this Helpr's part from Jobs.
                </p>
                <ul data-deny-crew="" className="space-y-1">
                  {byHand.map((j) => <li key={j.id}>{j.title}</li>)}
                </ul>
              </>
            )}
            {jobs.length === 0 && (
              <p>No job pay is waiting on this hold, so nothing is refunded. The hold is marked denied and stays on.</p>
            )}
          </DialogBody>
        )}
        <DialogFooter>
          {confirming ? (
            <>
              <DialogSecondaryAction onClick={() => setConfirming(false)} disabled={busy}>Back</DialogSecondaryAction>
              <DialogDestructiveAction onClick={() => void denyAndRefund()} disabled={!jobs || busy}>
                {busy ? "Working..." : goingBack.length > 0 ? "Deny and Refund" : "Deny Payout"}
              </DialogDestructiveAction>
            </>
          ) : (
            <>
              <DialogSecondaryAction onClick={onClose}>Cancel</DialogSecondaryAction>
              <DialogDestructiveAction onClick={() => setConfirming(true)} disabled={!reason}>Continue</DialogDestructiveAction>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useState } from "react";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPriceExact } from "@/lib/format";
import { quickReleaseDescription } from "./quickReleaseCopy";
import { DECISION_NOTE_MAX } from "../../../../supabase/functions/_shared/disputeDecisionNotice";
import type { DisputedJob } from "./types";


export interface QuickSettle {
  job: DisputedJob;
  action: "release" | "refund";
}

/**
 * The confirm behind Quick Release and Quick Refund. FTU-1663: it asks for one line of reason, because the
 * line is saved as the decision both people read on the case; without it nothing explained the outcome.
 */
export function QuickSettleDialog({ confirm, profiles, resolving, onClose, onConfirm }: {
  confirm: QuickSettle | null;
  profiles: Record<string, string>;
  resolving: string | null;
  onClose: () => void;
  onConfirm: (job: DisputedJob, action: QuickSettle["action"], why: string) => void;
}) {
  const [why, setWhy] = useState("");
  const jobId = confirm?.job.id;
  useEffect(() => setWhy(""), [jobId, confirm?.action]);
  const release = confirm?.action === "release";
  return (
    <BrandConfirmDialog
      open={!!confirm}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={release ? "Release payment to Helpr?" : "Refund the poster?"}
      description={
        release
          // formatPriceExact, not raw interpolation: this dialog states the amount of real escrow about to
          // move, so it has to reconcile to the cent ("$1,200.40", never "$1200.4").
          ? quickReleaseDescription(confirm?.job, profiles[confirm?.job.helper_id || ""] || "the Helpr") // JOB-591: states the take-home
          : `This refunds what ${profiles[confirm?.job.customer_id || ""] || "the poster"} paid for this $${formatPriceExact(confirm?.job.budget ?? 0)} job, less the card processing fee (and a first job's one-time $2 setup fee), and closes the dispute. This moves real money and can't be undone here.`
      }
      primaryLabel={confirm && resolving === confirm.job.id ? "Working…" : (release ? "Release Payment" : "Refund Poster")}
      primaryTone="sienna"
      primaryHaptic="warning"
      primaryDisabled={!!resolving || !why.trim()}
      onPrimary={(e) => {
        e.preventDefault();
        const note = why.trim();
        if (!confirm || !note) return;
        onClose();
        onConfirm(confirm.job, confirm.action, note);
      }}
      secondaryLabel="Cancel"
    >
      <div className="space-y-1.5 text-left">
        <Label htmlFor="quick-settle-why">Why (both sides see it)</Label>
        <Input id="quick-settle-why" value={why} maxLength={DECISION_NOTE_MAX} required
          onChange={(e) => setWhy(e.target.value)}
          placeholder="Photos show the yard was finished" />
      </div>
    </BrandConfirmDialog>
  );
}

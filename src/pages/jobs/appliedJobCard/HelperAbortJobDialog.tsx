import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarX2 } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { hapticError } from "@/lib/haptics";
import { wordInLang } from "@/lib/i18n/inLang";
import { rpcErrorCode, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { queryKeys } from "@/lib/queryKeys";
import { RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";

/** What the job's own row says about work done, for the money sentence. */
export interface AbortableJob {
  id: string;
  title: string | null;
  helper_arrived_at?: string | null;
  helper_completed_at?: string | null;
  proof_before_urls?: string[] | null;
  proof_after_urls?: string[] | null;
}

/**
 * "Cancel job" once the start time has come (auto_start_due_jobs has moved the job to in_progress) and this Helpr has not
 * set off: helper_abort_job, with a reason. It was inside the Working card's ActiveJobSection only; JWO-27 (12-28) gives
 * the job page, where every reminder lands, the same dialog (FTU-0555, owner 12-22: a Helpr who never set out can still
 * back out after the start). Same words, same strike, same money as before.
 */
export function HelperAbortJobDialog({ job, open, onOpenChange, onAborted }: {
  job: AbortableJob;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAborted: (outcome: "reopened" | "disputed") => void;
}) {
  const queryClient = useQueryClient();
  const [abortReason, setAbortReason] = useState("");
  // The 5-character floor the Cancel job button waits on (the client's own); the hint under the box names it (#117).
  const abortReasonShort = abortReason.trim().length < 5;
  const [aborting, setAborting] = useState(false);

  // Same predicate the RPC uses to pick its branch, so the money sentence in
  // the dialog is the one that will actually happen. If these ever drift the
  // SERVER wins — this is copy, not control flow.
  const abortWorkStarted =
    !!job.helper_arrived_at ||
    !!job.helper_completed_at ||
    (job.proof_before_urls?.length ?? 0) > 0 ||
    (job.proof_after_urls?.length ?? 0) > 0;

  const handleAbort = async () => {
    if (aborting) return; // double-fire guard: the dialog stays open on tap
    setAborting(true);
    const { data, error } = await supabase.rpc("helper_abort_job", {
      p_job_id: job.id,
      p_reason: abortReason.trim(),
    });
    setAborting(false);
    if (error) {
      hapticError();
      report(error, { tags: { source: "ActiveJobSection.helperAbortJob" } });
      const fallback = "We couldn’t send that. Check your connection and try again.";
      const code = await rpcErrorCode("helper_abort_job", error); // waits for the words, so `copy` below has them
      const copy = rpcErrorMessage("helper_abort_job", error) ?? fallback;
      if (code === "job_already_completed" || code === "job_not_found" || code === "not_authorized") {
        // The job moved on under this card (marked complete a moment ago,
        // removed, or no longer this person's). Retrying can only fail again,
        // so close the dialog and re-read the job instead of offering one.
        onOpenChange(false);
        toast.error(copy);
        void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
        return;
      }
      if (code === "dispute_needs_description") {
        toast.error(copy);
        return; // dialog stays open with the reason, so it can be expanded
      }
      toast.error(copy, { action: { label: "Retry", onClick: () => void handleAbort() } });
      return; // dialog stays open, reason preserved, primary re-enabled
    }
    hapticError(); // a strike is never a success moment
    const result = data as { action?: string; outcome?: string } | null;
    if (result?.action === "pending_ban_review" || result?.action === "permanent_ban") {
      // Fourth strike — as of 20260829010000 a REVERSIBLE 7-day restriction
      // pending admin review, not an automatic permanent ban. Mirror the
      // decline / cancel-booking paths: hard-load so the restricted session is
      // torn down rather than left live behind the list.
      window.location.assign("/account-banned");
      return;
    }
    const outcome = result?.outcome === "disputed" ? "disputed" : "reopened";
    onAborted(outcome);
    onOpenChange(false);
    toast.warning(
      result?.action === "temp_ban"
        ? "We told the person who posted this job. Third strike: your account is suspended for 7 days."
        : result?.action === "warning"
          ? "We told the person who posted this job. Final warning. One more strike is a 7-day suspension."
          : outcome === "disputed"
            ? "We told the person who posted this job. Our team will review what you’re owed."
            // JWO-26: nobody can be hired for a start that has passed; they pick a new date first.
            : "We told the person who posted this job. They can pick a new date or get every cent back. This counts as a reliability strike.",
    );
  };

  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!aborting) onOpenChange(next); }}
      title="Cancel this job?"
      // FTU-0532: the old callout said telling us "costs exactly the same as going quiet", which read as no reason
      // to cancel here. Same shape as the pre-start dialog now: a description, the strike callout, a reason box.
      description={wordInLang("jw.cx.midJobDescription", `We tell the person who posted "${job.title}" right away.`, { title: job.title ?? "" })}
      callout={{
        icon: CalendarX2,
        text: wordInLang(
          "jw.cx.midJobCallout",
          `Cancelling now counts as a reliability strike: ${RELIABILITY_LADDER_SENTENCE}. Please cancel here instead of not showing up. The person who posted it hears right away and can find someone else.`,
          { ladder: wordInLang("jw.cx.reliabilityLadder", RELIABILITY_LADDER_SENTENCE) },
        ),
      }}
      primaryLabel={aborting ? "Sending…" : "Cancel job"}
      primaryTone="sienna"
      primaryHaptic="warning"
      primaryDisabled={aborting || abortReasonShort}
      onPrimary={(e) => { e.preventDefault(); void handleAbort(); }}
      // Area 04 #30 (11-18): "Cancel" beside "Cancel job" read as two ways to cancel; the dismiss keeps the job.
      secondaryLabel="Keep job"
    >
      <div className="space-y-2.5">
        {/* The money outcome, stated plainly, before the tap. */}
        <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood))" }}>
          {abortWorkStarted
            ? "You’ve already started, so we won’t decide who’s owed what on our own. Their payment is held safely and our team reviews it — you may still be paid for the part you did."
            // JOB-408 (owner Q6 A): this exit shows only once the job is under way, past its start, so nobody new can be
            // hired in time; helper_abort_job stamps the no-show marker and the poster gets every cent back.
            : "You never started, so the person who posted it gets every cent back, fees included, if they don't pick a new date."}
        </p>
        <label htmlFor={`abort-reason-${job.id}`} className="block text-ds-11 font-medium text-foreground">
          What happened? The person who posted this job sees this.
        </label>
        <Textarea
          id={`abort-reason-${job.id}`}
          value={abortReason}
          onChange={(e) => setAbortReason(e.target.value)}
          maxLength={1000}
          rows={3}
          disabled={aborting}
          placeholder="My van broke down and I can’t get back out there today."
          aria-describedby={abortReasonShort ? `abort-reason-hint-${job.id}` : undefined}
        />
        {/* Jobs polish #117 (12-02): "Cancel job" stayed grey until 5 characters with nothing saying why, so it
            looked broken. The hint shows while the button is off for that reason and goes once it turns on.
            Guard: src/test/helprCancelReasonHint.test.tsx. */}
        {abortReasonShort && (
          <p id={`abort-reason-hint-${job.id}`} data-abort-reason-hint="" className="font-sans text-ds-11 text-muted-foreground">
            {wordInLang("jw.cancelReasonHint", "Write a short reason to cancel.")}
          </p>
        )}
      </div>
    </BrandConfirmDialog>
  );
}

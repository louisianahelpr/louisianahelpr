import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthReady } from "@/hooks/useAuthReady";
import { report } from "@/lib/errorLogger";
import { CalendarX2 } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { hapticError } from "@/lib/haptics";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { helperCancelCallout, helperCancelToast, type HelperCancelResult } from "./helperCancelCopy";

/**
 * The hired Helpr's "Cancel this job?" confirm and its helper_cancel_booking call: one flow for the Working card's
 * Confirmed section and the job page (JOB-210), so the two can never word or handle the exit two ways.
 */
export function HelperCancelBookingDialog({ open, onOpenChange, job, onCancelled }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  job: { id: string; title: string | null; date_needed: string | null; start_time?: string | null };
  /** After a cancel that leaves the session live: the job left the Helpr's list, so the caller moves them on. */
  onCancelled: () => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  // FTU-0531: the Helpr's strikes so far, so the callout can say which strike this would be. Counted as
  // apply_job_denial_consequence counts them (job_denial rows, Elite-shield forgiveness excluded); the Helpr may read
  // their own rows. Unknown (loading or a failed read): the callout keeps the general ladder sentence.
  const { user } = useAuthReady();
  const { data: priorStrikes = null } = useQuery({
    queryKey: ["my-job-denial-strikes", user?.id ?? null],
    enabled: open && !!user?.id,
    staleTime: 60_000,
    queryFn: async (): Promise<number | null> => {
      const { count, error } = await supabase
        .from("user_violations")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user!.id)
        .eq("violation_type", "job_denial")
        .or("action_taken.is.null,action_taken.neq.forgiven_elite_shield");
      if (error) {
        report(error, { severity: "warning", tags: { source: "HelperCancelBookingDialog.strikes" } });
        return null;
      }
      return count ?? null;
    },
  });

  // The sanctioned exit (owner, 2026-08-24): cancelling a committed booking
  // reopens the job and counts a reliability strike on the shared ladder
  // (2 warnings → 7-day suspension → 7-day restriction pending admin review).
  // The dialog states that
  // BEFORE the tap — the consequence is the point, not a surprise.
  const handleCancelBooking = async () => {
    setCancelling(true);
    const { data, error } = await supabase.rpc("helper_cancel_booking", {
      p_job_id: job.id,
    });
    setCancelling(false);
    if (error) {
      hapticError();
      toast.error(
        rpcErrorMessage("helper_cancel_booking", error) ?? "We couldn't cancel this job — please try again.",
      );
      return;
    }
    hapticError(); // a strike is not a success moment
    const result = data as HelperCancelResult | null;
    const action = result?.action;
    if (action === "pending_ban_review" || action === "permanent_ban") {
      // Fourth strike. As of 20260829010000 this is `pending_ban_review` — a
      // REVERSIBLE 7-day restriction while an admin decides. Mirror the decline
      // path (useOfferHandlers): not a toast — hard-load the banned screen so
      // the restricted session is torn down rather than left live behind
      // /jobs. The retired "permanent_ban" string is still handled for the
      // window between this code shipping and the migration reaching prod.
      window.location.assign("/account-banned");
      return;
    }
    toast.warning(
      helperCancelToast(result),
    );
    onOpenChange(false);
    onCancelled();
  };

  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel this job?"
      description={`"${job.title}" reopens for other Helprs right away, and the person who posted it is told now — while there's still time to rebook.`}
      callout={{
        icon: CalendarX2,
        // The shared statement, not a hand-typed one. This callout was the
        // last ladder description in the app still writing its own, and it
        // had drifted: it threatened "a fourth is permanent" when
        // helper_cancel_booking → apply_job_denial_consequence's fourth rung
        // is `pending_ban_review` — a reversible 7-day restriction an admin
        // then decides on (20260829030000: p_permanent_requires_review =>
        // true turns the 'permanent' effect into 'review'). Threatening an
        // automatic permanent ban on the SANCTIONED exit is what pushes a
        // helper to ghost instead, which is the behaviour this exit exists to
        // replace.
        text: helperCancelCallout(job.date_needed, job.start_time, Date.now(), priorStrikes),
      }}
      primaryLabel={cancelling ? "Cancelling…" : "Cancel job"}
      primaryTone="sienna"
      primaryDisabled={cancelling}
      onPrimary={() => void handleCancelBooking()}
      // Area 04 #30 (11-18): "Cancel" beside "Cancel job" read as two ways to cancel; the dismiss keeps the job.
      secondaryLabel="Keep job"
    />
  );
}

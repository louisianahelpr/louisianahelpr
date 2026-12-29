import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarX2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { hapticError } from "@/lib/haptics";
import { report } from "@/lib/errorLogger";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { queryKeys } from "@/lib/queryKeys";
import { RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import { wordInLang } from "@/lib/i18n/inLang";
import { crewLeaveDescription } from "./crewLeaveCopy";
import { CREW_ACCEPT_COPY } from "./crewAcceptCopy";

/**
 * Leaving a crew, or turning a spot down before accepting it: one dialog and one call, for the Working card
 * (CrewMemberSection) and the job page (W-CREWOFFERPAGE: the page offered the spot with no way to say no).
 * helper_cancel_booking has a crew branch: it takes only this member off and reopens the spot; a strike only for a
 * member who had accepted (Q706).
 */
export function CrewLeaveDialog({ job, turningDown, open, onOpenChange, onLeft }: {
  job: { id: string; title: string; status: string };
  /** The spot is offered, not accepted yet. */
  turningDown: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLeft: () => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    if (busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("helper_cancel_booking", { p_job_id: job.id });
    setBusy(false);
    if (error) {
      hapticError();
      const copy = rpcErrorMessage("helper_cancel_booking", error);
      if (!copy) report(error, { tags: { source: "CrewMemberSection.cancel" } });
      toast.error(copy ?? "Couldn’t take you off this job. Try again.");
      return;
    }
    onOpenChange(false);
    const action = (data as { action?: string } | null)?.action;
    if (action === "pending_ban_review" || action === "permanent_ban") {
      window.location.assign("/account-banned");
      return;
    }
    hapticError(); // leaving a crew is not a success moment
    toast.warning(
      action === "temp_ban"
        ? "You’re off this crew. Third strike: your account is suspended for 7 days."
        : action === "warning"
          ? "You’re off this crew. Final warning: one more strike is a 7-day suspension."
          : action && action !== "none"
            ? "You’re off this crew. This counts as a reliability strike."
            : "You’re off this crew.",
    );
    await queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    onLeft();
  };
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={turningDown ? "Turn down this spot?" : "Leave this crew?"}
      description={crewLeaveDescription(job, turningDown)}
      callout={turningDown ? undefined : { icon: CalendarX2, text: `${CREW_ACCEPT_COPY.lateLeaveStrike} — ${RELIABILITY_LADDER_SENTENCE}.` }}
      primaryLabel={busy ? "Leaving…" : turningDown ? "Turn down" : "Leave crew"}
      primaryTone="sienna"
      primaryDisabled={busy}
      onPrimary={() => void leave()}
      secondaryLabel={turningDown ? "Cancel" : wordInLang("jw.crewStay", "Stay on crew")}
    />
  );
}

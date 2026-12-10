/**
 * JOB-470 (audit 12-03): the Helpr's dispute line says "tap Ask support to decide", and rpc_escalate_dispute lets
 * either party escalate, but only the poster's card had the chip. This is the Helpr's twin of the poster's
 * DisputedStep chip and confirm: same label, same title, same RPC. Out of DisputedSection (componentSizeRatchet).
 */
import { useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { confirmConsequential } from "@/lib/toastPolicy";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

/** Escalation is offered only before anyone at Helpr has it: the two pre-decision values of jobs.dispute_status. */
function helperCanEscalate(disputeStatus: string): boolean {
  return disputeStatus === "open" || disputeStatus === "helper_responded";
}

export function useHelperEscalateDispute(
  jobId: string,
  disputeStatus: string,
  onRefresh: () => void,
): { chip: ReactNode; dialog: ReactNode } {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!helperCanEscalate(disputeStatus)) return { chip: null, dialog: null };

  const escalate = async () => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("rpc_escalate_dispute", { _job_id: jobId });
      if (error) {
        report(error, { tags: { source: "DisputedSection.helperEscalate" }, context: { job_id: jobId } });
        hapticError();
        toast.error(t("jw.dispute.askSupportFailed"));
        return;
      }
      hapticSuccess();
      confirmConsequential(t("jw.dispute.askSupportSent"));
      setOpen(false);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return {
    chip: (
      <JobActionChip
        key="escalate"
        icon={AlertTriangle}
        label={t("jw.dispute.askSupport")}
        ariaLabel={t("jw.dispute.askSupportAria")}
        tone="danger"
        disabled={busy}
        onClick={() => setOpen(true)}
      />
    ),
    dialog: (
      <BrandConfirmDialog
        open={open}
        onOpenChange={(next) => { if (!busy) setOpen(next); }}
        title={t("jw.dispute.askSupportTitle")}
        description={t("jw.dispute.askSupportBody")}
        callout={{ icon: AlertTriangle, text: t("jw.dispute.askSupportCallout") }}
        primaryLabel={t("jw.dispute.askSupport")}
        primaryTone="sienna"
        primaryDisabled={busy}
        onPrimary={(e) => { e.preventDefault(); void escalate(); }}
        secondaryLabel="Cancel"
      />
    ),
  };
}

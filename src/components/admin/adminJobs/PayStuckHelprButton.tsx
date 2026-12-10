import { useRef, useState } from "react";
import { toast } from "sonner";
import { DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { functionInvokeError } from "@/lib/supabaseResult";
import { userFacingError } from "@/lib/userFacingError";
import { report } from "@/lib/errorLogger";
import { requireBiometric } from "@/lib/biometricGate";
import { formatPriceExact } from "@/lib/format";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import {
  STALLED_ESCALATE_AFTER_HOURS,
  hoursPastScheduledEnd,
} from "../../../../supabase/functions/_shared/stalledCompletion";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";
import type { Job } from "./types";

/**
 * JOB-563 (deep audit 12-03): a job on the Stuck Jobs list (in progress, past its end, NEITHER side marked it done)
 * had no admin path that paid the Helpr. Override's "Mark complete" left the money held, and the approval list needs
 * the Helpr's done. This is the one: it calls create-payment release with forPoster + stalled, which the server allows
 * while the job is escalated on the Stuck Jobs list, open or already marked reviewed (job_completion_nudges), never for an admin on the job, solo jobs
 * only, and audits as approve_for_poster_stalled. The confirm names the amount and who gets it.
 *
 * Shown only on a job the sweep would have escalated (the same rule, _shared/stalledCompletion.ts); the server
 * decides for real.
 */
export function canPayStuckHelpr(job: Job, now: Date = new Date()): boolean {
  if (job.status !== "in_progress" || job.payment_status !== "escrow") return false;
  if (!job.helper_id || job.is_group_job === true || job.has_active_dispute === true) return false;
  // JOB-288: a job the poster approved before the Helpr marked it done is filed on Stuck Jobs too (auto-release-payment).
  if (job.helper_completed_at) return false;
  const hours = hoursPastScheduledEnd(
    {
      status: job.status,
      helper_completed_at: null,
      poster_completed_at: null,
      date_needed: job.date_needed ?? null,
      start_time: job.start_time ?? null,
      estimated_hours: job.estimated_hours ?? null,
    },
    now,
  );
  return Number.isFinite(hours) && hours >= STALLED_ESCALATE_AFTER_HOURS;
}

export const PayStuckHelprButton = ({ job, helperName, onPaid }: { job: Job; helperName: string; onPaid: (jobId: string) => void }) => {
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const name = helperName || t("jp.adminPayStuck.theHelpr");
  const days = STANDARD_PAYOUT_DAYS_AFTER_APPROVAL;

  const pay = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    try {
      // Money: the same step-up as Approve for the poster. No-op on web.
      const ok = await requireBiometric("Confirm paying the Helpr for this job");
      if (!ok) return;
      const { data, error } = await supabase.functions.invoke("create-payment", {
        body: { action: "release", jobId: job.id, forPoster: true, stalled: true },
      });
      if (error) throw await functionInvokeError(error);
      const out = data as { error?: string; bothDone?: boolean } | null;
      if (out?.error) throw new Error(out.error);
      // Bare toast(): toast.success renders nothing (src/lib/toastPolicy.ts), so the pay would look dead (LEAD-TOAST2).
      toast(t("jp.adminPayStuck.done", { name, days }));
      onPaid(job.id);
    } catch (err: unknown) {
      report(err, { tags: { source: "money.adminPayStuckHelpr", action: "release", screen: "/admin" }, context: { jobId: job.id } });
      toast.error(userFacingError(err, t("jp.adminPayStuck.fail")));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return (
    <>
      <p className="w-full text-ds-13 text-muted-foreground" data-testid="admin-job-stuck-note">{t("jp.adminPayStuck.note")}</p>
      <Button variant="outline" size="sm" onClick={() => setAsking(true)} disabled={sending} className="gap-1.5">
        <DollarSign className="w-3.5 h-3.5" /> {sending ? t("jp.adminPayStuck.paying") : t("jp.adminPayStuck.button")}
      </Button>
      {asking && (
        <BrandConfirmDialog
          open={asking}
          onOpenChange={(o) => { if (!o) setAsking(false); }}
          title={t("jp.adminPayStuck.title", { name })}
          description={t("jp.adminPayStuck.body", {
            title: job.title ?? t("jp.adminPayStuck.thisJob"),
            amount: formatPriceExact(Number(job.budget ?? 0)),
            name,
            days,
          })}
          primaryLabel={t("jp.adminPayStuck.confirm", { name })}
          onPrimary={() => { setAsking(false); void pay(); }}
          secondaryLabel={t("jp.adminPayStuck.cancel")}
        />
      )}
    </>
  );
};

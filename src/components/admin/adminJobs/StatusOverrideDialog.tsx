import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { jobStatusLabel } from "@/lib/statusLabels";
import type { Job } from "./types";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import { adminCanCancelJob, adminCanReopenJob } from "./adminCancelJob";

// JOB-563: no "completed": writing it left the money in escrow and told the Helpr "Job completed!" with nothing paid.
type OverrideStatus = "open" | "cancelled";

interface StatusOverrideDialogProps {
  open: boolean;
  detailJob: Job | null;
  overrideStatus: OverrideStatus | null;
  overrideReason: string;
  overriding: boolean;
  onOpenChange: (open: boolean) => void;
  onStatusChange: (status: OverrideStatus) => void;
  onReasonChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export const StatusOverrideDialog = ({
  open,
  detailJob,
  overrideStatus,
  overrideReason,
  overriding,
  onOpenChange,
  onStatusChange,
  onReasonChange,
  onCancel,
  onConfirm,
}: StatusOverrideDialogProps) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHero
          title="Manual status override"
        />
        <div className="space-y-3">
          <DialogBody>
            <p>
              Force the job into a different status. Logged to admin_audit_log and
              both parties are notified.
              {detailJob && <> Current: <strong className="text-foreground">{jobStatusLabel(detailJob.status)}</strong>.</>}
            </p>
          </DialogBody>
          <div className="space-y-1.5">
            <p className="text-ds-11 font-semibold uppercase tracking-wide text-muted-foreground">Set status to</p>
            <div className="grid grid-cols-2 gap-2">
              {([
                { id: "open", label: "Re-open", tone: "border-primary/40 bg-primary/10 text-primary" },
                { id: "cancelled", label: "Cancel", tone: "border-destructive/40 bg-destructive/10 text-destructive-ink" },
              ] as const)
                // JOB-562: no Cancel once the money is paid or about to be (admin_cancel_job refuses it: Refund Poster).
                .filter((opt) => opt.id !== "cancelled" || (detailJob ? adminCanCancelJob(detailJob) : false))
                // JOB-563 review: no Re-open when it would leave an open job with refunded, settled or Helpr-held money.
                .filter((opt) => opt.id !== "open" || (detailJob ? adminCanReopenJob(detailJob) : false))
                .map((opt) => {
                const active = overrideStatus === opt.id;
                return (
                  <button
                    aria-pressed={active}
                    key={opt.id}
                    type="button"
                    onClick={() => onStatusChange(opt.id)}
                    className={`p-2 rounded-ds-md border text-ds-11 font-medium transition-colors ${
                      active ? opt.tone : "border-border bg-card hover:bg-secondary/30"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {/* JOB-562 review 2: Cancel goes through admin_cancel_job and the hourly sweep refunds a paid poster, so a
                second Refund Poster would race it. */}
            <p className="text-ds-10 text-muted-foreground">{t("jp.adminOverrideRefundNote")}</p>
            <p className="text-ds-10 text-muted-foreground">{t("jp.adminOverrideNoComplete")}</p>
            {detailJob && !adminCanReopenJob(detailJob) && detailJob.status !== "open" && (
              <p className="text-ds-10 text-muted-foreground" data-testid="admin-override-no-reopen">{t("jp.adminOverrideNoReopen")}</p>
            )}
          </div>
          <Textarea
            aria-label="Reason for status override"
            placeholder="Required — explain why this status is being forced."
            value={overrideReason}
            onChange={(e) => onReasonChange(e.target.value)}
            rows={3}
          />
        </div>
        {/* `ghost` — a secondary sitting beside a primary is bare text in every
            other dialog footer in the app; `outline` is reserved for a footer
            whose only control is the dismiss. `gap-2` restated DialogFooter's
            own gap. */}
        <DialogFooter>
          <DialogSecondaryAction onClick={onCancel}>
            Cancel
          </DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={onConfirm}
            disabled={overriding || !overrideReason.trim() || !overrideStatus}
          >
            {overriding ? "Updating…" : overrideStatus ? `Set to ${overrideStatus}` : t("jp.adminOverridePick")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

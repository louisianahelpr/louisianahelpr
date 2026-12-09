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
import type { Job } from "./types";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";

interface RemoveJobDialogProps {
  open: boolean;
  detailJob: Job | null;
  deleteReason: string;
  deleting: boolean;
  onOpenChange: (open: boolean) => void;
  onReasonChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export const RemoveJobDialog = ({
  open,
  detailJob,
  deleteReason,
  deleting,
  onOpenChange,
  onReasonChange,
  onCancel,
  onConfirm,
}: RemoveJobDialogProps) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHero
          title="Remove job"
        />
        <div className="space-y-3">
          <DialogBody>
            <p>
              This will cancel the job and notify the poster{detailJob?.helper_id ? " and assigned Helpr" : ""}. Please provide a reason:
            </p>
          </DialogBody>
          {/* JOB-562: what happens to the money (admin_cancel_job records no fee; the sweeps refund or let go). */}
          {detailJob?.payment_status === "escrow" && <p className="text-ds-13 text-foreground">{t("jp.adminRemoveRefund")}</p>}
          {detailJob?.payment_status === "held" && <p className="text-ds-13 text-foreground">{t("jp.adminRemoveHold")}</p>}
          <Textarea
            aria-label="Reason for cancelling job"
            placeholder="e.g. This listing violates our community guidelines…"
            value={deleteReason}
            onChange={(e) => onReasonChange(e.target.value)}
            rows={3}
          />
          {detailJob && (
            <div className="rounded-ds-sm bg-secondary/30 p-3">
              <p className="text-ds-11 text-muted-foreground">Job being removed</p>
              <p className="text-ds-13 font-medium text-foreground">{detailJob.title}</p>
              <p className="text-ds-11 text-muted-foreground">${detailJob.budget} · {detailJob.location}</p>
            </div>
          )}
        </div>
        {/* `ghost` — a secondary sitting beside a primary is bare text in every
            other dialog footer in the app; `outline` is reserved for a footer
            whose only control is the dismiss. `gap-2` restated DialogFooter's
            own gap. */}
        <DialogFooter>
          <DialogSecondaryAction onClick={onCancel}>
            Cancel
          </DialogSecondaryAction>
          <DialogDestructiveAction
            onClick={onConfirm}
            disabled={!deleteReason.trim() || deleting}
          >
            {deleting ? "Removing…" : "Remove & Notify"}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

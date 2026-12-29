import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHero } from "@/components/ui/dialog";
import { MapPin, Calendar, Clock, DollarSign, User, Trash2, AlertTriangle, Shield, CheckCircle2, History as HistoryIcon, Scale } from "lucide-react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { StatusBadge } from "@/components/StatusBadge";
import { jobPaymentStatusLabel } from "@/lib/statusLabels";
import { categoryLabels, paymentColors, type Job } from "./types";
import { formatJobDate } from "@/lib/dateUtils";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { formatTimestamp, formatCategory, formatPrice } from "@/lib/format";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { JobNotes } from "@/components/job-card/JobNotes";
import { useJobAccessNote } from "@/hooks/useJobAccessNote";
import { EndSeriesSection } from "./EndSeriesSection";
import { BillHelprFaultButton } from "../helprFault/BillHelprFaultButton";
import { JobRefunds } from "./JobRefunds";
import { JobSaidWords } from "./JobSaidWords";
import { CancelHeldJobButton } from "./CancelHeldJobButton";
import { PayStuckHelprButton, canPayStuckHelpr } from "./PayStuckHelprButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useViewerIsJobParty } from "../useViewerIsJobParty";
import { t } from "@/lib/i18n/language";
import { adminCanCancelJob } from "./adminCancelJob";
import "@/lib/i18n/enJobPoster";

interface JobDetailDialogProps {
  detailJob: Job | null;
  deleteOpen: boolean;
  jobFlags: Map<string, string[]>;
  resolvedFlags: Set<string>;
  posterName: string;
  helperName: string;
  onClose: () => void;
  onReopenFlag: (jobId: string) => void;
  onMarkFlagResolved: (jobId: string) => void;
  onOpenDelete: () => void;
  onOpenOverride: (job: Job) => void;
  onOpenRefund: () => void;
  /** Q2449: a held job was cancelled from here (the list reflects it). */
  onHeldJobCancelled?: (jobId: string) => void;
  /** JOB-563: a stuck job's Helpr was paid from here (the list reflects it). */
  onStuckHelprPaid?: (jobId: string) => void;
  /** Owner report 11-03: the job's open continue day ('set', not closed), shown under the first date. */
  continueDate?: string;
}

export const JobDetailDialog = ({
  detailJob,
  deleteOpen,
  jobFlags,
  resolvedFlags,
  posterName,
  helperName,
  onClose,
  onReopenFlag,
  onMarkFlagResolved,
  onOpenDelete,
  onOpenOverride,
  onOpenRefund,
  onHeldJobCancelled,
  onStuckHelprPaid,
  continueDate,
}: JobDetailDialogProps) => {
  // Owner answer 2 (2026-10-06): admins read the Access & Parking notes
  // ("Admins read access notes" policy), e.g. for a "couldn't get in" dispute.
  const { open: openJobPhoto, viewer: jobPhotoViewer } = useInAppPhotoViewer(detailJob?.photos ?? [], (detailJob?.photos ?? []).map((_, i) => `Job photo ${i + 1}`));
  const accessNote = useJobAccessNote(detailJob?.id, !!detailJob && !deleteOpen);
  // JOB-564: an admin on this job (poster, Helpr, crew) can't remove, override or refund it; the server refuses her.
  const viewerIsParty = useViewerIsJobParty(detailJob) === true;
  const disputed = detailJob?.status === "disputed";
  return (
    <Dialog open={!!detailJob && !deleteOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHero title={detailJob?.title} />
        {detailJob && (
          <div className="space-y-4">
            {/* Flags banner */}
            {jobFlags.has(detailJob.id) && (
              resolvedFlags.has(detailJob.id) ? (
                <div className="rounded-ds-sm bg-primary/5 border border-primary/20 p-3 flex items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1">
                    <p className="text-ds-11 font-semibold text-primary flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Flags marked as resolved
                    </p>
                    <p className="text-ds-11 text-muted-foreground pl-5">An admin reviewed this job and confirmed it's fine.</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => onReopenFlag(detailJob.id)}>
                    Reopen
                  </Button>
                </div>
              ) : (
                <div className="rounded-ds-sm bg-destructive/5 border border-destructive/20 p-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-ds-11 font-semibold text-destructive-ink flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> Auto-flagged Issues
                    </p>
                    <Button size="sm" variant="outline" className="h-7 gap-1.5" onClick={() => onMarkFlagResolved(detailJob.id)}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Resolved
                    </Button>
                  </div>
                  {jobFlags.get(detailJob.id)!.map((flag, i) => (
                    <p key={i} className="text-ds-11 text-[hsl(var(--destructive-ink))]/80 pl-5">• {flag}</p>
                  ))}
                </div>
              )
            )}

            {/* Removal info */}
            {detailJob.removal_reason && (
              <div className="rounded-ds-sm bg-destructive/10 border border-destructive/30 p-3">
                <p className="text-ds-11 font-semibold text-destructive-ink flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" /> Removed by Admin
                </p>
                <p className="text-ds-13 text-foreground mt-1">{detailJob.removal_reason}</p>
                {detailJob.removed_at && (
                  <p className="text-ds-11 text-muted-foreground mt-1">
                    Removed on {formatTimestamp(detailJob.removed_at)}
                  </p>
                )}
              </div>
            )}

            {(detailJob.photos || []).length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-2">
                {(detailJob.photos || []).map((url, i) => (
                  <PhotoOpenButton key={i} onClick={() => openJobPhoto(i)} aria-label={`Open job photo ${i + 1}`} className="flex-shrink-0 rounded-ds-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <img loading="lazy" decoding="async" src={url} alt={`Photo ${i + 1}`} className="w-32 h-24 rounded-ds-sm object-cover border border-border hover:border-primary transition-colors" />
                  </PhotoOpenButton>
                ))}
                {jobPhotoViewer}
              </div>
            )}

            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="secondary">{categoryLabels[detailJob.category] || formatCategory(detailJob.category)}</Badge>
              <StatusBadge status={detailJob.status} className="text-ds-11" />
              <span className={`text-ds-11 px-2 py-0.5 rounded-full font-medium ${paymentColors[detailJob.payment_status || "unpaid"]}`}>
                {jobPaymentStatusLabel(detailJob.status, detailJob.payment_status ?? "unpaid")}
              </span>
            </div>

            {/* AM-002: a card chargeback is lost by default if nobody answers
                in Stripe before this deadline. Written by stripe-webhook. */}
            {detailJob.chargeback_evidence_due_by && (
              <div data-testid="chargeback-evidence-due" className="rounded-ds-sm border border-destructive/40 bg-destructive/10 p-3 text-ds-13 text-foreground">
                <p className="font-semibold">Card chargeback: evidence due {new Date(detailJob.chargeback_evidence_due_by).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" })} CT</p>
                <p className="text-ds-11 text-muted-foreground">Respond in the Stripe Dashboard before then or the dispute is lost.</p>
                {detailJob.stripe_payment_intent_id && (
                  <a className="text-ds-11 underline" href={`https://dashboard.stripe.com/payments/${detailJob.stripe_payment_intent_id}`} target="_blank" rel="noreferrer">Open the payment in Stripe</a>
                )}
              </div>
            )}

            <p className="text-ds-13 text-foreground">{detailJob.description}</p>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-ds-sm bg-secondary/30 p-3">
                <p className="text-ds-11 text-muted-foreground flex items-center gap-1"><DollarSign className="w-3 h-3" /> Budget</p>
                <p className="font-semibold text-foreground">${formatPrice(Number(detailJob.budget))}</p>
              </div>
              <div className="rounded-ds-sm bg-secondary/30 p-3">
                <p className="text-ds-11 text-muted-foreground flex items-center gap-1"><MapPin className="w-3 h-3" /> Location</p>
                <p className="font-semibold text-foreground">{detailJob.location}</p>
              </div>
              <div className="rounded-ds-sm bg-secondary/30 p-3">
                <p className="text-ds-11 text-muted-foreground flex items-center gap-1"><Calendar className="w-3 h-3" /> Date Needed</p>
                <p className="font-semibold text-foreground">{jobDayLabel(detailJob)}</p>
                {continueDate && <p className="text-ds-12 text-foreground" data-admin-continues="">Continues: {formatJobDate(continueDate)}</p>}
              </div>
              {/* ONE rule for "when" (src/lib/jobDate.ts): a clock time, the
                  word "Flexible" when the poster ticked the flag, else null
                  and the whole panel is omitted. This printed the RAW column,
                  so an admin comparing a dispute against what the two parties
                  saw read "14:30:00" against their "2:30 PM". */}
              {jobStartTimeLabel(detailJob.start_time, detailJob.is_flexible_schedule) && (
                <div className="rounded-ds-sm bg-secondary/30 p-3">
                  <p className="text-ds-11 text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> Start Time</p>
                  <p className="font-semibold text-foreground">{jobStartTimeLabel(detailJob.start_time, detailJob.is_flexible_schedule)}</p>
                </div>
              )}
              {detailJob.estimated_hours && (
                <div className="rounded-ds-sm bg-secondary/30 p-3">
                  <p className="text-ds-11 text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> Est. Hours</p>
                  <p className="font-semibold text-foreground">{detailJob.estimated_hours}h</p>
                </div>
              )}
              {detailJob.platform_fee_amount && (
                <div className="rounded-ds-sm bg-secondary/30 p-3">
                  <p className="text-ds-11 text-muted-foreground flex items-center gap-1"><DollarSign className="w-3 h-3" /> Platform Fee</p>
                  {/* platform_fee_amount is the Helpr commission; its rate is
                      helper_fee_percent. platform_fee_percent is the POSTER
                      column (0 since 2026-10-11, owner: no poster platform
                      fee), so pairing it here printed "$3.60 (0%)". */}
                  <p className="font-semibold text-foreground">${detailJob.platform_fee_amount}{detailJob.helper_fee_percent != null ? ` (${detailJob.helper_fee_percent}%)` : ""}</p>
                </div>
              )}
            </div>

            {/* Q1461: the public materials note, and the Access & Parking
                notes, which RLS gives admins (owner answer 2). */}
            <JobNotes materials={detailJob.materials_note} access={accessNote} />

            {detailJob.revision_note && (
              <div className="rounded-ds-sm bg-destructive/5 border border-destructive/20 p-3">
                <p className="text-ds-11 text-[hsl(var(--destructive-ink))] mb-1">Revision Note</p>
                <p className="text-ds-13 text-foreground">{detailJob.revision_note}</p>
              </div>
            )}

            <JobSaidWords jobId={detailJob.id} cancelled={detailJob.cancellation_reason ?? null} />

            {detailJob.payment_status && detailJob.payment_status !== "unpaid" && <JobRefunds jobId={detailJob.id} />}

            <div className="space-y-2 pt-2 border-t border-border">
              <div className="flex items-center gap-2 text-ds-13">
                <User className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-muted-foreground">Posted by</span>
                <span className="font-medium text-foreground">{posterName || "Loading…"}</span>
              </div>
              {detailJob.helper_id && (
                <div className="flex items-center gap-2 text-ds-13">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="text-muted-foreground">Assigned to</span>
                  <span className="font-medium text-foreground">{helperName || "Loading…"}</span>
                </div>
              )}
              <p className="text-ds-11 text-muted-foreground">
                Created {formatTimestamp(detailJob.created_at)}
              </p>
            </div>

            {/* Admin actions */}
            {!(detailJob as { removal_reason?: string }).removal_reason && (
              <div className="pt-3 border-t border-border flex flex-wrap gap-2">
                {viewerIsParty && (
                  <p role="status" className="w-full text-ds-13 text-foreground" data-testid="admin-job-party">{t("jp.adminParty")}</p>
                )}
                {/* JOB-562: no Remove once the money is paid or about to be (Refund Poster moves it); admin_cancel_job refuses it too. */}
                {!viewerIsParty && !adminCanCancelJob(detailJob) && detailJob.status !== "cancelled" && (
                  <p className="w-full text-ds-13 text-muted-foreground" data-testid="admin-job-no-cancel">{t(disputed ? "jp.adminDisputeDecideThere" : "jp.adminNoCancelPaid")}</p>
                )}
                {/* JOB-581: a disputed job's money is decided in Disputes, where both people are told the split. Refund,
                    Remove and Override are hidden here (admin_cancel_job and create-payment refuse them anyway). */}
                {!viewerIsParty && disputed && (
                  <OpenDisputesButton />
                )}
                {/* Refund only relevant when money has actually changed
                    hands. payment_status='escrow' = captured but held.
                    payment_status='released' = transferred to helper.
                    JOB-565 (audit 12-03): 'payout_pending' = approved, waiting on the 3-day payout; the server's
                    full refund takes it (and cancels the payout), so the button shows for it too. Never on a
                    disputed job: that money is decided in the dispute. */}
                {!viewerIsParty && !disputed && (detailJob.payment_status === "escrow" || detailJob.payment_status === "released" ||
                  detailJob.payment_status === "payout_pending") && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onOpenRefund}
                    className="gap-1.5 text-destructive-ink border-destructive/40 hover:bg-destructive/5"
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Refund Poster
                  </Button>
                )}
                {/* JOB-563: a stuck job (past its end, nobody marked it done) can be paid to the Helpr. */}
                {!viewerIsParty && onStuckHelprPaid && canPayStuckHelpr(detailJob) && (
                  <PayStuckHelprButton job={detailJob} helperName={helperName} onPaid={onStuckHelprPaid} />
                )}
                {/* Q2449: a card only on hold was never charged: cancel the job and release the hold. */}
                {detailJob.payment_status === "held" && detailJob.status === "open" && !detailJob.helper_id && onHeldJobCancelled && (
                  <CancelHeldJobButton jobId={detailJob.id} onCancelled={() => onHeldJobCancelled(detailJob.id)} />
                )}
                {/* Q2170: billing the Helpr at fault failed after the refund; retry it. */}
                {detailJob.payment_status === "refunded" && <BillHelprFaultButton jobId={detailJob.id} />}
                {/* JOB-599: money first (above), then the status override, then Remove last and quieter (outline).
                    JOB-581: no Override on a disputed job (its money is decided in Disputes). */}
                {!viewerIsParty && !disputed && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenOverride(detailJob)}
                  className="gap-1.5"
                >
                  <HistoryIcon className="w-3.5 h-3.5" /> Manual Override
                </Button>
                )}
                {!viewerIsParty && adminCanCancelJob(detailJob) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onOpenDelete}
                  className="gap-1.5 text-destructive-ink border-destructive/40 hover:bg-destructive/5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Job
                </Button>
                )}
              </div>
            )}
            {/* Q417 (c): end a recurring series as the platform (renders only
                for a series or one of its visits). */}
            {!(detailJob as { removal_reason?: string }).removal_reason && <EndSeriesSection job={detailJob} />}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const DISPUTES_PATH = "/admin?view=disputes";

/** JOB-581: Admin > Disputes. The dialog is also rendered outside a router (its own tests), so a plain link there. */
function OpenDisputesButton() {
  return useInRouterContext() ? <RoutedOpenDisputes /> : <OpenDisputesBody onOpen={() => window.location.assign("/admin?view=disputes")} />;
}
function RoutedOpenDisputes() {
  const navigate = useNavigate();
  return <OpenDisputesBody onOpen={() => navigate(DISPUTES_PATH)} />;
}
function OpenDisputesBody({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={onOpen}>
      <Scale className="w-3.5 h-3.5" /> {t("jp.adminOpenDisputes")}
    </Button>
  );
}

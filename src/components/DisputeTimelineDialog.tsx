/**
 * DisputeTimelineDialog — read-only timeline + follow-up evidence
 * uploader for jobs whose status is already 'disputed'.
 *
 * Mounts inside the existing disputed-state panels on PostedJobCard /
 * AppliedJobCard so either party can:
 *   - see when the dispute was filed, by whom, and the reason
 *   - browse the evidence both parties have uploaded so far
 *   - upload follow-up evidence (only while status='open')
 *   - read the admin's decision once status='decided'
 *
 * Reads the dedicated `public.disputes` row when available (the new
 * formal flow); falls back to the legacy `jobs.dispute_*` columns
 * when the row hasn't been written (e.g. dispute filed before the
 * migration shipped to production). Either way the UI is the same.
 */
import { EvidenceThumbs, attachPhotosLabel } from "@/components/disputeTimeline/EvidenceThumbs";
import { shrinkDisputePhotos } from "@/lib/disputeEvidencePhotos";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { storageExtFor } from "@/lib/storageExt";
import { useEffect, useState } from "react";
import { unwrapMutation, mutationErrorMessage } from "@/lib/mutationResult";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useProofPhotoUrls } from "@/hooks/useProofPhotoUrls";
import { ProofPhotoImg } from "@/components/ProofPhotoImg";
import { toast } from "sonner";
import { PROOF_PHOTO_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";
import { report } from "@/lib/errorLogger";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { disputeEvidenceChannel, isAdminReopened } from "@/components/disputeEvidenceChannel";
import { disputeCloseReason, closeMovedNothing } from "@/components/disputeCloseReason";
import { partitionEvidenceUrls } from "@/lib/evidenceUrl";
import { hapticHeavy, hapticSuccess, hapticError } from "@/lib/haptics";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { MoneyNote } from "@/components/money/MoneyNote";
import { DisputeDecisionCard, DisputeTrack, cardCls, cardStyle, outcomeHeadline } from "@/components/disputeTimeline/DisputeDecisionCard";
import { userFacingError } from "@/lib/userFacingError";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { disputeSupportSubject } from "@/lib/supportSubject";
import type { DisputeRow } from "./disputeTimelineRow";
import { DisputeAnswerBox } from "@/components/disputeTimeline/DisputeAnswerBox";
import { CrewReportSides } from "@/components/job-card/CrewReportSides";
import { crewReportPhotos, disputeReasonShown } from "@/components/job-card/crewSidesData";
import { fetchGuaranteeClaim } from "@/lib/guarantee";
import { readJobsAheadOfDb } from "@/lib/jobColumns";
import { getLang, useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

interface DisputeTimelineDialogProps {
  jobId: string;
  jobTitle: string;
  userId: string;
  /** Legacy fallback when no `disputes` row exists yet. */
  legacy?: {
    reason: string | null;
    evidence_urls: string[];
    disputed_at: string | null;
    disputed_by: string | null;
    dispute_resolved_at?: string | null;
  };
  open: boolean;
  onClose: () => void;
  onUpdated: () => void;
}


/** JOB-471: the settle-by clock in the reader's language ("Thu 3:00 PM" / "jue, 3:00 p. m."). */
function settleByTime(iso: string): string {
  return new Date(iso).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
}

export const DisputeTimelineDialog = ({
  jobId,
  jobTitle,
  userId,
  legacy,
  open,
  onClose,
  onUpdated,
}: DisputeTimelineDialogProps) => {
  // Re-render when the language or the Spanish words arrive (JOB-471's lines).
  const { t } = useLanguage();
  // FTU-0384 (audit 12-03): the dialog's support link opens a report about THIS case (the subject names the job), the
  // same place the Disputed card's "Ask support to decide" chip goes, so a side or photos sent there reach the case.
  const supportLink = `/support?topic=report&subject=${encodeURIComponent(disputeSupportSubject({ id: jobId, title: jobTitle }))}`;
  const [loading, setLoading] = useState(true);
  const [dispute, setDispute] = useState<DisputeRow | null>(null);
  // Which side of the job the viewer is on, so the decision reads "back to you" or "you take home" (board 142).
  // null = unknown or a crew member: both amounts are shown, labelled, exactly as before.
  const [side, setSide] = useState<"poster" | "helpr" | null>(null);
  // JWO-23: a crew's dispute: each member's side is their own (CrewReportSides), and so are the photos about them.
  const [isCrew, setIsCrew] = useState(false);
  const [crewPhotos, setCrewPhotos] = useState<string[]>([]);
  // The job's payment state, so "the payment stays held" shows only while it really is (escrow). A dispute can be
  // filed on an unfunded job, or sit on a chargeback (lh-money-escrow review, 2026-10-21).
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null);
  // JOB-471: who has it now. jobs.dispute_status says whether our team has it (escalated); dispute_deadline is the
  // settle-it-yourselves clock while it does not.
  const [jobDispute, setJobDispute] = useState<{ status: string | null; deadline: string | null; helprSaid: boolean }>({ status: null, deadline: null, helprSaid: false });
  // JOB-476: a first job's one-time setup fee is kept on a dispute refund too (execute-dispute-split's
  // setupFeeKeptCents reads jobs.onboarding_fee_amount). null = not known (column not deployed, or the read failed).
  const [setupFeeKept, setSetupFeeKept] = useState<boolean | null>(null);
  // JOB-459: a dispute with no opener that came from a Helpr Guarantee request: its photos live on the request.
  const [guaranteePhotos, setGuaranteePhotos] = useState<string[] | null>(null);
  // A failed dispute read shows an error, never an "under review" view built from nothing (review, 2026-10-21).
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Load the formal disputes row when present. Falls back gracefully when the table doesn't exist yet (PGRST205) or
  // no row matches: the legacy jobs.dispute_* fields drive the read-only view in that case.
  // The photos about one crew member are added below (crewReportPhotos).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(false);
      const { data, error } = await supabase.from("disputes")
        .select("id, job_id, opener_id, reason, evidence_urls, status, created_at, decided_at, decided_by, decided_via, decision_text, payout_split, execution_status, execution_helper_cents, execution_refund_cents, execution_error, poster_answer")
        .eq("job_id", jobId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (cancelled) return;

      if (error && error.code !== "PGRST116" && error.code !== "PGRST205" && error.code !== "42P01") {
        // PGRST116 = no row, PGRST205 = relation missing, 42P01 same.
        // Any other shape we want to know about.
        report(error, { tags: { source: "DisputeTimelineDialog.load" } });
        setLoadError(true);
        setLoading(false);
        return;
      }

      setDispute((data as DisputeRow | null) ?? null);

      // The viewer's side. A failed read falls back to the neutral two-line
      // view (reported, never silent), so a miss costs wording, not money.
      // onboarding_fee_amount is ahead of db-deploy (JOB_COLUMNS_AHEAD_OF_DB): retried without it.
      const { data: jobData, error: jobErr } = await readJobsAheadOfDb(
        "customer_id, helper_id, is_group_job, payment_status, dispute_status, dispute_deadline, dispute_helper_response, onboarding_fee_amount",
        (columns) => supabase.from("jobs").select(columns).eq("id", jobId).maybeSingle(),
      );
      if (cancelled) return;
      const job = jobData as {
        customer_id: string | null; helper_id: string | null; is_group_job?: boolean | null; payment_status: string | null;
        dispute_status: string | null; dispute_deadline: string | null; dispute_helper_response?: string | null; onboarding_fee_amount?: number | string | null;
      } | null;
      const setupFee = job && "onboarding_fee_amount" in job ? Number(job.onboarding_fee_amount ?? 0) : null;
      setSetupFeeKept(setupFee == null || !Number.isFinite(setupFee) ? null : setupFee > 0);
      if (jobErr) report(jobErr, { tags: { source: "DisputeTimelineDialog.side" } });
      setSide(job?.customer_id === userId ? "poster" : job?.helper_id === userId ? "helpr" : null);
      setIsCrew(job?.is_group_job === true);
      setPaymentStatus((job?.payment_status as string | null | undefined) ?? null);
      setJobDispute({ status: job?.dispute_status ?? null, deadline: job?.dispute_deadline ?? null, helprSaid: !!job?.dispute_helper_response });
      const row = data as DisputeRow | null;
      let claimPhotos: string[] | null = null;
      if (row && row.opener_id === null && !isAdminReopened(row)) {
        try {
          const claim = await fetchGuaranteeClaim(jobId);
          if (claim) claimPhotos = claim.photo_paths ?? [];
        } catch (claimErr) {
          // The label and photos fall back to the plain "filed on this job"; reported, never silent.
          report(claimErr, { tags: { source: "DisputeTimelineDialog.guaranteeClaim" } });
        }
        if (cancelled) return;
      }
      setGuaranteePhotos(claimPhotos);
      const aboutOne = row && job?.is_group_job === true ? await crewReportPhotos(jobId) : [];
      if (cancelled) return;
      setCrewPhotos(aboutOne);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, jobId, userId, reloadKey]);

  // JOB-480: photos are shrunk first, as the filing dialog does (shrinkDisputePhotos), so a full-size phone photo
  // accepted at filing is accepted here too; 5 MB is only the after-shrinking backstop.
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    const allowed = files.filter((f) => {
      if (!isAllowedUploadType(f, PROOF_PHOTO_TYPES)) {
        toast.error(unsupportedUploadCopy(f, "a JPG, PNG, WebP or HEIC photo"));
        return false;
      }
      return true;
    });
    const { ready, tooBig } = await shrinkDisputePhotos(allowed);
    for (const f of tooBig) {
      toast.error(`"${f.name}" is too large to attach, even after we shrank it. Try a screenshot of the photo instead.`);
    }
    setEvidenceFiles((prev) => [...prev, ...ready].slice(0, 5));
    input.value = "";
  };

  const removeFile = (i: number) => setEvidenceFiles((prev) => prev.filter((_, idx) => idx !== i));

  // Upload follow-up evidence. On a disputes row, either side appends through
  // rpc_add_dispute_evidence (JOB-456, 20261207105243). Falls back to updating
  // the legacy jobs.dispute_evidence_urls array when the disputes row hasn't
  // been created yet.
  const handleSubmit = async () => {
    if (evidenceFiles.length === 0) return;
    hapticHeavy();
    setSubmitting(true);
    try {
      // Path must start with the uploader's uid — see DisputeDialog: the
      // proof-photos INSERT policy keys on `(storage.foldername(name))[1]`,
      // so a `disputes/…` prefix is rejected by RLS on every file.
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData?.user?.id;
      const newUrls: string[] = [];
      let failedUploads = 0;
      for (const file of evidenceFiles) {
        // Extension comes from the file's MIME type, never its name — both
        // because a client-chosen name must never set a storage key's
        // extension (docs/OPEN.md LIVE DEFECT #5), and because the MIME map's
        // values are always plain [a-z0-9], which also keeps the stored URL's
        // path segment inside the server's anchored evidence check
        // ([^/?#]+…): a filename like "photo.jp#g" could otherwise put a `#`
        // in the object path, and the upload would succeed while the dispute
        // RPC then refused the URL with a misleading "not your upload" error.
        const ext = storageExtFor(file, "jpg");
        const path = `${uid}/disputes/${jobId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("proof-photos").upload(path, file, { cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
        if (uploadError) {
          report(uploadError, { tags: { source: "DisputeTimelineDialog.upload" } });
          failedUploads += 1;
          continue;
        }
        // Store the PATH, never a signed URL — same rule as DisputeDialog, and
        // the same reason: a stored `exp` turns decisive evidence into an empty
        // box a year later with nothing failing on either side. Signed at
        // display time by useProofPhotoUrls in both readers.
        newUrls.push(path);
      }

      // Fail LOUD on a partial upload — the same rule DisputeDialog already
      // follows on the filing screen. This twin kept the old behaviour: it
      // only threw when EVERY file failed, so 2-of-3 landing reported success
      // and the photo that would have decided the dispute was never attached
      // and never mentioned. Evidence is not a "best effort" payload.
      if (failedUploads > 0) {
        throw new Error(
          `${failedUploads} of ${evidenceFiles.length} photo${evidenceFiles.length === 1 ? "" : "s"} didn't upload. Nothing was attached. Try again, your evidence matters here.`,
        );
      }

      if (newUrls.length === 0) {
        throw new Error("No evidence files uploaded.");
      }

      if (dispute) {
        // JOB-456: every party (poster, hired Helpr, crew roster) appends here,
        // whoever filed: party check, own-upload path check, set-like append,
        // jobs mirror, all server-side. It returns the merged array, so there
        // is no last-write-wins window to re-read around.
        const { data: merged, error: rpcErr } = await supabase.rpc("rpc_add_dispute_evidence", {
          _dispute_id: dispute.id,
          _evidence_urls: newUrls,
        });
        if (rpcErr) {
          // PGRST202: the function is not deployed yet (migration lag). Say so
          // plainly; it is not a defect to report.
          if (isMissingRpcNamed(rpcErr, "rpc_add_dispute_evidence")) {
            throw new Error("Adding evidence here isn't available yet. Try again in a few minutes.");
          }
          // A refusal the server explains is not a defect: say what it said.
          const known = rpcErrorMessage("rpc_add_dispute_evidence", rpcErr);
          if (known) throw new Error(known);
          report(rpcErr, { tags: { source: "DisputeTimelineDialog.addEvidence" } });
          throw new Error("Couldn't attach your evidence. The dispute may have been decided. Refresh and try again.");
        }
        setDispute({ ...dispute, evidence_urls: (merged as string[] | null) ?? [...(dispute.evidence_urls ?? []), ...newUrls] });
      } else {
        // Legacy path — append onto jobs.dispute_evidence_urls. The server
        // holds this column append-only for the parties, and every element
        // added must be the caller's own `<uid>/disputes/<job>/…` upload
        // (trg_jobs_dispute_evidence_append_only, 20260925154842, Q398). The
        // UPDATE sends the WHOLE array, so re-read it first: merging onto the
        // copy loaded with the card would
        // drop anything the other party added since, which the server now
        // refuses as a removal.
        const { data: freshJob, error: freshJobErr } = await supabase.from("jobs")
          .select("dispute_evidence_urls")
          .eq("id", jobId)
          .maybeSingle();
        if (freshJobErr) {
          report(freshJobErr, { tags: { source: "DisputeTimelineDialog.reReadLegacyEvidence" } });
          throw new Error("Couldn't attach your evidence. Try again?");
        }
        const existing: string[] = (freshJob?.dispute_evidence_urls as string[] | null) ?? legacy?.evidence_urls ?? [];
        const merged = [...existing, ...newUrls];
        unwrapMutation(
          await supabase
            .from("jobs")
            .update({ dispute_evidence_urls: merged })
            .eq("id", jobId)
            .select("id"),
          {
            action: "attach this evidence to the dispute",
            rejectedMessage: "This evidence couldn't be attached. The dispute may have already been decided.",
            context: { jobId },
          },
        );
      }

      hapticSuccess();
      toast.success(
        `${newUrls.length} photo${newUrls.length === 1 ? "" : "s"} attached to the dispute.`,
      );
      setEvidenceFiles([]);
      onUpdated();
    } catch (err: unknown) {
      hapticError();
      toast.error(mutationErrorMessage(err, userFacingError(err, "Couldn’t upload your evidence. Try again.")));
    } finally {
      setSubmitting(false);
    }
  };

  // Render-time helpers — keep the timeline rows DRY.
  const reason = dispute?.reason ?? legacy?.reason ?? null;
  const createdAt = dispute?.created_at ?? legacy?.disputed_at ?? null;
  const openerId = dispute?.opener_id ?? legacy?.disputed_by ?? null;
  // Only this project's signed proof-photo URLs render as a link or image; any
  // other string a party stored is counted and withheld (src/lib/evidenceUrl.ts).
  const { trusted: evidenceUrls, withheld: withheldEvidence } = partitionEvidenceUrls(
    [...new Set([...(guaranteePhotos ?? []), ...(dispute?.evidence_urls?.length ? dispute.evidence_urls : (legacy?.evidence_urls ?? [])), ...crewPhotos])],
  );
  // Stored as a storage path, signed here for the life of this dialog. Same
  // length and order as `evidenceUrls`, so the two zip; a legacy full URL
  // still resolves through extractProofPhotoPath.
  const evidenceSrcs = useProofPhotoUrls(evidenceUrls);
  // Owner 11-13: evidence opens in the app's own viewer, never Safari.
  const { open: openEvidence, viewer: evidenceViewer } = useInAppPhotoViewer(evidenceSrcs, evidenceSrcs.map((_, i) => `Evidence photo ${i + 1}`));
  // "Decided" means an outcome: a WITHDRAWN dispute also stamps decided_at
  // (rpc_withdraw_dispute), so it gets its own state, never "Decision".
  const withdrawn = dispute?.status === "withdrawn";
  const decidedAt = dispute
    ? (dispute.status === "decided" || dispute.status === "superseded" ? dispute.decided_at : null)
    : (legacy?.dispute_resolved_at ?? null);
  const decisionText = dispute?.decision_text ?? null;
  const payoutSplit = dispute?.payout_split ?? null;
  // Written by settle_dispute_by_chargeback (20260926034237) or
  // settle_dispute_by_external_refund (20261003181427, Q1191).
  const closeReason = disputeCloseReason(dispute);
  const movedNothing = closeMovedNothing(closeReason);
  const isOpener = openerId === userId;
  // The member who filed it already said it, in the reason above.
  const isOpenerMember = isOpener && side !== "poster";
  // Who may attach evidence. Until JOB-456 only the filer could (the opener-only
  // UPDATE policy), and the accused side was pointed at controls that did not
  // exist. Now any party appends to an open dispute through
  // rpc_add_dispute_evidence; the legacy path (no formal `disputes` row yet,
  // evidence on `jobs.dispute_evidence_urls`) keeps the job-party policy.
  // JOB-456 (audit 12-03): the side that did not file adds photos too.
  const evidenceChannel = disputeEvidenceChannel(dispute, userId);
  const canAddEvidence = evidenceChannel !== "closed";
  const canAnswer = side === "poster" && evidenceChannel === "party";

  const executed = dispute?.execution_status === "executed" && !movedNothing;
  // A close outside the split (chargeback, outside refund, no payment, test
  // mode) leaves payout_split as decided but moves other amounts: its own
  // sentence (DISPUTE_CLOSE_COPY) explains it, so no split headline.
  // Settled FOR THIS VIEWER = their amount was stamped. The 72-hour
  // auto-resolve stamps 'executed' with null amounts while the payout still
  // waits on its hold, so 'executed' alone is not "paid".
  const refundStamped = dispute?.execution_refund_cents != null;
  const helperStamped = dispute?.execution_helper_cents != null;
  const settledForViewer = executed && (side === "poster" ? refundStamped : side === "helpr" ? helperStamped : refundStamped || helperStamped);
  const decisionHeadline = decidedAt && !closeReason ? outcomeHeadline(side, payoutSplit, settledForViewer) : null;
  const heldNow = paymentStatus === "escrow" && !decidedAt && !withdrawn;
  const withOurTeam = jobDispute.status === "escalated" || jobDispute.status === "under_review";
  const settleBy = !decidedAt && !withdrawn && !withOurTeam ? jobDispute.deadline : null;

  const eyebrowCls = "text-ds-11 font-sans font-semibold uppercase tracking-[0.06em] text-muted-foreground";

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        {/* Board 142 (spec v2 §9.28). Real data only: the filed date, the
            reason and photos on file, the decision text and the amounts
            execute-dispute-split stamped. Left out (truth rule): a "decide
            by" date (the 72-hour clock is an auto-settle time, not a promise
            to decide), card digits and bank timing (not stored for jobs), a
            named staff member (lead 10-21: members see "Helpr Support"),
            and "ask for a second look" (only an admin can reopen). */}
        <DialogHero title={loadError ? "Dispute" : decidedAt ? "Decision" : withdrawn ? "Withdrawn" : withOurTeam ? wordInLang("jw.dispute.decidingTitle", "Our team is deciding") : wordInLang("jw.dispute.openTitle", "Dispute open")} />

        {loading ? (
          <DialogBody>
            {/* JOB-489: a skeleton of the status card (two lines and the tracker bar), not a bare "Loading…". */}
            <div className={cardCls} style={cardStyle} data-dispute-loading="" aria-busy="true">
              <span className="sr-only">Loading</span>
              <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
              <div className="mt-2 h-3 w-3/4 animate-pulse rounded bg-muted" />
              <div className="mt-3 h-1 w-full animate-pulse rounded-full bg-muted" />
            </div>
          </DialogBody>
        ) : loadError ? (
          <DialogBody>
            <ReportErrorScreen source="DisputeTimelineDialog" title="Couldn't load this dispute." />
            <p role="alert" className="text-ds-14 text-foreground">Couldn't load this dispute.</p>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="mt-2 text-ds-13 font-semibold"
              style={{ color: "hsl(var(--bark))" }}
            >
              Try again
            </button>
          </DialogBody>
        ) : (
          <div className="space-y-3">
            {/* Status card + the one tracker */}
            <div className={cardCls} style={cardStyle}>
              <p className="font-sans font-bold text-ds-16 leading-snug text-foreground">
                {decidedAt ? "Decided" : withdrawn ? "Withdrawn by the person who filed it" : isOpener ? "You reported a problem" : "A problem was reported"}
              </p>
              <p className="font-sans text-ds-12 mt-0.5 text-muted-foreground">
                {createdAt ? `Opened ${format(new Date(createdAt), "MMM d")}` : "Opened"}
                {decidedAt ? ` · decided ${format(new Date(decidedAt), "MMM d")}` : ""}
                {" · "}
                {isAdminReopened(dispute)
                  ? "re-opened by our team for a new decision"
                  : dispute && dispute.opener_id === null
                    // No opener and not a re-open: our team filed it from a Helpr Guarantee request (JOB-459), or the
                    // filer's account is gone.
                    ? guaranteePhotos ? wordInLang("jw.dispute.openedFromGuarantee", "opened by our team from the Helpr Guarantee request") : "filed on this job"
                    : dispute?.decided_via === "agreement"
                      // JOB-478: an agreed refund was not "filed" against anyone; both sides agreed it.
                      ? wordInLang("jw.dispute.agreedBoth", "you both agreed")
                      : isOpener ? "filed by you" : "filed by the other person"}
              </p>
              {!withdrawn && <DisputeTrack step={decidedAt ? 2 : 1} />}
              {settleBy && (
                <p className="font-sans text-ds-12 mt-2 text-muted-foreground">
                  {t("jw.dispute.settleBy", { time: settleByTime(settleBy) })}
                </p>
              )}
              {reason && (
                <p className="font-sans mt-3 leading-snug text-ds-14 text-foreground">
                  "{disputeReasonShown(reason)}"
                </p>
              )}
              {isCrew && dispute && !isOpenerMember && <div className="mt-3"><CrewReportSides jobId={jobId} isPoster={side === "poster"} open={dispute.status === "open"} /></div>}
            </div>

            {heldNow && (
              <MoneyNote>
                The payment stays held while this is open. Nobody is paid meanwhile.
              </MoneyNote>
            )}

            {/* Decision (only when decided) */}
            {decidedAt && (
              <DisputeDecisionCard
                dispute={dispute}
                side={side}
                headline={decisionHeadline}
                executed={executed}
                closeReason={closeReason}
                decisionText={decisionText}
                setupFeeKept={setupFeeKept}
              />
            )}

            {/* Evidence */}
            <div className={cardCls} style={cardStyle}>
              <p className={eyebrowCls}>
                Photos on file · {evidenceUrls.length}
              </p>
              {withheldEvidence > 0 && (
                <p className="font-sans mt-1.5 text-ds-12 text-muted-foreground">
                  {withheldEvidence} attachment{withheldEvidence === 1 ? "" : "s"} not shown (not an uploaded photo).
                </p>
              )}
              {evidenceUrls.length === 0 ? (
                withheldEvidence === 0 && (
                  <p className="font-sans mt-1.5 text-ds-13 text-muted-foreground">
                    No photos yet.
                  </p>
                )
              ) : (
                <div className="flex gap-2 flex-wrap mt-2">
                  {evidenceUrls.map((_, i) => {
                    const src = evidenceSrcs[i];
                    return (
                      <PhotoOpenButton key={i} disabled={!src} aria-label={`Open evidence photo ${i + 1}`} onClick={() => openEvidence(i)}
                        className="block w-16 h-16 rounded-ds-sm overflow-hidden border border-border hover:border-primary transition-colors disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ProofPhotoImg insideControl src={src} alt={`Evidence ${i + 1}`} className="w-full h-full object-cover" />
                      </PhotoOpenButton>
                    );
                  })}
                  {evidenceViewer}
                </div>
              )}
            </div>

            {dispute && (
              <DisputeAnswerBox
                jobId={jobId}
                canAnswer={canAnswer}
                answer={dispute.poster_answer ?? null}
                onSaved={(answer) => setDispute({ ...dispute, poster_answer: answer })}
              />
            )}

            {/* JWO-31: opened from the job page, this sheet took the Helpr's photos but not their words. The words are
                written on their card (its one writer, disputeMarkersServerOwned), so the sheet leads there. */}
            {side === "helpr" && evidenceChannel === "party" && !jobDispute.helprSaid && (
              <p className="font-sans text-ds-13 text-muted-foreground" data-helpr-add-side="">
                {wordInLang("jw.dispute.helprSideAsk", "Our team decides from both sides' words.")}{" "}
                <Link to={`/jobs?tab=working&job=${encodeURIComponent(jobId)}&open=1`} onClick={onClose} className="font-semibold" style={{ color: "hsl(var(--bark))" }}>
                  {wordInLang("jw.dispute.helprSideLink", "Add your side")}
                </Link>
              </p>
            )}

            {/* Follow-up evidence uploader */}
            {canAddEvidence && (
              <div className="space-y-1.5 pt-1">
                <Label className={eyebrowCls}>
                  Add more photos
                </Label>
                <EvidenceThumbs files={evidenceFiles} onRemove={removeFile} />
                {evidenceFiles.length < 5 && (
                  <label
                    className="inline-flex items-center gap-1.5 text-ds-12 font-sans font-semibold cursor-pointer active:opacity-70 focus-within:ring-2 focus-within:ring-[hsl(var(--bark)/0.45)]"
                    style={{ color: "hsl(var(--bark))" }}
                  >
                    <Upload className="w-3.5 h-3.5" /> {evidenceFiles.length === 0 ? "Add photos" : "Add more"}
                    <HiddenFileInput accept="image/*" multiple onChange={handleFileChange} />
                  </label>
                )}
              </div>
            )}
            <p className="font-sans text-ds-12 text-muted-foreground">
              Questions?{" "}
              <Link to={supportLink} onClick={onClose} className="font-semibold" style={{ color: "hsl(var(--bark))" }}>
                Talk to Helpr support
              </Link>
            </p>
          </div>
        )}

        <DialogFooter>
          {/* `outline`: the Upload button beside it is conditional, so most of
              the time this is the footer's only control. */}
          <DialogSecondaryAction onClick={onClose}>
            Close
          </DialogSecondaryAction>
          {/* Uploading follow-up evidence adds to the record — it removes
              nothing and penalises nobody — so this is the ordinary glossy
              primary, not the destructive treatment it was wearing. */}
          {canAddEvidence && evidenceFiles.length > 0 && (
            <DialogPrimaryAction
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting ? "Attaching…" : attachPhotosLabel(evidenceFiles.length)}
            </DialogPrimaryAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default DisputeTimelineDialog;

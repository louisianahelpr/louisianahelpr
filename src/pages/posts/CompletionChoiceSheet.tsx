/**
 * CompletionChoiceSheet — two-path bottom sheet that appears when the
 * poster taps "Approve & release payment" on an in-progress job after
 * the helper has marked it complete.
 *
 * Path A: "All done — looks great!" → calls onConfirm(), which releases
 *          escrow via the existing complete-job flow.
 * Path B: "I need something fixed first" → expands inline revision form.
 *          On submit rpc_request_fix writes the `job_revisions` row, moves
 *          the job and notifies the Helpr in one transaction (JOB-289).
 *
 * A failed job_revisions insert is a failure (Q2190: the old "PGRST202 =
 * table not deployed" skip could never fire on a table write, which answers
 * PGRST205/42P01 for a missing table, and the table is on prod).
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { storageExtFor } from "@/lib/storageExt";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChevronLeft, X, Upload, AlertTriangle } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHero,
  SheetPrimaryAction,
} from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { unwrapMutation } from "@/lib/mutationResult";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { PROOF_PHOTO_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";
import { hapticSuccess, hapticError, hapticMedium } from "@/lib/haptics";
import { notifyJobParty } from "@/lib/notifications";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorCode, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { PhotoProofGroup } from "@/components/PhotoProof";
import { JobPhotoAsk } from "@/components/jobs/JobPhotoAsk";
import { backgroundImport } from "@/lib/chunkReload";
import { formatPriceExact } from "@/lib/format";
import { NOT_RIGHT_LABEL, releaseActionLabel } from "@/lib/releaseCopy";
import { STANDARD_PAYOUT_PHRASE, payoutDayLabel, standardPayoutAtIso } from "../../../supabase/functions/_shared/escrowTiming";
import { Button } from "@/components/ui/button";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";

// Rentals: the tenant's "Was it fixed?" answer, for a job posted from a repair
// request. Loaded only when the sheet opens (off /posts' shared chunk) and
// renders nothing for every other job.
// A chunk that cannot load renders nothing (reported): it must never take the
// release decision down with it.
// A background import: a stale chunk after a deploy never reloads the page
// out from under the sheet (lh-money-escrow review of 3674fa1e4 #3).
const TenantFixedAnswer = lazy(() =>
  backgroundImport(() => import("@/components/rentals/TenantFixedAnswer"), "rentals-fixed-answer").catch((err: unknown) => {
    report(err, { severity: "warning", tags: { source: "CompletionChoiceSheet.tenantFixedAnswer" } });
    return { default: () => null };
  }),
);

interface CompletionChoiceSheetProps {
  open: boolean;
  jobId: string;
  jobTitle: string;
  helperId: string | null;
  helperName: string;
  userId: string;
  /** The helper's uploaded proof photos. Shown read-only on the choice
   *  screen: this sheet IS the release-the-money decision, and it used to ask
   *  for it with the evidence nowhere on screen — the card's PhotoProofGroup
   *  only rendered once status was already `completed`, i.e. after approval. */
  proofBeforeUrls?: string[];
  proofAfterUrls?: string[];
  /**
   * Board 65: the job price this confirm releases, in dollars. Passed only for
   * a one-Helpr job with no urgent bonus, where the job price IS what the
   * release pays out from; otherwise the sheet names no number.
   */
  jobPrice?: number | null;
  /** A crew job: the release pays every hired Helpr, so the note does not name one. */
  groupJob?: boolean;
  onClose: () => void;
  /** Called when the poster approves (path A) — parent runs the full
   *  complete-job flow (status transition + CompletionPrompts). */
  onConfirm: () => void;
  /** Called after a revision is submitted (path B) — parent refetches. */
  onRevisionSubmitted: () => void;
  /**
   * A3-8 (audit 11-01): "Something's not right" under the row opens this sheet straight at the fix form, so an unhappy
   * poster never has to tap Approve to complain. Default "choice" (the Approve tap).
   */
  startMode?: "choice" | "revision";
  /**
   * JOB-496 (owner Q7 A, audit 12-03): on a crew job "Something's not right" opens the problem report instead of the
   * fix form. The fix form told jobs.helper_id, which a crew never has, and no member could mark the fix done.
   */
  onReportProblem?: () => void;
  /**
   * JOB-309: a fix was asked for and the Helpr has not marked it done (workIsBackWithHelper). Approve stays live
   * (the poster may accept the work as it is), but the sheet must not say "<who> says it's done".
   */
  fixOwed?: boolean;
  /**
   * JOB-301: the release is running (the card's completingJobId). The sheet stays open reading "Releasing…" and
   * closes itself when the release finishes, instead of closing first and leaving a dead grey button.
   */
  busy?: boolean;
}

/** The same request as separate writes, for the minutes between the app shipping and rpc_request_fix reaching the database. */
async function requestFixBeforeRpc(ask: { jobId: string; userId: string; helperId: string | null | undefined; description: string; photos: string[] }) {
  const { error: revErr } = await supabase.from("job_revisions").insert({
    job_id: ask.jobId,
    requested_by: ask.userId,
    description: ask.description,
    photos: ask.photos,
    status: "pending",
  });
  if (revErr) throw revErr;
  // track_revision_scope_creep counts the request; .select("id") catches the zero-row update that returns no error.
  const { data, error } = await supabase
    .from("jobs")
    .update({ status: "revision_requested", revision_note: ask.description, revision_requested_at: new Date().toISOString() })
    .eq("id", ask.jobId)
    .select("id");
  unwrapMutation(
    { data, error },
    {
      action: "request this revision",
      rejectedMessage: "Couldn't send that. The job may already be done or cancelled. Refresh the page.",
      context: { jobId: ask.jobId },
    },
  );
  if (ask.helperId) await notifyJobParty({ user_id: ask.helperId, job_id: ask.jobId, template: "revision_requested" });
}

export function CompletionChoiceSheet({
  open,
  jobId,
  helperName,
  helperId,
  userId,
  proofBeforeUrls = [],
  proofAfterUrls = [],
  jobPrice = null,
  groupJob = false,
  jobTitle,
  onClose,
  onConfirm,
  onRevisionSubmitted,
  startMode = "choice",
  onReportProblem,
  fixOwed = false,
  busy = false,
}: CompletionChoiceSheetProps) {
  // Who the sheet is about. A crew job has no one `helper_id` (it is null), so naming that slot printed "Former
  // member says it's done" (audit 2026-10-28 A2-B7): the crew is named instead. Guard: src/test/crewCopyNamesTheCrew.test.tsx.
  const who = groupJob ? "Your crew" : helperName;
  const whoMid = groupJob ? "your crew" : helperName;
  // THE PHOTOS AS THEY ARE NOW (owner, 2026-10-23: the poster SEES the before and after photos before approving;
  // report "ben also did not receive any before or after pictures", Mow two lawns 7c6deb77). The card hands the
  // sheet the list it loaded, which can predate the Helpr's photos; the sheet reads the job's own columns when it
  // opens and shows those. Guard: src/test/approveSheetReadsThePhotos.test.tsx.
  const [fresh, setFresh] = useState<{ before: string[]; after: string[] } | null>(null);
  useEffect(() => {
    if (!open || groupJob) return;
    let live = true;
    void supabase
      .from("jobs")
      .select("proof_before_urls, proof_after_urls")
      .eq("id", jobId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) {
          report(error, { severity: "warning", tags: { source: "CompletionChoiceSheet.photos" }, context: { jobId } });
          return;
        }
        if (data) setFresh({ before: data.proof_before_urls ?? [], after: data.proof_after_urls ?? [] });
      });
    return () => { live = false; };
  }, [open, jobId, groupJob]);
  const beforeUrls = fresh?.before ?? proofBeforeUrls;
  const afterUrls = fresh?.after ?? proofAfterUrls;
  const [mode, setMode] = useState<"choice" | "revision">(startMode);
  // Each opening starts where the tap asked: the choice (Approve) or the fix form (Something's not right).
  useEffect(() => {
    if (open) setMode(groupJob ? "choice" : startMode);
  }, [open, startMode, groupJob]);
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setMode("choice");
    setDescription("");
    setPhotos([]);
    setSubmitting(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleConfirm = () => {
    if (busy) return;
    hapticMedium();
    onConfirm();
  };
  // JOB-301: close once the release this sheet started has finished (busy went true, then false).
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && open) handleClose();
    wasBusy.current = busy;
  }, [busy]);

  const handleRevisionSubmit = async () => {
    if (!description.trim()) {
      hapticError();
      toast.error("Describe what needs fixing so the Helpr knows where to start.");
      return;
    }
    hapticMedium();
    setSubmitting(true);
    try {
      // Upload photos. What lands in `job_revisions.photos` is the storage
      // PATH, never a signed URL: `proof-photos` is private, so this used to
      // mint a 365-day signed URL and write THAT down, and the `?token=` on
      // such a URL is a JWT carrying an `exp` — the row is correct the day it
      // is written and 400s forever after, with no error at write time and
      // none at read time. The helper would just see an empty box where the
      // photo of the thing they are being asked to fix should be. The path is
      // signed at display time instead (HelperRevisionCard, via
      // useProofPhotoUrls — src/lib/proofPhotoStorage.ts says why), the same
      // pattern PhotoProof.tsx uses for proof photos.
      // JOB-314: the up-to-3 photos upload together (Promise.all), not one after another, so a phone on cellular
      // is not left at "Sending…" for each photo in turn. Order is kept; a failed one is reported and skipped.
      const uploads = await Promise.all(photos.slice(0, 3).map(async (file): Promise<string | null> => {
        // Extension from the file's MIME type, never its name (docs/OPEN.md
        // LIVE DEFECT #5).
        const ext = storageExtFor(file, "jpg");
        // `<jobId>/revisions/…`, NOT `revisions/<jobId>/…`. The proof-photos
        // policies key on storage.foldername(name)[1], so the FIRST segment
        // must be either the caller's uid or a job they are party to. With
        // "revisions" in that slot it matched neither, so every revision photo
        // was rejected by RLS — and a bare `continue` swallowed it, so
        // a revision request was filed with zero evidence and the helper had
        // nothing to work from.
        //
        // Fourth instance of this exact bug: DisputeDialog documented fixing
        // it, ReviewForm and PhotoProof were fixed on 2026-08-31, and this one
        // survived because nothing in the repo checks upload paths against the
        // policy that governs them.
        const path = `${jobId}/revisions/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: upErr } = await supabase.storage.from("proof-photos").upload(path, file, { cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
        if (upErr) {
          report(upErr, { tags: { source: "CompletionChoiceSheet.uploadPhoto" } });
          return null;
        }
        return path;
      }));
      const photoPaths = uploads.filter((p): p is string => p !== null);
      const uploadFailed = photoPaths.length < uploads.length;

      // Tell the user if their evidence didn't attach. The revision request
      // still goes through — it is better than losing their written
      // description — but silently filing it with no photos left the helper
      // with nothing to act on and the poster believing they had sent proof.
      if (uploadFailed) {
        toast.error(
          photoPaths.length > 0
            ? "Some photos couldn’t be attached. Your note was still sent."
            : "Your photos couldn’t be attached. Your note was still sent.",
        );
      }

      // JOB-289: one call writes the request, moves the job and tells the Helpr, or does none of it.
      const { error: askErr } = await supabase.rpc("rpc_request_fix", {
        p_job_id: jobId,
        p_description: description.trim(),
        p_photos: photoPaths,
      });
      if (askErr && isMissingRpcNamed(askErr, "rpc_request_fix")) {
        await requestFixBeforeRpc({ jobId, userId, helperId, description: description.trim(), photos: photoPaths });
      } else if (askErr) {
        const refused = (await rpcErrorCode("rpc_request_fix", askErr)) ? rpcErrorMessage("rpc_request_fix", askErr) : null;
        if (refused) {
          // The server said no for a reason she can act on: say it, and leave what she typed.
          hapticError();
          toast.error(refused);
          return;
        }
        throw askErr;
      }

      hapticSuccess();
      // JOB-314: the sheet used to close with only a haptic. Say it was sent, to whom, and that the money stays held.
      confirmConsequential(revisionSentLine(groupJob ? null : helperName));
      reset();
      onClose();
      onRevisionSubmitted();
    } catch (err: unknown) {
      hapticError();
      report(err instanceof Error ? err : new Error(String(err)), {
        tags: { source: "CompletionChoiceSheet.submitRevision" },
      });
      toast.error("Couldn’t send that. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={() => { if (!busy) handleClose(); }}>
      {/* No bespoke padding or ground. `side="bottom"` is a centred modal at
          every width now, not a floor-anchored sheet, so the safe-area bottom
          inset each sheet had written differently is dead weight — and
          `.glass-modal` is THE popup surface. Shared `p-4 sm:p-5`, same ramp
          DialogContent uses. */}
      <SheetContent
        side="bottom"
        // Board 65 (lead, MUST): this sheet releases money. Initial focus goes to the sheet itself, never to
        // "Approve and release", so a stray Enter or Space at open cannot release the payment.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
      >
        {mode === "choice" ? (
          <>
            {/* Board 65: the Helpr's name, never he/she; the decision with its evidence on screen. */}
            <SheetHero title={fixOwed ? "Approve without the fix?" : `${who} says it's done`} />
            {fixOwed && (
              <p className="font-sans leading-snug text-ds-13 mb-3 font-semibold" style={{ color: "hsl(var(--amber-ink))" }} data-approve-fix-owed="">
                {who} hasn't marked the fix done yet. Approving releases the payment as it is.
              </p>
            )}

            {(beforeUrls.length > 0 || afterUrls.length > 0) && (
              <div className="space-y-1.5 mb-3" data-approve-photos="">
                <p className="font-sans leading-snug text-ds-12 text-muted-foreground">
                  {who}'s photos of the work.
                </p>
                <PhotoProofGroup
                  jobId={jobId}
                  beforeUrls={beforeUrls}
                  afterUrls={afterUrls}
                  canUpload={false}
                />
              </div>
            )}

            {/* PRO-01: the customer is asked before these photos can show on the Helpr's page. Saves on its own. */}
            <JobPhotoAsk jobId={jobId} enabled={open && (groupJob || afterUrls.length > 0)} className="mb-3" />

            <div className="space-y-3">
              {jobTitle && (
                <p className="rounded-2xl border border-border bg-card p-4 font-sans text-ds-16 font-bold leading-snug">{jobTitle}</p>
              )}
              {/* A money note (spec §3): tint + rust, the job price only (never the Helpr's take-home). */}
              <p className="rounded-ds-md p-3.5 font-sans text-ds-13 leading-snug text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }}>
                {/* JOB-299: a price on the button read as a new charge. Say it was paid at booking, that approving
                    charges nothing new, and the DAY the pay goes out (not "3 days after the job is approved"). */}
                You already paid{" "}
                {jobPrice ? <>the <strong className="tabular-nums" style={{ color: "hsl(var(--sienna-ink))" }}>${formatPriceExact(jobPrice)}</strong> job price </> : null}
                when you booked. Approving doesn't charge your card again: it releases that money to{" "}
                {groupJob ? "your Helprs" : helperName}, whose pay goes out {payoutDayLabel(standardPayoutAtIso(null)) ?? STANDARD_PAYOUT_PHRASE}. If something isn't right, tap "Something's not right" and the money stays held.
              </p>
              {/* JOB-461: approving does not end the Helpr Guarantee; say so before the tap (one-Helpr jobs only). */}
              {groupJob ? null : (
                <p className="font-sans text-ds-13 leading-snug text-muted-foreground" data-approve-guarantee="">
                  {wordInLang("jp.approveGuarantee", "Approved and then found a problem? You have 48 hours to tell us (Helpr Guarantee).")}
                </p>
              )}
              {/* Full width on the phone (board 65): the shell's commit button sizes to its label. */}
              <div className="flex flex-col [&>button]:w-full">
                <SheetPrimaryAction onClick={handleConfirm} disabled={busy}>
                  {busy ? "Releasing…" : releaseActionLabel(jobPrice)}
                </SheetPrimaryAction>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (groupJob) {
                    onClose();
                    onReportProblem?.();
                    return;
                  }
                  setMode("revision");
                }}
                className="w-full font-sans font-semibold"
                style={{ color: "hsl(var(--bark))" }}
              >
                {NOT_RIGHT_LABEL}
              </Button>
            </div>

            {/* BELOW the two choices, never above: it appears only once its
                chunk, the switch check and the read settle, and drawn above it
                pushed "Release Payment" into the place "Request a Revision"
                held a moment before (lh-money-escrow review of 3674fa1e4 #1). */}
            {open && (
              <Suspense fallback={null}>
                <TenantFixedAnswer jobId={jobId} userId={userId} />
              </Suspense>
            )}
          </>
        ) : (
          <>
            {/* Was a hand-copied title stack. Two problems it re-introduced:
                a rendered subtitle (removed app-wide by the 2026-07-25 "one
                main title" decision — copy a sighted user must read belongs in
                the BODY, which is where the "will be notified" line now sits),
                and a SECOND X glyph ~30px from the sheet's own close. Two
                adjacent Xs with different meanings, on the money-release path:
                one goes back a step, one abandons the flow. The back control is
                a left chevron now, which is what it always meant. */}
            <div className="flex items-start gap-2 mb-1">
              <Button
                type="button"
                variant="ghost"
                size="iconCompact"
                onClick={() => setMode("choice")}
                className="shrink-0 ctl-exit -ml-1.5"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                aria-label="Back to choices"
              >
                <ChevronLeft className="w-5 h-5" />
              </Button>
              <div className="flex-1 min-w-0">
                <SheetHero title="What needs fixing?" />
              </div>
            </div>
            <p
              className="font-sans leading-relaxed text-ds-13 mb-4"
              style={{ color: "hsl(var(--olivewood) / 0.85)" }}
            >
              {/* JOB-294: the real window (revision_deadline, 72 hours) and the real button. */}
              {who} gets your note right away and has 3 days to fix it and tap Mark fix done.
            </p>

            <div className="space-y-3">
              <Textarea
                aria-label="Describe what needs to be redone"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Please describe what needs to be redone or fixed…"
                rows={4}
                maxLength={1000}
                className="rounded-ds-md bg-background/60 border-border/60 focus-visible:bg-background focus-visible:border-primary/40 font-sans text-ds-14 leading-relaxed"
                autoFocus
              />

              {/* Photo attachments */}
              <div className="space-y-1.5">
                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {photos.map((file, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-1 text-ds-11 px-2 py-1 rounded-full"
                        style={{
                          background: "hsl(var(--bark) / 0.10)",
                          color: "hsl(var(--bark))",
                          border: "0.5px solid hsl(var(--bark) / 0.22)",
                        }}
                      >
                        <span className="truncate max-w-[120px] font-sans font-medium">{file.name}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="iconCompact"
                          onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))}
                          aria-label="Remove photo"
                          className="-my-2 -mr-2 [&_svg]:size-3"
                          style={{ color: "hsl(var(--burnt-sienna))" }}
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {photos.length < 3 && (
                  <label
                    className="inline-flex items-center gap-1.5 text-ds-12 font-sans font-semibold cursor-pointer active:opacity-70"
                    style={{ color: "hsl(var(--bark))" }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {photos.length === 0 ? "Add photos (optional, up to 3)" : "Add more"}
                    {/* SHO-283 guard fix: this display:none picker inside a label was off the keyboard path; the guard
                        missed it (its inline arrow ended the tag). The shared HiddenFileInput is sr-only and focusable. */}
                    <HiddenFileInput
                      accept="image/*"
                      multiple
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []).filter((f) => {
                          if (isAllowedUploadType(f, PROOF_PHOTO_TYPES)) return true;
                          toast.error(unsupportedUploadCopy(f, "a JPG, PNG, WebP or HEIC photo"));
                          return false;
                        });
                        setPhotos((prev) => [...prev, ...files].slice(0, 3));
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </div>

              {/* Warning about escrow hold */}
              <div
                className="rounded-ds-md px-3 py-2.5 flex items-start gap-2"
                style={{
                  background: "hsl(var(--amber-tint) / 0.07)",
                  border: "0.5px solid hsl(var(--amber-tint) / 0.22)",
                }}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "hsl(var(--amber-ink))" }} />
                <p
                  className="font-sans leading-snug text-ds-12"
                  style={{ color: "hsl(var(--olivewood) / 0.85)" }}
                >
                  Your money stays held until you tap Approve and release. If {whoMid} hasn't sent the fix 3 days from now, Helpr support steps in and decides.
                </p>
              </div>

              {/* ONE way back, not three (owner: "has 3 back options"). This
                  step used to offer a header chevron labelled "Back to
                  choices", a ghost "Back" button here that fired the exact same
                  `setMode("choice")`, and the dialog's own ✕ — two of which did
                  the same thing and the third did something else entirely.
                  The chevron stays (it is what says "you have drilled in"), the
                  ✕ stays (it closes the sheet, which is a different intent),
                  and the duplicate goes — which also leaves the footer as a
                  single unambiguous primary action. */}
              {/* The SHARED footer and the SHARED glossy primary. This was a
                  hand-rolled `flex` row holding a flat `--amber-solid` fill
                  that explicitly set `backgroundImage: "none"` — a seventh
                  primary colour in the app, and a flat one, against the
                  standing "primary controls are glossy, never flat" rule.
                  Asking for a revision is reversible, so it is the ordinary
                  primary. */}
              <SheetFooter className="pt-1">
                <SheetPrimaryAction
                  onClick={handleRevisionSubmit}
                  disabled={submitting || !description.trim()}
                >
                  {submitting ? "Sending…" : `Send to ${whoMid}`}
                </SheetPrimaryAction>
              </SheetFooter>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** JOB-314: the poster's confirmation once a fix request is sent. */
export function revisionSentLine(helperName: string | null): string {
  const first = (helperName ?? "").trim().split(/\s+/)[0];
  return first
    ? `Sent to ${first}. Your money stays held while they fix it.`
    : "Sent to your crew. Your money stays held while they fix it.";
}

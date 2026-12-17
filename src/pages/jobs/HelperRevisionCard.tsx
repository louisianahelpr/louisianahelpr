/**
 * HelperRevisionCard — warm amber card shown in the helper's job card
 * when the poster has submitted a revision request (job.status ===
 * 'revision_requested').
 *
 * Shows:
 *   • The revision description (and photos if present)
 *   • "I'll fix it" → sets revision status to 'accepted' + notifies poster
 *
 * ONE PRIMARY, NO TWIN. "Discuss" used to sit beside it as an equal-width
 * outline, navigating to `/messages?jobId=…&userId=…` — byte-for-byte the
 * destination ActiveJobSection's "Message" chip already goes to, on the same
 * card, ~40px below. Two controls, one destination, two names for it. The
 * chip stays (it is the route a helper who genuinely cannot continue needs);
 * the duplicate is gone. Owner, 2026-09-11: one primary + overflow.
 *
 * If the job_revisions read fails, the card falls back to the legacy
 * jobs.revision_note column (and reports the failure).
 */
import { useEffect, useState } from "react";
import { useProofPhotoUrls } from "@/hooks/useProofPhotoUrls";
import { confirmConsequential } from "@/lib/toastPolicy";
import { AlertTriangle, Check, ChevronDown, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { unwrapMutation } from "@/lib/mutationResult";
import { toast } from "sonner";
import { hapticSuccess, hapticError } from "@/lib/haptics";
import { notifyJobParty } from "@/lib/notifications";
import { report } from "@/lib/errorLogger";
import { JobStepPrimaryButton } from "../../components/job-card/JobActionRow";
import { JobStepRowSlot, useInJobStepRow } from "../../components/job-card/jobStepRow";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";

interface HelperRevisionCardProps {
  jobId: string;
  posterId: string | null;
  /** JOB-305: the tips name the person who posted the job ("Message Sam"); null falls back to the role words. */
  posterFirst?: string | null;
  /** Legacy fallback: the revision_note column on jobs */
  legacyRevisionNote: string | null;
  onAccepted: () => void;
  /**
   * Whether the helper has ACCEPTED the revision, reported upward on every
   * load and on the accept tap.
   *
   * "Mark fixed" is the parent's control but it is this card's state that
   * decides whether it may exist: showing both at once was the competing pair
   * the owner named ("Mark fixed appears ONLY after they have accepted"), and
   * the acceptance flag lives here because this is the component that reads
   * `job_revisions.status`.
   */
  onAcceptedChange?: (accepted: boolean) => void;
  /** JOB-319: the poster's first name ("" when unknown), so the header says who asked. */
  posterFirst?: string;
}

/** Stable empty array: a fresh `[]` each render would be a new identity, and
 *  while useProofPhotoUrls is content-keyed against exactly that, there is no
 *  reason to hand it churn. */
const EMPTY_PHOTOS: string[] = [];

interface RevisionRow {
  id: string;
  description: string;
  photos: string[] | null;
  status: string;
}

/** The "How to handle this well" tips (JOB-305), naming the poster when known. */
export function revisionTips(posterFirst: string | null): string[] {
  const who = (posterFirst ?? "").trim();
  const them = who || "the person who posted this job";
  const They = who || "They";
  return [
    `Add a photo with the "Add photo of the fix" button. It goes on the job, where ${them} checks it before paying.`,
    `Not sure what they mean? Message ${them}.`,
    `Don't agree with the request? Message ${them}, or tap More > Report a problem and our team will look.`,
    `When it's fixed, tap Mark fixed. ${They} then ${who ? "has" : "have"} 3 days to check it.`,
  ];
}

export function HelperRevisionCard({
  jobId,
  posterId,
  legacyRevisionNote,
  onAccepted,
  onAcceptedChange,
  posterFirst = null,
  posterFirst = "",
}: HelperRevisionCardProps) {
  const [revision, setRevision] = useState<RevisionRow | null>(null);
  const [accepting, setAccepting] = useState(false);
  /** Inside the helper's step card, "I'll fix it" is that card's primary and
   *  renders in its one action row (owner, 2026-09-14, VN-21). */
  const inStepRow = useInJobStepRow();
  /**
   * `job_revisions.photos` holds storage PATHS in a private bucket, so the
   * renderable URL is minted HERE, for this view, with a ten-minute ticket —
   * never written down (see src/lib/proofPhotoStorage.ts). Called before the
   * `if (!revision)` early return below, because a hook cannot be conditional;
   * an empty array is the no-photos case and costs nothing. Legacy full signed
   * URLs still resolve, so any row written before this shipped renders too.
   */
  const photoUrls = useProofPhotoUrls(revision?.photos ?? EMPTY_PHOTOS);
  // Owner 11-13: a revision photo opens in the app's own viewer, never the signed URL in Safari.
  const { open: openPhoto, viewer: photoViewer } = useInAppPhotoViewer(photoUrls, photoUrls.map((_, i) => `Revision photo ${i + 1}`));

  useEffect(() => {
    // Try to load from the formal table; fall back to the legacy note.
    // `pending` OR `accepted`, not pending alone. This read used to filter to
    // pending only, so the moment the helper tapped "I'll fix it" the accepted
    // row stopped matching, the next render fell through to the legacy
    // `jobs.revision_note` (which the poster's request also writes) and the
    // card came back as a brand-new pending request: same amber box, same
    // live "I'll fix it" button, and every further tap sent the poster another
    // "Helpr acknowledged the revision" notification without touching a row.
    // Measured 2026-09-07 on the [SWEEP] patio job: job_revisions.status was
    // `accepted` while the screen still offered to accept it.
    supabase
      .from("job_revisions")
      .select("id, description, photos, status")
      .eq("job_id", jobId)
      .in("status", ["pending", "accepted"])
      .order("created_at", { ascending: false })
      .limit(1)
      .then(({ data, error }) => {
        if (error) {
          report(error, { tags: { source: "HelperRevisionCard.load" } });
          // Fall back to the legacy note
          if (legacyRevisionNote) {
            setRevision({
              id: "legacy",
              description: legacyRevisionNote,
              photos: null,
              status: "pending",
            });
          }
          return;
        }
        if (data && data.length > 0) {
          setRevision(data[0] as RevisionRow);
        } else if (legacyRevisionNote) {
          setRevision({
            id: "legacy",
            description: legacyRevisionNote,
            photos: null,
            status: "pending",
          });
        }
      });
  }, [jobId, legacyRevisionNote]);

  // Single source: whatever the loaded/optimistic row says, the parent hears.
  const acknowledgedNow = revision?.status === "accepted";
  useEffect(() => {
    onAcceptedChange?.(acknowledgedNow);
    // `onAcceptedChange` is intentionally out of the dep list — call sites pass
    // an inline arrow, and including it re-fires this on every parent render.
     
  }, [acknowledgedNow]);

  const handleAccept = async () => {
    setAccepting(true);
    try {
      // Update the formal table if this isn't a legacy fallback
      if (revision?.id && revision.id !== "legacy") {
        // .select("id"): acknowledging a revision that matches zero rows returns
        // error === null, and the poster would be told the Helpr had seen a
        // request the revision row still shows as open.
        const { data: rows, error } = await supabase
          .from("job_revisions")
          .update({ status: "accepted" })
          .eq("id", revision.id)
          .select("id");
        if (error) throw error;
        // A null error is not a write: it must have moved a row.
        unwrapMutation(
          { data: rows, error: null },
          {
            action: "acknowledge this revision",
            rejectedMessage: "This revision couldn't be acknowledged — it may have already been resolved. Refresh the page.",
            context: { revisionId: revision.id },
          },
        );
      }

      // Notify the poster — only when a job_revisions row was acknowledged
      // above. The server proves the notice against that row (Q307); the
      // legacy revision_note fallback records nothing, so there is no event
      // to announce and the send would only come back 409.
      if (posterId && revision?.id && revision.id !== "legacy") {
        // Server-built copy (Q223).
        await notifyJobParty({ user_id: posterId, job_id: jobId, template: "revision_acknowledged" });
      }

      hapticSuccess();
      // Flip the card's own copy of the row: the parent's refetch is what
      // eventually re-reads it, and under load that has taken 10s+, during
      // which the button read "I'll fix it" again as if nothing had happened.
      setRevision((r) => (r ? { ...r, status: "accepted" } : r));
      confirmConsequential("Got it — the person who posted this job knows you'll fix it. Tap Mark fixed when it's done.");
      onAccepted();
    } catch (err: unknown) {
      hapticError();
      report(err instanceof Error ? err : new Error(String(err)), {
        tags: { source: "HelperRevisionCard.accept" },
      });
      toast.error("Couldn't update the revision status. Please try again.");
    } finally {
      setAccepting(false);
    }
  };

  if (!revision) return null;
  // Acknowledged already — the row says so (or this tap just did). The
  // control becomes a receipt, not a button: the only next step is Mark
  // Fixed, which ActiveJobSection renders directly under this card.
  const acknowledged = acknowledgedNow;

  return (
    <div
      className="rounded-ds-md p-3 space-y-2.5"
      style={{
        background: "hsl(var(--amber-tint) / 0.09)",
        border: "0.5px solid hsl(var(--amber-tint) / 0.28)",
        boxShadow: "inset 0 1px 1px 0 rgba(255,255,255,0.45)",
      }}
    >
      {/* Header */}
      <div>
        <span
          className="font-sans uppercase inline-flex items-center gap-1.5 text-ds-10"
          style={{ color: "hsl(var(--amber-ink))", letterSpacing: "0.18em" }}
        >
          <AlertTriangle className="w-3 h-3" />
          Revision requested
        </span>
        <p
          className="font-display font-bold leading-snug mt-0.5 text-ds-15"
          style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.012em" }}
        >
          {/* JOB-319: who asked, and no "small" (the size is theirs to judge, not ours). */}
          {posterFirst ? `${posterFirst} asked for a fix` : "A fix was requested"}
        </p>
      </div>

      {/* Description */}
      <p
        className="font-sans leading-relaxed text-ds-13"
        style={{ color: "hsl(var(--olivewood) / 0.85)" }}
      >
        "{revision.description}"
      </p>

      {/* JOB-319: a Helpr who disagrees has a stated path before any dispute. */}
      <p className="font-sans leading-snug text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.75)" }}>
        Don't agree? Message {posterFirst || "them"} about it first. If you still can't agree, tap Report a problem and our team will look.
      </p>

      {/* Photos */}
      {revision.photos && revision.photos.length > 0 && (
        <div className="flex gap-1.5 flex-wrap">
          {revision.photos.map((_, i) => {
            // Still being signed (or unsignable): the tile keeps its place and
            // its size rather than collapsing the row or flashing alt text.
            const url = photoUrls[i];
            if (!url) {
              return (
                <span
                  key={i}
                  aria-hidden="true"
                  className="w-14 h-14 rounded-ds-sm overflow-hidden border border-border/40 bg-muted/40"
                />
              );
            }
            return (
              <PhotoOpenButton
                key={i}
                aria-label={`Open revision photo ${i + 1}`}
                onClick={(e) => { e.stopPropagation(); openPhoto(i); }}
                className="w-14 h-14 rounded-ds-sm overflow-hidden border border-border/40 active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img src={url} alt={`Revision photo ${i + 1}`} className="w-full h-full object-cover" />
              </PhotoOpenButton>
            );
          })}
          <span className="contents" onClick={(e) => e.stopPropagation()}>{photoViewer}</span>
        </div>
      )}

      {/* Dispute-avoidance tips — collapsible to keep the card compact */}
      <details className="group text-left text-ds-12">
        <summary
          className="cursor-pointer select-none font-medium list-none flex items-center gap-1"
          style={{ color: "hsl(var(--amber-ink))", opacity: 0.75 }}
        >
          <ChevronDown className="w-3 h-3 transition-transform group-open:rotate-180" />
          How to handle this well
        </summary>
        <ul
          className="mt-1.5 space-y-1 pl-1"
          style={{ color: "hsl(var(--olivewood) / 0.8)", lineHeight: 1.55 }}
        >
          {/* JOB-305: the photo goes on the JOB (the approve sheet reads proof_after_urls, never chat), and the
              steps name the real buttons. */}
          {revisionTips(posterFirst).map((tip) => <li key={tip}>• {tip}</li>)}
        </ul>
      </details>

      {/* Actions — ONE. See the header note on the removed "Discuss" twin.

          IN A STEP CARD (owner, 2026-09-14, VN-21: "can all the buttons be on 1
          row like i'll fix it, message etc"): the accept is the card's primary,
          so it renders in the card's single action row beside Message — in the
          row's dark green, the one primary surface every step shares — while
          this amber box keeps the request itself. Once accepted there is no
          control left to draw here: the row's next primary is "Mark fixed",
          which RevisionStep offers from exactly that moment (and the accept
          tap already confirmed with a toast). The "On it" receipt below is
          the out-of-card rendering only. */}
      {inStepRow ? (
        !acknowledged && (
          <JobStepRowSlot slot="primary">
            <JobStepPrimaryButton
              icon={Wrench}
              label={accepting ? "Saving…" : "I'll fix it"}
              onClick={() => { void handleAccept(); }}
              disabled={accepting}
            />
          </JobStepRowSlot>
        )
      ) : (
      <div className="pt-0.5">
        <Button
          size="sm"
          className="w-full"
          onClick={handleAccept}
          disabled={accepting || acknowledged}
          aria-disabled={acknowledged || undefined}
          style={{
            background: "hsl(var(--amber-solid))",
            backgroundImage: "none",
            border: "1px solid hsl(var(--amber-solid))",
            color: "white",
            boxShadow: "0 1px 2px hsl(var(--amber-solid) / 0.18), 0 4px 12px -4px hsl(var(--amber-solid) / 0.28)",
          }}
        >
          {acknowledged ? <Check className="w-3.5 h-3.5 mr-1" /> : <Wrench className="w-3.5 h-3.5 mr-1" />}
          {acknowledged ? "On it" : accepting ? "Saving…" : "I'll fix it"}
        </Button>
      </div>
      )}
    </div>
  );
}

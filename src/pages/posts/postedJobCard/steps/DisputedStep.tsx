import { useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, DollarSign, History, Image, LifeBuoy, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { CrewReportSides } from "@/components/job-card/CrewReportSides";
import { disputeReasonShown } from "@/components/job-card/crewSidesData";
import { wordInLang } from "@/lib/i18n/inLang";
import { JobActionChip, JobStepPrimaryButton } from "../../../../components/job-card/JobActionRow";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { PhotoProofDialog, PhotoProofRequirementNote } from "@/components/PhotoProof";
import DeadlineCountdown from "@/components/job-card/DeadlineCountdown";
import { posterDisputeControls } from "../posterDisputeControls";
import { disputeSupportSubject } from "@/lib/supportSubject";
import type { PosterStepCtx } from "./posterStepContract";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";

/**
 * POSTER STEP 5 — disputed.
 *
 * The mirror of the helper's DisputedSection, in the same shell and the same
 * slot order, so the two ends of one dispute finally read as one screen from
 * both sides: banner in `header`, the money move as the ONE `primary`, and
 * Photos / Timeline / Message / Contact admin in the row. (The evidence used
 * to fill `ask` as a panel above the row — owner item 10, 2026-09-19 made
 * "before & after pictures" a button on the row like the rest.)
 *
 * ONE CHANGE OF STRUCTURE, deliberately: Resolve & Pay and Escalate used to be
 * a 2-up row of their own ABOVE a second 3-up row — two action rows in one
 * state, which is the variation this whole pass exists to remove. Resolve & Pay
 * is the money move and is now the step's single primary, leading the one row
 * (owner, 2026-09-14, VN-21); Escalate joins the row, beside the other two ways of involving somebody else. Same
 * handlers, same confirms, same gates (`canResolve` / `canEscalate`) — only the
 * arrangement moved.
 */
/** JOB-488: "Jolie's side", as the Helpr's own card names the other side; "Their side" with no name. */
export function helprSideLabel(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first && first !== "Helpr" ? `${first}'s side` : "Their side";
}

export function DisputedStep(ctx: PosterStepCtx) {
  const [photosOpen, setPhotosOpen] = useState(false);
  const {
    job,
    userId,
    helperNames,
    navigate,
    onViewDispute,
    disputeActing,
    resolveConfirmOpen,
    setResolveConfirmOpen,
    escalateConfirmOpen,
    setEscalateConfirmOpen,
    escalateDispute,
    resolveDisputeAndRelease,
  } = ctx;

  // Controls AND the sentences that describe them come from ONE call — they
  // used to be computed in two places and drifted, promising posters controls
  // they did not have. See posterDisputeControls.ts.
  const { disputeStatus, awaitingAdmin, showDeadline, canResolve, canEscalate, consequenceText, policyText } =
    posterDisputeControls(job, userId);
  const isDisputer = !!job.disputed_by && job.disputed_by === userId;
  const { t } = useLanguage();
  // Work not marked done has nothing to release: closing the report only takes it back (rpc_withdraw_dispute, JOB-288).
  const takesBack = !job.helper_completed_at;
  const crew = !!job.is_group_job;
  const hasProof = (job.proof_before_urls?.length ?? 0) > 0 || (job.proof_after_urls?.length ?? 0) > 0;

  const header = (
    <>
      {/* ONE calm box (spec v2, audit #6): no red box, no pink box inside it. The alert colour is the
          icon alone; "the money stays held" is already the tracker's line, so it is not said twice. */}
      <div className="p-3 rounded-ds-sm border border-border bg-card">
        <p className="text-ds-13 text-foreground font-semibold flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 text-[hsl(var(--alert-ink))]" aria-hidden />
          {/* JOB-471: nobody at Helpr reviews it until it is escalated, so it reads "Dispute open" until then. */}
          {disputeStatus === "escalated"
            ? t("jw.dispute.posterWithTeam")
            : disputeStatus === "resolved"
              ? "Dispute resolved"
              : t("jw.dispute.openTitle")}
        </p>
        {awaitingAdmin && (
          <p className="text-ds-12 text-muted-foreground mt-1">
            Our team is deciding this dispute. You'll be told the outcome, and nothing is charged or released until then.
          </p>
        )}
        {/* JOB-488: the poster, whose money is held, reads this at a readable size (13 px body, 12 px labels). */}
        {job.dispute_reason && <p className="text-ds-13 text-muted-foreground mt-1">"{disputeReasonShown(job.dispute_reason)}"</p>}
        {/* JWO-23: what the poster said about one member, and what the crew wrote back. */}
        {job.is_group_job && <div className="mt-2"><CrewReportSides jobId={job.id} isPoster open={disputeStatus !== "resolved"} /></div>}
        {/* JOB-456: the poster who did not file adds their side and photos in the dispute itself. */}
        {!isDisputer && disputeStatus !== "resolved" && (
          <Button type="button" size="sm" variant="ghost" className="mt-1 -ml-3 gap-1.5" onClick={() => onViewDispute(job)}>
            <Camera className="w-4 h-4" aria-hidden /> {t("jw.dispute.addSideAndPhotos")}
          </Button>
        )}
        {job.dispute_helper_response && (
          <div className="mt-2 p-2 rounded bg-muted/50">
            <p className="text-ds-12 text-muted-foreground font-semibold">{helprSideLabel(job.helper_id ? helperNames[job.helper_id] : null)}</p>
            <p className="text-ds-13 text-foreground mt-0.5">"{job.dispute_helper_response}"</p>
          </div>
        )}
        {showDeadline && job.dispute_deadline && (
          <div className="mt-2 space-y-1">
            {/* A clock line, not a second box. */}
            <DeadlineCountdown compact deadline={job.dispute_deadline} expiredText="Deadline passed: our team is deciding" consequenceText="left" />
            {/* Derived from the controls actually on this card, not from the
                happy path — each wording names only moves THIS poster can make,
                and every one still answers "what happens if I do nothing". */}
            {/* Only while the clock runs: past it, the line above says the payment is releasing. */}
            {new Date(job.dispute_deadline).getTime() > Date.now() && <p className="text-ds-12 text-muted-foreground">{consequenceText}</p>}
          </div>
        )}
      </div>
      {/* Static fallback ONLY when there is no live deadline to count: with
          `dispute_deadline` present the countdown above says all of this with a
          live number, and the box was the same sentence twice. */}
      {!showDeadline && !awaitingAdmin && (
        <div className="p-2 rounded-ds-sm bg-card">
          {/* ONE hour literal in this file — the window is stated once as a
              shared prefix and the branches say only what THIS poster can do
              inside it. Three copies of "72 hours" in one paragraph would also
              trip escrowTiming.copyParity.test.ts. */}
          <p className="text-ds-13 text-muted-foreground leading-relaxed">
            <strong>Policy:</strong> {policyText} You have 72 hours; if nobody settles it, our team decides and the payment stays on hold until then.
          </p>
        </div>
      )}
    </>
  );

  return (
    <JobStepCard
      side="poster"
      step="disputed"
      /* Q1082 (owner 2026-10-05): Message stays on screen at every width. */
      soloChipKey="message"
      primaryInMenu
      header={header}
      primary={
        /* "Mark Resolved" was a lie of omission: one tap released the ENTIRE
           escrow, and neither the label nor the spoken name mentioned money. It
           is named for its consequence and confirms before it moves anything. */
        /* It leads the card's ONE action row in the row's dark green (owner,
           2026-09-14, VN-21), Escalate / Timeline / Message / Contact admin
           beside it. Still confirms before anything moves. */
        canEscalate && canResolve ? (
          <JobStepPrimaryButton
            icon={CheckCircle2}
            label={takesBack ? wordInLang("jw.crewTakeBack", "Take it back") : "Close and release"}
            ariaLabel={takesBack
              ? crew ? wordInLang("jw.crewTakeBackAria", "Take this report back. Your crew carries on") : wordInLang("jw.takeBackAria", "Take this report back. The job carries on")
              : "Close and release: close this dispute and release the payment to your Helpr"}
            disabled={disputeActing}
            onClick={(e) => {
              e.stopPropagation();
              setResolveConfirmOpen(true);
            }}
          />
        ) : null
      }
      notice={
        /* The red requirement line survives the move to a chip. Item 10 sent
           the photo PANEL away, and the dialog that replaced it shows photos
           and nothing else — so this card, of all cards, lost the sentence
           saying the proof is short. A poster deciding a dispute is deciding on
           exactly that. It renders itself only when the proof is actually
           missing, so it is mounted unconditionally. */
        /* AUDIENCE: the poster (owner, 2026-09-19). This printed the HELPER's
           sentence — "Before & after photos are required — they're the proof
           that releases YOUR payment" — on the screen of the person the money
           leaves, next to a row with no way to file a photo, because the
           poster is not who uploads work proof. The rule and the missing-proof
           test are untouched (one definition, src/lib/photoProofPolicy.ts);
           only the sentence is aimed at the reader. The control that satisfies
           it is on the Helpr's card, which carries this chip on its disputed
           AND revision steps as of today. */
        <PhotoProofRequirementNote
          audience="poster"
          budget={job.budget}
          beforeUrls={job.proof_before_urls || []}
          afterUrls={job.proof_after_urls || []}
        />
      }
      actions={[
        canEscalate ? (
          <JobActionChip
            key="escalate"
            icon={AlertTriangle}
            label="Ask support to decide"
            ariaLabel="Ask support to decide — send this dispute to Helpr support for a decision"
            tone="danger"
            disabled={disputeActing}
            onClick={(e) => {
              e.stopPropagation();
              setEscalateConfirmOpen(true);
            }}
          />
        ) : null,
        /* THE PROOF PHOTOS, on the row (owner item 10, 2026-09-19). They used
           to be a two-column panel above it, gated on
           `poster_confirmed_working_at`; the chip is gated on there being
           photos instead, because a chip is a tap and an empty gallery is a
           dead end. NOTE what that drops with the panel: its red "before &
           after photos are required" line, which appeared when a disputed job
           was missing required proof. Reported, not re-invented — the dialog
           this opens shows the photos and nothing else (PhotoProofDialog). */
        hasProof ? (
          <JobActionChip
            key="photos"
            icon={Image}
            label="Photos"
            ariaLabel="Photos — the before and after proof photos filed on this job"
            tone="neutral"
            onClick={() => setPhotosOpen(true)}
          />
        ) : null,
        /* Distinct ICONS for the three non-message chips (was one
           AlertTriangle each). Three identical triangles were three buttons
           nobody could tell apart — which mattered doubly while this row went
           icon-only at 375, and still matters now that it never does
           (2026-09-19: a chip that cannot show its label leaves the row). */
        <JobActionChip
          key="timeline"
          icon={History}
          label="See the dispute"
          ariaLabel="See the dispute: this dispute's full history so far, and a place to add your proof"
          tone="neutral"
          onClick={() => onViewDispute(job)}
        />,
        <JobActionChip
          key="message"
          icon={MessageSquare}
          label="Message"
          ariaLabel="Message Helpr"
          tone="message"
          onClick={() => navigate(job.helper_id ? `/messages?jobId=${job.id}&userId=${job.helper_id}` : "/messages")}
        />,
        <JobActionChip
          key="admin"
          icon={LifeBuoy}
          label="Helpr support"
          ariaLabel="Helpr support — talk to Helpr support about this dispute"
          tone="neutral"
          /* CARRIES THE JOB — `?topic=` and `?subject=` are the two params
             Support.tsx reads, and it carries the job TITLE plus a short id
             rather than a bare UUID nobody recognises. */
          onClick={() => navigate(`/support?topic=report&subject=${encodeURIComponent(disputeSupportSubject(job))}`)}
        />,
      ]}
      dialogs={
        <>
          <PhotoProofDialog
            open={photosOpen}
            onOpenChange={setPhotosOpen}
            beforeUrls={job.proof_before_urls || []}
            afterUrls={job.proof_after_urls || []}
          />
          {canEscalate ? (
          <>
            {/* Gated alongside its control: a confirm whose primary action the
                server would refuse must not be reachable at all. */}
            {canResolve && takesBack && (
              <BrandConfirmDialog
                open={resolveConfirmOpen}
                onOpenChange={setResolveConfirmOpen}
                title={wordInLang("jw.crewTakeBackTitle", "Take this report back?")}
                description={crew
                  ? wordInLang("jw.crewTakeBackBody", "Your crew carries on as if you never reported it. Each part that's done is approved and paid on its own day, the same as before.")
                  : wordInLang("jw.takeBackBody", "The job carries on as if you never reported it. Your payment stays on hold until your Helpr marks it done and you approve.")}
                primaryLabel={wordInLang("jw.crewTakeBack", "Take it back")}
                primaryTone="bark"
                primaryDisabled={disputeActing}
                onPrimary={() => { void resolveDisputeAndRelease(); }}
                secondaryLabel={wordInLang("jw.crewKeepReport", "Keep it open")}
              />
            )}
            {canResolve && !takesBack && (
              <BrandConfirmDialog
                open={resolveConfirmOpen}
                onOpenChange={setResolveConfirmOpen}
                title="Release the payment?"
                description={(() => {
                  // helperNames values are abbreviated ("Hallie H.") and end in
                  // a period whenever the surname is an initial, so a
                  // hard-coded ". You can't" rendered "Hallie H.. You can't".
                  // Q369: a disputed job had a Helpr; NULL means they deleted their account.
                  const who = job.helper_id ? helperNames[job.helper_id] || "your Helpr" : `a ${FORMER_MEMBER_LABEL.toLowerCase()}`;
                  const sentence = `Resolving this dispute closes it and releases the full amount held for this job to ${who}`;
                  return `${sentence.endsWith(".") ? sentence : sentence + "."} You can't reopen this dispute afterwards.`;
                })()}
                callout={{ icon: DollarSign, text: "This moves real money. Only resolve if the issue is actually fixed." }}
                primaryLabel="Release payment"
                primaryTone="sienna"
                primaryDisabled={disputeActing}
                onPrimary={() => { void resolveDisputeAndRelease(); }}
                secondaryLabel="Cancel"
              />
            )}
            <BrandConfirmDialog
              open={escalateConfirmOpen}
              onOpenChange={setEscalateConfirmOpen}
              title="Ask Helpr support to decide?"
              description="Our team will look at the dispute and decide the outcome. Nothing is charged or released until they do, and you won't be able to settle it yourself afterwards."
              callout={{ icon: AlertTriangle, text: "Use this when you and your Helpr can't settle it between you." }}
              primaryLabel="Ask support to decide"
              primaryTone="sienna"
              primaryDisabled={disputeActing}
              onPrimary={() => { setEscalateConfirmOpen(false); void escalateDispute(); }}
              secondaryLabel="Cancel"
            />
          </>
          ) : null}
        </>
      }
    />
  );
}

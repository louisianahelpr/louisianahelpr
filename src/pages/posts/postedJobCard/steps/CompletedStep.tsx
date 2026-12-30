import { lazy, Suspense, useContext, useState } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";
import { DollarSign, CheckCircle2, Star, RotateCcw, Image, CalendarPlus, Tag, ShieldCheck, Receipt } from "lucide-react";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobStepMenuContext } from "@/components/job-card/jobStepMenu";
import { Button } from "@/components/ui/button";
import { JobActionChip, JobStepPrimaryButton } from "../../../../components/job-card/JobActionRow";
import { PhotoProofDialog } from "@/components/PhotoProof";
import type { PosterStepCtx } from "./posterStepContract";
import { reviewWindowOpen } from "@/lib/reviewWindow";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { useAgeGate } from "@/hooks/useAgeGate";
import { bookAgainLabel, bookAgainLink } from "@/lib/bookAgain";
import { isSellForMeJob, SELL_FOR_ME_LISTINGS_PATH } from "@/lib/declutter/sellForMe";
import { HaulAwayProbe } from "@/components/declutter/DeclutterJobOrigin";
import { askForFixPath, DoneCardGuaranteeLine, useDoneCardGuarantee } from "./DoneCardGuarantee";
import { wordInLang } from "@/lib/i18n/inLang";
import { endSentence } from "@/lib/utils";
import { tipsNotReadyLine, useHelprTakesTips, useTipWaitsOnId } from "@/hooks/useHelprTakesTips";

/** SPQ-03: "See your review" is a tap away, so its dialog (12 KB gz) is not part of the job page. */
const YourReviewDialog = lazy(() => loadModule(() => import("./YourReviewDialog"))
  .then((m) => (m ? { default: m.YourReviewDialog } : untilReload())));

/** wordInLang fills no {name} in the English it falls back to, so the name goes in here, once, in either language. */
const withName = (line: string, name: string) => line.replace("{name}", name);
const tipForLabel = (name: string) => withName(wordInLang("jw.page.tipFor", "Add a tip for {name} (optional)"), name);

/**
 * POSTER STEP 4 — done.
 *
 * Nothing is being asked and nothing is primary: the job is over and every
 * remaining control is optional. So this state is a review surface plus one
 * row — Tip · Review · Book <Helpr> again.
 *
 * No Dispute and no Report Job here (owner rule, 2026-09-14, VN-28: "they
 * can't report a job once it's done"). This reverses the earlier 7-day
 * post-completion dispute window and the Done-tab Report Job chip.
 *
 * The proof is a BUTTON on that row now, not a panel above it (owner item 10,
 * 2026-09-19: "before & after pictures" goes on the same row as the other
 * action buttons). It still renders only when there ARE photos (owner: "move
 * to the collapsed part") — an empty group printed two rows of chrome to
 * report an absence, and an empty gallery behind a chip would be a dead tap.
 */
/**
 * One crew member's tip row (Q709(c)). F29 per member: a member whose payout
 * setup is not finished cannot receive a tip (create-payment refuses it), so
 * their row offers none and says why in the same line the single-Helpr card
 * uses (useHelprTakesTips; unknown keeps the Tip offered).
 */
function CrewTipRow({ member: m, onTip }: { member: { id: string; name: string; tipped: boolean }; onTip: () => void }) {
  const takesTips = useHelprTakesTips(m.id, !m.tipped);
  const waitsOnId = useTipWaitsOnId(m.id, !m.tipped);
  if (!m.tipped && takesTips === false) {
    return (
      <li className="space-y-0.5">
        <span className="block text-ds-13 text-foreground truncate">{m.name}</span>
        <p className="text-ds-12 text-muted-foreground" data-testid="tips-not-ready">{tipsNotReadyLine(m.name, waitsOnId)}</p>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="text-ds-13 text-foreground truncate min-w-0 flex-1">{m.name}</span>
      {/* The row chip is w-full by design (it shares a row); here it
          sits beside a name, so it gets the width of one row slot. */}
      <div className="w-[5.5rem] shrink-0">
        {m.tipped ? (
          <JobActionChip
            icon={CheckCircle2}
            label="Tipped"
            ariaLabel={`Tipped — you already tipped ${m.name}`}
            tone="done"
            disabled
            onClick={() => {}}
          />
        ) : (
          <JobActionChip
            icon={DollarSign}
            label="Tip"
            ariaLabel={`Tip ${m.name}`}
            tone="boost"
            onClick={onTip}
          />
        )}
      </div>
    </li>
  );
}

export function CompletedStep({
  job,
  userId,
  helperNames,
  completedJobMeta,
  navigate,
  onTip,
  onReview,
}: PosterStepCtx) {
  const [photosOpen, setPhotosOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // Q1586(c): Hire again / Re-Post start a post; greyed out under 18, a tap says why.
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  const meta = completedJobMeta[job.id];
  const hasTipped = meta?.tipped;
  const hasReviewed = meta?.reviewed;
  // Q369: a completed job always had a Helpr; a NULL helper_id is one who
  // deleted their account (jobs_helper_id_fkey ON DELETE SET NULL).
  const helperName = job.helper_id ? helperNames[job.helper_id] || "Helpr" : FORMER_MEMBER_LABEL;
  // A crew has no lead (Q407): the poster reviews each member, one at a time,
  // and the chip names the next one. `reviewed` means every member is done.
  const crew = job.is_group_job === true;
  // DEC-534: a haul-away job is booked from its listings (/post-job?haulAway=), never copied as a plain moving job.
  const [haulAway, setHaulAway] = useState(false);
  const nextCrewMember = crew ? meta?.crewToReview?.[0] : undefined;
  const reviewName = crew ? nextCrewMember?.name ?? "your crew" : helperName;
  // The Review button on a crew names the crew it belongs to, not only the next member (audit 2026-10-28 A2-C35:
  // its name read "leave a review for Eli" on a three-person crew). Guard: src/test/crewCopyNamesTheCrew.test.tsx.
  const crewLeft = meta?.crewToReview?.length ?? 0;
  const reviewAria = crew && nextCrewMember
    ? `Leave a review: review your crew, one at a time, ${nextCrewMember.name} next${crewLeft > 1 ? `, ${crewLeft} left` : ""}`
    : `Leave a review for ${reviewName}`;
  const hasProof = (job.proof_before_urls?.length ?? 0) > 0 || (job.proof_after_urls?.length ?? 0) > 0;
  // Q709(c), owner 2026-10-05: a crew is tipped member by member, ONE Tip per
  // member row, each showing "Tipped" once that member has been tipped (like
  // the Review button's per-member state). The server takes the member's id
  // (create-payment refuses a crew tip without one).
  const crewTips = crew ? meta?.crewTips ?? [] : [];
  // F29 (audit 2026-10-28): a Helpr whose payout setup is not finished cannot
  // receive a tip (create-payment refuses it). Decided here, from the same
  // fact the hire row's Select reads, so the Tip is never offered and refused.
  // JOB-391: no tip for a Helpr who deleted their account (helper_id NULL); create-payment refuses it at the last tap.
  const tipOpen = !crew && !hasTipped && !!job.helper_id;
  const takesTips = useHelprTakesTips(job.helper_id, tipOpen);
  const waitsOnId = useTipWaitsOnId(job.helper_id, tipOpen);
  const offerTip = tipOpen && takesTips !== false;
  // JOB-461: the 48-hour Helpr Guarantee on the Done card too, not only on /jobs/:id (null: nothing to offer).
  const guaranteeBy = useDoneCardGuarantee(job, userId);

  // Approving completion leaves the job at 'payout_pending' until the transfer
  // settles, so gating Review on 'released' hid it during exactly the window
  // when the app auto-opens the rating sheet. Matches the reviews INSERT policy.
  // DH-003: once the review window has closed, "See your review" still shows but an
  // unreviewed job no longer offers a Review the server would refuse.
  // AL-009: a helper who deleted their account leaves helper_id NULL, and
  // openReviewForPosted returns silently on a NULL helper, so the chip would
  // be a dead control. The helper side gates on posterId the same way.
  const canReview =
    (crew ? !!hasReviewed || !!nextCrewMember : !!job.helper_id) &&
    (job.payment_status === "released" || job.payment_status === "payout_pending") &&
    (!!hasReviewed || reviewWindowOpen(job));

  // JWO-21: on the job page the review leads the bar, which put the Tip in the "..." menu under a line that talks about
  // tips. There the Tip is a button right under that line, and nowhere else. With the review done, the Tip is the bar's.
  const tipUnderLine = useContext(JobStepMenuContext) !== null && offerTip && canReview && !hasReviewed;

  return (
    <JobStepCard
      side="poster"
      step="completed"
      /* REVIEW AND TIP ARE THE ROW'S PRIMARIES, right of More (owner,
         2026-10-08: "tip and review is also a primary button ... all primary
         buttons should be to the right of more"). Once done they are the
         quiet "See your review" / "Tipped" chips inside More. */
      primary={
        (canReview && !hasReviewed) || offerTip ? (
          <>
            {canReview && !hasReviewed ? (
              <JobStepPrimaryButton icon={Star} label="Leave a review" ariaLabel={reviewAria} onClick={() => onReview(job)} />
            ) : null}
            {offerTip && !tipUnderLine ? (
              // V-140 (fix queue 1203): on a paid, finished job a bare "Tip" read as money still owed; it says optional.
              // V-139: alone on the job page it names who gets it ("Add a tip for Hallie (optional)").
              <JobStepPrimaryButton icon={DollarSign} label={wordInLang("jw.page.tipOptional", "Tip (optional)")} aloneLabel={tipForLabel(helperName)} ariaLabel={`Tip ${helperName}`} onClick={() => onTip(job.id, helperName)} />
            ) : null}
          </>
        ) : undefined
      }
      ask={tipOpen && takesTips === false ? (
        <p className="text-ds-13 text-muted-foreground" data-testid="tips-not-ready">{tipsNotReadyLine(helperName, waitsOnId)}</p>
      ) : offerTip ? (
        // V-139 (fix queue 1203): say the tip is a choice and who gets it (the whole tip; card processing is on top).
        <div className="space-y-2.5">
          <p className="text-ds-13 text-muted-foreground" data-tip-goes-to="">{endSentence(withName(wordInLang("jw.page.tipGoesTo", "Tips are up to you. The whole tip goes to {name}"), helperName))}</p>
          {tipUnderLine && (
            <Button type="button" variant="outline" size="wrap" className="w-full rounded-full px-4 text-ds-15" data-tip-under-line="" onClick={() => onTip(job.id, helperName)}>
              {tipForLabel(helperName)}
            </Button>
          )}
        </div>
      ) : crewTips.length > 0 ? (
        <ul className="space-y-1.5" aria-label="Tip your crew" data-crew-tips>
          {crewTips.map((m) => (
            <CrewTipRow key={m.id} member={m} onTip={() => onTip(job.id, m.name, m.id)} />
          ))}
        </ul>
      ) : undefined}
      notice={guaranteeBy ? <DoneCardGuaranteeLine by={guaranteeBy} /> : undefined}
      actions={[
        /* The before & after pictures, first in the row: the quietest control
           here and the only one that isn't a fresh decision — Tip, Review and
           Hire again all are, and the owner's primary-right rule (V2/V3) keeps
           the loudest of them on the right. */
        hasProof ? (
          <JobActionChip
            key="photos"
            icon={Image}
            label="Photos"
            ariaLabel="Photos — the before and after proof photos from this job"
            tone="neutral"
            onClick={() => setPhotosOpen(true)}
          />
        ) : null,
        /* A crew (Q407) is tipped member by member: one Tip per member row in
           the `ask` slot above (Q709(c)), so this job-level chip, which has no
           member to name, is not drawn on a crew. */
        crew || !hasTipped ? null : (
          <JobActionChip
            key="tip"
            icon={CheckCircle2}
            label="Tipped"
            ariaLabel={`Tipped — you already tipped ${helperName}`}
            tone="done"
            disabled
            onClick={() => {}}
          />
        ),
        canReview
          ? !hasReviewed
            ? null
            : (
              /* F278 (audit 11-10): an action, not a disabled status: it opens the review the poster left, read-only. */
              <JobActionChip
                key="review"
                icon={Star}
                label="See your review"
                ariaLabel={`See your review — read the review you left for ${reviewName}`}
                tone="neutral"
                onClick={() => setReviewOpen(true)}
              />
            )
          : null,
        /* FTU-0405: what the job cost, one tap away (the job page offers the same link on a released job). Quiet, in More. */
        <JobActionChip
          key="receipt"
          icon={Receipt}
          label={wordInLang("jp.seeReceipt", "See your receipt")}
          ariaLabel={wordInLang("jp.seeReceiptAria", "See your receipt: what this job cost")}
          tone="neutral"
          onClick={() => navigate(`/profile?tab=receipts&job=${job.id}`)}
        />,
        /* JOB-461: "Not done right" opens the job page with the Helpr Guarantee form open. Quiet, in More. */
        guaranteeBy ? (
          <JobActionChip
            key="guarantee"
            icon={ShieldCheck}
            label={wordInLang("gu.notDoneRight", "Not done right")}
            ariaLabel={wordInLang("jp.notDoneRightAria", "Not done right: ask your Helpr to come back and fix it")}
            tone="neutral"
            onClick={() => navigate(askForFixPath(job.id))}
          />
        ) : null,
        /* POST-H3: a Helpr who helped list the poster's things: the job leads to those listings (what sold;
           Lower price, Give it away free and haul-away for what didn't). Quiet: not a fresh decision. */
        isSellForMeJob(job.category) ? (
          <JobActionChip
            key="listings"
            icon={Tag}
            label="Your listings"
            ariaLabel="Your listings — see what sold, and lower, give away or haul away the rest"
            tone="neutral"
            onClick={() => navigate(SELL_FOR_ME_LISTINGS_PATH)}
          />
        ) : null,
        /* ONE "book them again" (owner 2026-11-01: the done list showed "Book Eli again" AND "Hire again"; keep one,
           the clearer label). "Book <Helpr> again" (Q2471 #3, owner 2026-10-29): the SAME job copied (never its
           date) as a direct offer to this Helpr, opening at When and where; every field stays editable there, so a
           different job for the same Helpr starts here too. A crew job has no one Helpr: Post again (JOB-318: one name on every card).
           Guard: src/test/bookAgainOneTap.test.tsx ("one book-again"). */
        haulAway ? null :
        job.helper_id && !crew ? (
          <JobActionChip
            key="again"
            icon={CalendarPlus}
            label={bookAgainLabel(helperName)}
            ariaLabel={`${bookAgainLabel(helperName)} — the same job for ${helperName}, you pick the date`}
            tone="primary"
            onClick={ageGate("post", () => navigate(bookAgainLink(job.id, job.helper_id as string)))}
            ageGated={ageGatedProps("post")}
          />
        ) : (
          <JobActionChip
            key="again"
            icon={RotateCcw}
            label="Post again"
            ariaLabel="Post again: post this job again"
            tone="primary"
            onClick={ageGate("post", () => navigate(`/post-job?rebook=${job.id}`))}
            ageGated={ageGatedProps("post")}
          />
        ),
      ]}
      dialogs={
        <>
          <HaulAwayProbe jobId={job.id} onChange={setHaulAway} />
          <PhotoProofDialog
            open={photosOpen}
            onOpenChange={setPhotosOpen}
            beforeUrls={job.proof_before_urls || []}
            afterUrls={job.proof_after_urls || []}
          />
          {reviewOpen && <Suspense fallback={null}><YourReviewDialog open onOpenChange={setReviewOpen} jobId={job.id} userId={userId} names={helperNames} /></Suspense>}
        </>
      }
    />
  );
}

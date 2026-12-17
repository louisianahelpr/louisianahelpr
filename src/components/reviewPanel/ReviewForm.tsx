import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { maybeRequestInAppReview } from "@/lib/inAppReview";
import { maybeCelebrate } from "@/lib/celebrate";
import { hapticSuccess, hapticError } from "@/lib/haptics";
import { trackReviewLeft } from "@/lib/reviewLeftEvent";
import { TipDialog } from "@/components/TipDialog";
import { useHelprTakesTips } from "@/hooks/useHelprTakesTips";
import { usePosterTipState } from "@/hooks/usePosterTipState";
import { ReviewQuestionCard } from "./ReviewQuestionCard";
import { JobDoneSummary } from "@/components/jobDone/JobDoneSummary";
import { useAuthReady } from "@/hooks/useAuthReady";
import { quickTagsFor, type ReviewFormProps } from "./types";
import { insertReviewWithTags } from "@/lib/reviewTags";
import { userFacingError } from "@/lib/userFacingError";
import { recordReviewInActivityCache } from "@/lib/reviewActivityCache";
import { sayReviewSent } from "./reviewLiveNow";
import { offerTipAfterReview } from "./afterReview";
import { firstNameOr } from "@/lib/firstNameOr";
import { wordInLang } from "@/lib/i18n/inLang";

export const ReviewForm = ({ open, onClose, jobId, revieweeId, revieweeName, canTip = false, revieweeRole = "helper" }: ReviewFormProps) => {
  // ONE overall star rating. The three sub-criteria this used to collect
  // (punctuality / quality / communication) were removed on 2026-09-07 along
  // with their columns — see ./types.
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [reviewTags, setReviewTags] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // After a 4 or 5 star review (offerTipAfterReview, the same rule as the Job
  // done prompt) the review sheet hides and the tip sheet opens straight away.
  // FTU-0423: an in-between "Send X a tip?" dialog asked the same question the
  // tip sheet asks next, with the sent review still open under it. The review
  // sheet is hidden, not closed: every parent unmounts this form on onClose,
  // which would take the tip sheet with it.
  const [reviewDone, setReviewDone] = useState(false);
  const [tipDialogOpen, setTipDialogOpen] = useState(false);
  const takesTips = useHelprTakesTips(revieweeId, open && canTip);
  // JOB-363 (audit 12-03): after a tip already sent (by hand, or the automatic tip charged or being charged), or while
  // the automatic tip still covers this job, a 5-star review never asks for another tip (tips are final).
  const posterTip = usePosterTipState(jobId, revieweeId, open && canTip);
  const { user: viewer } = useAuthReady();

  // The tags still adapt to WHO is being rated — "On time" and "Quality work"
  // describe someone who came and did a job. See ./types.
  const quickOptions = quickTagsFor(revieweeRole);
  // "Andre L." -> "Andre" for the question ("How did Andre do?"); an unknown name reads "them" / "your Helpr" (FTU-0425).
  const firstName = firstNameOr(
    revieweeName,
    revieweeRole === "poster" ? wordInLang("jdn.them", "them") : wordInLang("jdn.yourHelpr", "your Helpr"),
  );

  const canSubmit = rating > 0;

  // Synchronous in-flight guard: `disabled={state}` cannot stop two clicks in one frame (see useApplyFlow).
  const submittingRef = useRef(false);
  const handleSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try { await submitOnce(); } finally { submittingRef.current = false; }
  };
  const submitOnce = async () => {
    if (!canSubmit) {
      hapticError();
      toast.error("Tap a star rating to leave your review.");
      return;
    }
    setSubmitting(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { hapticError(); toast.error("Please sign back in to leave your review."); setSubmitting(false); return; }

    // `.select("id")`: a review is a trust artifact and the row must be proven
    // to exist before we celebrate, fire analytics and close the form. The
    // validity trigger RAISEs (so most refusals do surface as an error), but
    // an RLS-filtered insert is the case that would not — and this used to
    // report success on it.
    // Q1088: the picked tags go to reviews.tags, the prose to feedback (src/lib/reviewTags.ts).
    const { data: inserted, error } = await insertReviewWithTags(feedback, (fields) =>
      supabase
        .from("reviews")
        .insert({
          job_id: jobId,
          reviewer_id: user.id,
          reviewee_id: revieweeId,
          rating,
          ...fields,
        })
        .select("id"),
      reviewTags,
    );

    if (error || !inserted || inserted.length === 0) {
      hapticError();
      if (error?.code === "23505") {
        // The server holds this review already: the card must stop offering it
        // (on a crew the invalidate inside re-reads which members are left).
        recordReviewInActivityCache(jobId);
        toast.error("You've already reviewed this person for this job.");
      } else if (error?.code === "23514" && error.message) {
        // The validity trigger raises check_violation with a HUMAN sentence —
        // "Reviews can only be left after the job is marked completed.",
        // "You cannot review yourself." Swallowing those behind a generic
        // "please try again" left the user retrying forever with no idea what
        // was wrong; a job that went completed → disputed is the common case.
        toast.error(userFacingError(error, "Couldn't post your review — try again?"));
      } else if (!error) {
        toast.error(
          "We couldn't post your review — this job may no longer be open for reviews. Refresh and try again.",
        );
      } else {
        toast.error("We couldn't post your review — please try again.");
      }
    } else {
      hapticSuccess();
      // Before the tip prompt below, which returns without `onClose` (the
      // parent's only refresh): the card flips to "Reviewed" now, and a
      // reload does not repaint the persisted "Review" (nightly-red #1719).
      recordReviewInActivityCache(jobId);
      // Brand-tinted confetti for the first few reviews so the moment
      // feels worth doing again. After the limit it fades to silent.
      void maybeCelebrate("first_review");
      // Aha-moment analytics (review_left + its first-time and five-star
      // variants): one helper for every review writer (Q2815).
      trackReviewLeft(jobId, rating, user.id);
      // ASK EVERYONE, WHATEVER THEY RATED (owner, 2026-09-02: "anyone can rate it").
      //
      // This used to fire ONLY when rating === 5, so the App Store
      // prompt was shown exclusively to people who had just said they were
      // delighted and never to anyone who rated 1-4. That reliably produces a
      // high public rating, which is exactly why it is not allowed: Apple's
      // guidelines prohibit pre-qualifying who is offered the rating prompt or
      // otherwise engineering the rating you receive. It was live on a shipped
      // build.
      //
      // Fire-and-forget and internally rate-limited to once per 90 days, so
      // calling it unconditionally does not nag: submitting a review is a
      // sensible moment to ask, and now it is the SAME moment for every user.
      void maybeRequestInAppReview();
      // Say what happens next. This form is DOUBLE-BLIND: the review is held
      // until the other side posts theirs or the 14-day window lapses
      // (`set_review_visibility`, 20260506192638). Closing silently made a
      // reviewer who checked the profile and saw nothing believe the review
      // had failed — and this is the one screen that can explain the wait.
      // A2-C34: when the other side had already reviewed, the trigger made BOTH live at once; say so, not "held".
      // JOB-382: the same localized line as the Job done prompt (no em dash, Spanish for a Spanish reader).
      await sayReviewSent(inserted[0].id);
      // F29: never offer a tip the server will refuse (payout setup not finished).
      // FTU-0422: one rule with the Job done prompt, 4 or 5 stars.
      if (offerTipAfterReview(rating) && canTip && takesTips !== false && posterTip?.state === "ask") {
        setReviewDone(true);
        setTipDialogOpen(true);
        setSubmitting(false);
        return;
      }
      onClose();
    }
    setSubmitting(false);
  };

  return (
    <Dialog open={open && !reviewDone} onOpenChange={onClose}>
      {/* keepClose: the Job done review is a sheet on a phone and keeps its X (audit 11-01 JA-54). */}
      <DialogContent keepClose>
        {/* Boards 35/36: the Job done moment, then the review card. The same
            layout the poster sees right after release (CompletionPrompts). */}
        <DialogHero moment title="Job done" />
        <div className="space-y-3 min-w-0">
          <JobDoneSummary
            jobId={jobId}
            side={revieweeRole === "poster" ? "helper" : "poster"}
            otherName={revieweeName}
            viewerId={viewer?.id ?? ""}
          >
          <ReviewQuestionCard
            question={revieweeRole === "poster" ? wordInLang("jdn.qPoster", `How was working for ${firstName}?`, { name: firstName }) : wordInLang("jdn.qHelpr", `How did ${firstName} do?`, { name: firstName })}
            rating={rating}
            onRating={setRating}
            tags={quickOptions}
            feedback={feedback}
            onFeedback={setFeedback}
            selectedTags={reviewTags}
            onTags={setReviewTags}
            otherName={firstNameOr(revieweeName, "") || undefined}
          >
          {/* JOB-364 (owner Q12 A, launch): no review photos. They uploaded to a public bucket and showed nowhere. */}
          </ReviewQuestionCard>
          </JobDoneSummary>
          {revieweeRole === "poster" && (
            // Board 36: the Helpr's next step after a finished job. A text
            // link, not a second primary: "Send review" is this screen's one.
            <Link
              to="/jobs"
              onClick={onClose}
              className="block text-center font-sans font-bold text-ds-14 py-2"
              style={{ color: "hsl(var(--bark))" }}
            >
              Find your next job
            </Link>
          )}
        </div>
        {/* Plain DialogFooter. The `!flex-col !items-stretch` override forced
            this one dialog to stack its buttons full-width at EVERY width,
            primary on top — while every other popup stacks on phones and goes
            to a right-aligned inline row from `sm` up. The shared footer
            already produces the phone layout this was reaching for. */}
        {/* DISMISS FIRST IN THE DOM, COMMIT LAST — the order every other
            footer in the app uses, and the only order that renders correctly
            in both of DialogFooter's layouts. This one was written the other
            way round, so on a phone (`flex-col-reverse`) "Maybe Later" sat ON
            TOP of "Submit Review", and on desktop (`sm:flex-row
            sm:justify-end`) the primary sat to the LEFT of the dismiss —
            mirror-imaged from every other popup, including the tip prompt 40
            lines below in this same file. */}
        <DialogFooter>
          {/* A non-destructive escape hatch. "Cancel" reads as "discard",
              which is wrong here — the review isn't lost, it can still be
              left later from the completed job. This says so plainly so a
              user who isn't ready right now doesn't feel pressured. */}
          <DialogSecondaryAction
            onClick={onClose}
            disabled={submitting}
          >
            Not now
          </DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={handleSubmit}
            disabled={submitting || !canSubmit}
          >
            {/* ONE name for one action. This used to read
                `allRated ? "Submit Review" : "Post Review"`, where `allRated`
                only meant the OPTIONAL category stars were filled — both
                branches ran the same handler with the same enablement, so the
                button renamed itself under the user's cursor as they filled
                fields that changed nothing about what it does. "Submit
                Review" is the wording the rest of the flow uses
                (CompletionPrompts.tsx, and the "Submitting…" state right
                here); "Post Review" appeared nowhere else in the app. */}
            {submitting ? "Sending…" : "Send review"}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>

      <TipDialog
        open={tipDialogOpen}
        onClose={() => { setTipDialogOpen(false); onClose(); }}
        jobId={jobId}
        helperName={revieweeName}
        // The Helpr just reviewed: on a crew (no lead) the server needs the
        // member named; on a single-helper job it is the hired Helpr anyway.
        helperId={revieweeId}
      />
    </Dialog>
  );
};

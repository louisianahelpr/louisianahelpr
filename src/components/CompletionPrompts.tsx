import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import type { Database } from "@/integrations/supabase/types";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { TIP_MAX_CENTS, TIP_MIN_CENTS } from "../../supabase/functions/_shared/tipFees";
import { fetchReferralData } from "@/hooks/useReferralData";
import { hapticMedium, hapticSuccess, hapticError } from "@/lib/haptics";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { report } from "@/lib/errorLogger";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout, checkoutPageFrom } from "@/lib/payments/checkoutPage";
import { useFeature } from "@/hooks/useFeature";
import { isNativePlatform } from "@/lib/nativeInit";
import { TipCostBreakdown, TipPicker, tipForJobLine, tipPayLabel, useTipJob } from "@/components/TipCostBreakdown";
import { tipSavedUntilBankLine, useHelprPayoutWaitsOnBank, useHelprTakesTips } from "@/hooks/useHelprTakesTips";
import { formatPriceExact } from "@/lib/format";
import { recordReviewInActivityCache } from "@/lib/reviewActivityCache";
import { unwrapMutation, WriteRejectedError } from "@/lib/mutationResult";
import { userFacingError } from "@/lib/userFacingError";
import { ReviewQuestionCard } from "@/components/reviewPanel/ReviewQuestionCard";
import { quickTagsFor } from "@/components/reviewPanel/types";
import { insertReviewWithTags } from "@/lib/reviewTags";
import { sayReviewSent } from "@/components/reviewPanel/reviewLiveNow";
import { trackReviewLeft } from "@/lib/reviewLeftEvent";
import { maybeRequestInAppReview } from "@/lib/inAppReview";
import { JobDoneSummary } from "@/components/jobDone/JobDoneSummary";
import { usePosterTipState } from "@/hooks/usePosterTipState";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { JOB_CATEGORY_LABELS } from "@/lib/jobCategories";
import { JobPriceTakeHome } from "@/components/dashboard/helprTakeHome";
import { wordInLang } from "@/lib/i18n/inLang";
import { firstNameOr } from "@/lib/firstNameOr";
import { offerTipAfterReview, askToShareAfterReview } from "@/components/reviewPanel/afterReview";

/** "More yard work jobs" from the category's display label; "More jobs" for Other (JOB-302). */
export function moreJobsHeading(category: Database["public"]["Enums"]["job_category"] | null | undefined): string {
  if (!category || category === "other") return wordInLang("jdn.moreJobs", "More jobs");
  const label = JOB_CATEGORY_LABELS[category] ?? "";
  if (!label) return wordInLang("jdn.moreJobs", "More jobs");
  // "HVAC" stays capitals; "Yard work" reads "yard work" mid-sentence.
  const word = label === label.toUpperCase() ? label : label.toLowerCase();
  const es = wordInLang(`jc.${category}`, label);
  return wordInLang("jdn.moreCatJobs", `More ${word} jobs`, { category: es === es.toUpperCase() ? es : es.toLowerCase() });
}
import { tipRecentAskLine } from "@/lib/tipRecentAsk";
import { keepVisibleMoreJobs } from "@/components/completionPrompts/moreJobsExclusions";
import "@/lib/i18n/enJobPoster";

// NpsPrompt is mounted as the final step in the post-completion sequence —
// after review/tip/share. It self-gates on eligibility (2nd qualifying job
// + no prior submission + no 90-day local cooldown), so most invocations
// resolve to nothing. Lazy-loaded so it only enters the bundle when a job
// completes.
const NpsPrompt = lazy(() => import("@/components/feedback/NpsPrompt").then((m) => ({ default: m.NpsPrompt })));

type CompletionPromptsProps = {
  jobId: string;
  jobTitle: string;
  revieweeId: string;
  revieweeName: string;
  userId: string;
  onDone: () => void;
  /** True when the current viewer is the helper (not the poster). */
  isHelper?: boolean;
  /** Category of the completed job — drives the "more work" suggestions. */
  jobCategory?: Database["public"]["Enums"]["job_category"] | null;
  /** The poster already tipped this job: the review still opens, the tip step is skipped (UX-7). */
  alreadyTipped?: boolean;
};

export const CompletionPrompts = ({ jobId, revieweeId, revieweeName, userId, onDone, isHelper = false, jobCategory, alreadyTipped = false }: CompletionPromptsProps) => {
  const [step, setStep] = useState<"review" | "tip" | "share" | "nps" | null>("review");
  // FTU-0422 / JOB-385: the stars just sent (null = skipped). A low rating gets no tip ask and no "tell a friend".
  const [sentRating, setSentRating] = useState<number | null>(null);
  const afterTipStep = askToShareAfterReview(sentRating) ? "share" : "nps";
  // F29: the tip step is skipped when the person reviewed can't receive a tip yet.
  const takesTips = useHelprTakesTips(revieweeId);
  const waitsOnBank = useHelprPayoutWaitsOnBank(revieweeId);
  // UX-7: the prompt now opens for the Helpr too (review the poster after the
  // "Mark done" that finished the job). A Helpr never tips the poster, and a
  // poster who already tipped is not asked again: both go review → share.
  // JOB-363 (audit 12-03): a poster whose automatic tip covers this job, or who already tipped (any source, read from
  // their own tips rows), is never asked to tip by hand: a second tip was a second, final charge. The automatic tip is
  // said in one line instead. Null while the read answers: the tip step waits for it (a failed read answers 'ask').
  const { t } = useLanguage();
  const tipState = usePosterTipState(jobId, revieweeId, !isHelper && !alreadyTipped);
  const offerTip = !isHelper && !alreadyTipped && tipState?.state === "ask";
  const tipDecided = isHelper || alreadyTipped || tipState !== null;
  const autoTipSaid = useRef(false);
  useEffect(() => {
    if (step !== "tip" || !tipDecided) return;
    if (tipState?.state === "auto" && !autoTipSaid.current) {
      autoTipSaid.current = true;
      const name = revieweeName.trim().split(/\s+/)[0] || revieweeName;
      toast(tipState.autoDollars != null
        ? t("jw.autoTip.amount", { amount: `$${formatPriceExact(tipState.autoDollars)}`, name })
        : t("jw.autoTip.noAmount", { name }));
    }
    if (!offerTip || takesTips === false) setStep(afterTipStep);
  }, [step, takesTips, offerTip, tipDecided, tipState, revieweeName, t, afterTipStep]);

  // "More jobs" — only useful when the viewer is the helper. Up to 3 open jobs
  // in the same category once the share step opens, read through Browse's own
  // view (open_jobs_browse: listed, paid, no test jobs, blocks applied), never
  // the Helpr's own posts and never an expired listing (JOB-302 / FTU-0085 / FTU-0433).
  const { data: nearbyJobs } = useQuery({
    queryKey: ["more-work-nearby", jobId, jobCategory],
    queryFn: async () => {
      if (!jobCategory) return [];
      const { data, error } = await supabase
        .from("open_jobs_browse")
        .select("id, customer_id, title, budget, category, urgent_fee, is_group_job, helpers_needed, helper_fee_percent, helper_fee_flat_cents, payment_status, status")
        .eq("status", "open")
        .eq("category", jobCategory)
        .neq("id", jobId)
        .neq("customer_id", userId)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
        .limit(12);
      if (error) {
        report(error, { tags: { source: "CompletionPrompts.nearbyJobs" } });
        return [];
      }
      // What Browse hides for this viewer stays hidden here too (applied, blocked, "Not interested"): moreJobsExclusions.
      try {
        // The view's columns are all nullable; a row without an id cannot be linked or filtered, so it never shows.
        return await keepVisibleMoreJobs(userId, (data ?? []).filter((r): r is typeof r & { id: string } => r.id != null), 3);
      } catch (err) {
        report(err, { severity: "warning", tags: { source: "CompletionPrompts.nearbyJobs.exclusions" } });
        return [];
      }
    },
    staleTime: 60_000,
    enabled: isHelper && step === "share" && !!jobCategory,
  });
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const [, setAlreadyReviewed] = useState(false);
  const [customTip, setCustomTip] = useState<number | undefined>(undefined);
  // JOB-366 (fix queue 12-03 Q1-14 review): a tip for this Helpr went through minutes ago; ask before a second one.
  const [tipRecentAsk, setTipRecentAsk] = useState(false);
  // Board 180: the tip step's base price and the job title under the question.
  const tipJob = useTipJob(jobId);
  const tipValid = customTip !== undefined && Math.round(customTip * 100) >= TIP_MIN_CENTS && Math.round(customTip * 100) <= TIP_MAX_CENTS; // whole cents, as sent
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [referralCopied, setReferralCopied] = useState(false);
  // The shared, direction-aware tags (reviewPanel/types): the same words the
  // completed card's Review offers.
  const quickOptions = quickTagsFor(isHelper ? "poster" : "helper");
  // FTU-0425: an unknown name reads "your Helpr" / "them", never "the" or "your".
  const helprWord = wordInLang("jdn.yourHelpr", "your Helpr");
  const firstName = firstNameOr(revieweeName, isHelper ? wordInLang("jdn.them", "them") : helprWord);

  // Lazy-fetch referral code only when we hit the share step. Job-completion
  // is the highest-affinity moment — both parties just had a good experience.
  useEffect(() => {
    if (step !== "share" || referralCode) return;
    // fetchReferralData throws on a failed read. JOB-385: the share step used
    // to sit on "Loading your invite link…" forever; now a failed read moves
    // on to the last step (reported, so it is not invisible).
    fetchReferralData(userId)
      .then((d) => {
        if (d.referralCode) setReferralCode(d.referralCode);
        else setStep("nps");
      })
      .catch((err) => {
        report(err, { severity: "warning", tags: { source: "CompletionPrompts.referral" } });
        setStep("nps");
      });
  }, [step, referralCode, userId]);

  // `/signup?ref=`, NOT `/?ref=`. The landing page has no referral-code reader:
  // the only two things in the app that read `?ref=` are `useJobRef` (which
  // validates against a fixed token registry — msg/notif/share/email — and
  // silently drops anything else, including a referral code) and Signup.tsx,
  // which never mounts on `/`. So every code shared from this prompt was
  // discarded before the recipient reached the form, and the referrer was
  // never credited. `ReferralSection.tsx:74` already builds the correct
  // `/signup?ref=` URL; this is the same link, built from the same helper —
  // the domain was hardcoded here, so the two builders could drift apart on
  // environment as well as on path.
  // `encodeURIComponent` matches it too — codes are alphanumeric today, but
  // the two builders should not disagree about escaping.
  const referralLink = referralCode
    ? `${getPublicSiteUrl()}/signup?ref=${encodeURIComponent(referralCode)}`
    : "";

  const copyReferral = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setReferralCopied(true);
      setTimeout(() => setReferralCopied(false), 2000);
    } catch {
      toast.error("Couldn’t copy. Try long-pressing the link.");
    }
  };

  useEffect(() => {
    // Check if already reviewed — THIS person: one review per Helpr on a crew
    // (Q407), so a review of another member does not count.
    supabase.from("reviews").select("id").eq("job_id", jobId).eq("reviewer_id", userId).eq("reviewee_id", revieweeId).then(({ data, error }) => {
      if (error) report(error, { tags: { source: "CompletionPrompts.alreadyReviewed" } });
      if (data && data.length > 0) {
        setAlreadyReviewed(true);
        setStep("tip");
      }
    });
  }, [jobId, userId, revieweeId]);

  // Synchronous in-flight guard: `disabled={state}` cannot stop two clicks in one frame (see useApplyFlow).
  const savingRef = useRef(false);
  const submitReview = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    try { await submitReviewOnce(); } finally { savingRef.current = false; }
  };
  const submitReviewOnce = async () => {
    if (rating === 0) { hapticError(); toast.error(wordInLang("jdn.pickRating", "Select a rating.")); return; }
    hapticMedium();
    setSaving(true);
    // `.select("id")` + unwrapMutation: a null error is not a review. An
    // RLS-filtered insert answers { data: [], error: null }, and only a row
    // proven to exist may mark the job Reviewed in the cache below
    // (src/test/reviewWritesUpdateActivityCache.test.ts).
    let error: (Error & { code?: string }) | null = null;
    let insertedId: string | undefined;
    try {
      insertedId = unwrapMutation(
        // Q1088: the picked tags go to reviews.tags, the prose to feedback (src/lib/reviewTags.ts).
        await insertReviewWithTags(feedback, (fields) =>
          supabase
            .from("reviews")
            .insert({
              job_id: jobId, reviewer_id: userId, reviewee_id: revieweeId,
              rating, ...fields,
            })
            .select("id"),
        ),
        {
          action: "post your review",
          rejectedMessage: "Couldn’t post your review. This job may no longer be open for reviews. Refresh and try again.",
          context: { jobId },
        },
      )[0]?.id;
    } catch (err) {
      // Not swallowed: every branch below toasts it, and unwrapMutation has
      // already report()ed a silent (zero-row) rejection.
      error = err instanceof Error ? err : new Error(String(err));
    }
    setSaving(false);
    if (error) {
      if (error.code === "23505") { recordReviewInActivityCache(jobId); setSentRating(rating); setStep(offerTipAfterReview(rating) ? "tip" : "nps"); }
      else if (error.code === "23514" && error.message) { hapticError(); toast.error(userFacingError(error, "Couldn’t submit your review. Try again.")); } // server contact-leak refusal (TS-010)
      else if (error instanceof WriteRejectedError) { hapticError(); toast.error(error.userMessage); }
      else { hapticError(); toast.error("Couldn’t submit your review. Try again."); }
    } else {
      hapticSuccess();
      // `onDone` only clears this prompt; nothing else tells the activity
      // cache the job is reviewed (nightly-red #1719).
      recordReviewInActivityCache(jobId);
      // review_left was emitted only by ReviewForm, so reviews made here (the
      // prompt that opens right after Done) were never counted (Q2815).
      trackReviewLeft(jobId, rating, userId);

      // Repeat low ratings are flagged to admin by the server now, for EVERY
      // review whatever screen wrote it (trg_reviews_low_rating_flag,
      // 20261203184309; JOB-374). This prompt used to be the only caller of
      // apply_low_rating_flag, so reviews from the card or the job page never
      // counted.
      // FTU-0421 (fix queue 12-03 Q3-23): this prompt confirmed nothing; say what ReviewForm says (live now or held).
      if (insertedId) void sayReviewSent(insertedId);
      // JOB-380: the usual review path asks for the App Store rating too, after ANY rating (Apple forbids
      // pre-qualifying; the 90 day cooldown is inside). It used to be asked only from the card's Review.
      void maybeRequestInAppReview();
      setSentRating(rating);
      setStep(offerTipAfterReview(rating) ? "tip" : "nps");
    }
  };

  // One stable id per mounted tip prompt. The server salts its Stripe
  // idempotency key with this instead of a 10-minute time bucket, so a retry —
  // double-tap, flaky network, a slow first request — always collapses onto the
  // same checkout session no matter how much wall-clock time passed. The old
  // bucket meant a retry straddling the boundary produced a SECOND session and
  // a second pending tips row. A successful send navigates away to Stripe (in
  // the app, and on the website once Stripe's form inside our sheet is paid),
  // so the component unmounts and a genuinely new tip attempt gets a fresh id on
  // remount. Closing the website's sheet unpaid keeps the id: the next send
  // replays that same page, or is told it was paid.
  // Phase W (owner 11-27): on the website, Stripe's form opens inside our own sheet (embedded_checkout switch); the
  // app keeps Stripe's hosted page in the in-app browser sheet.
  const embeddedOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  const queryClient = useQueryClient();
  const tipAttemptIdRef = useRef<string>(crypto.randomUUID());

  const sendTip = async (rawAmount: number, confirmAnother = false) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    /*
     * ROUND TO WHOLE CENTS BEFORE SENDING — see TipDialog.tsx for the full
     * account. `CurrencyInput` (used at the custom-amount field below) formats
     * with `toString`, not `toFixed`, so the user can keep editing a trailing
     * digit; a typed 10.555 therefore arrives here intact and the server's
     * `Math.round(amount * 100)` bills $10.56 against a screen reading $10.555.
     * Rounding here makes the displayed number and the charged number one
     * number. Whole-dollar presets are unaffected.
     */
    const amount = Math.round(rawAmount * 100) / 100;
    // create-payment's bound, checked here so it never round-trips to a
    // server error.
    if (amount * 100 < TIP_MIN_CENTS || amount * 100 > TIP_MAX_CENTS) {
      toast.error(`Tips must be between $${TIP_MIN_CENTS / 100} and $${(TIP_MAX_CENTS / 100).toLocaleString("en-US")}.`);
      savingRef.current = false;
      setSaving(false);
      return;
    }
    // Phase W: the website asks for Stripe's form in our own sheet; the server may still answer hosted.
    const askEmbedded = asksForEmbeddedCheckout(embeddedOn) ? { embedded: true } : {};
    try {
      const { data, error } = await supabase.functions.invoke("create-payment", {
        body: { action: "tip", jobId, amount, tipAttemptId: tipAttemptIdRef.current, native: isNativePlatform, ...askEmbedded, ...(confirmAnother ? { confirmAnother: true } : {}) },
      });
      // A non-2xx leaves `error` a FunctionsHttpError whose .message is
      // "Edge Function returned a non-2xx status code"; the function's own
      // sentence (a 409 guard, a 429) is in the body. See functionErrorMessage.
      if (error) throw new Error(await functionErrorMessage(error, "Couldn’t send that tip. Try again."));
      if (data?.error) throw new Error(data.error);
      // JOB-366: a tip for this Helpr went through minutes ago and nothing was charged now. Ask, never "went through".
      if (data?.recent === true && !confirmAnother) { setTipRecentAsk(true); return; }
      // Phase W: a page of this same tip was paid while it was opened again elsewhere. Good news, not an error.
      if (data?.paid === true) { toast(wordInLang("jdn.tipWent", "Your tip went through.")); setStep(afterTipStep); return; }
      const page = data && typeof data === "object" ? checkoutPageFrom(data as Record<string, unknown>) : null;
      // JOB-390: when Stripe's page closes (the app's in-app browser, the website's sheet) the prompt moves past the
      // tip, as TipDialog does, and the cards re-read so a paid tip shows as Tipped instead of a second "Pay $X".
      if (page) await checkoutPage.open(page, () => { void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all }); setStep(afterTipStep); });
      else throw new Error("Couldn’t start checkout. Try again.");
    } catch (err) {
      // Reported like TipDialog's (a sheet that failed to load is otherwise invisible).
      report(err, { tags: { source: "money.tip", action: "tip", screen: "job_done" }, context: { jobId } });
      const message = userFacingError(err, "Couldn’t send that tip. Try again.");
      toast.error(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // FTU-0094: one stable onClose. ActivityDialogs passes a new inline onDone on every render, so onDone is read
  // through a ref; closeNps never changes and NpsPrompt does not re-check eligibility or re-log nps_prompt_shown.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const closeNps = useCallback(() => { setStep(null); onDoneRef.current(); }, []);

  if (!step) return null;

  return (
    <>
      {/* Review Prompt: boards 35/36, the Job done moment. Same layout as
          the completed card's Review (ReviewForm): moment title, the job and
          money note (JobDoneSummary), then the one review card. */}
      <Dialog open={step === "review"} onOpenChange={() => { setStep("tip"); }}>
        <DialogContent
          stepped>
          <DialogHero moment title={wordInLang("jdn.jobDone", "Job done")} />
          <div className="space-y-3 min-w-0">
            <JobDoneSummary
              jobId={jobId}
              side={isHelper ? "helper" : "poster"}
              otherName={revieweeName}
              viewerId={userId}
            >
            <ReviewQuestionCard
              question={isHelper ? wordInLang("jdn.qPoster", `How was working for ${firstName}?`, { name: firstName }) : wordInLang("jdn.qHelpr", `How did ${firstName} do?`, { name: firstName })}
              rating={rating}
              onRating={setRating}
              tags={quickOptions}
              feedback={feedback}
              onFeedback={setFeedback}
              otherName={firstNameOr(revieweeName, "") || undefined}
            />
            </JobDoneSummary>
          </div>
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setStep("tip")}>{wordInLang("jdn.notNow", "Not now")}</DialogSecondaryAction>
            <DialogPrimaryAction onClick={submitReview} disabled={saving || rating === 0}>
              {saving ? wordInLang("jdn.sending", "Sending…") : wordInLang("jdn.sendReview", "Send review")}
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tip Prompt (board 180) — close advances to share step (peak
          emotional moment for a referral ask). Skipping the tip still hits
          the share step. */}
      <Dialog open={step === "tip" && tipDecided && offerTip && takesTips !== false} onOpenChange={() => setStep(afterTipStep)}>
        <DialogContent
          stepped>
          <DialogHero moment title={wordInLang("jdn.tipTitle", `Add a tip for ${firstName}?`, { name: firstName })} />
          <div className="space-y-3 min-w-0">
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {tipForJobLine(tipJob)}
            </p>
            <TipPicker jobPriceDollars={tipJob?.shareDollars ?? null} valueDollars={customTip} onChange={setCustomTip} />
            {tipValid && <TipCostBreakdown tipDollars={customTip!} receiverName={revieweeName} />}
            {waitsOnBank && <p className="font-sans text-ds-13 text-foreground" data-testid="tip-saved-until-bank">{tipSavedUntilBankLine(revieweeName || waitsOnBank.firstName)}</p>}
            {tipRecentAsk && (
              <p role="status" className="font-sans text-ds-13 text-foreground" data-testid="tip-recent-ask">{tipRecentAskLine(revieweeName)}</p>
            )}
          </div>
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setStep(afterTipStep)}>{wordInLang("jdn.noTip", "No tip")}</DialogSecondaryAction>
            <DialogPrimaryAction onClick={() => sendTip(customTip ?? 0, tipRecentAsk)} disabled={saving || !tipValid}>
              {saving ? wordInLang("jdn.openingCheckout", "Opening checkout…") : tipRecentAsk ? t("jp.tipSendAnother") : tipPayLabel(customTip)}
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Share Prompt: only after a 4 or 5 star review (askToShareAfterReview).
          A failed referral read skips it (the effect above), so it never
          sits on a loading line. */}
      <Dialog open={step === "share"} onOpenChange={() => setStep("nps")}>
        <DialogContent
          stepped>
          <DialogHero
            title={wordInLang("jdn.shareTitle", "Know someone who'd like Louisiana Helpr?")}
          />
          <div className="space-y-4">
            <DialogBody>
              {/* The reward is the referral program's own words (ReferralSection, EnterReferralCodeCard). */}
              <p data-share-reward="">
                {wordInLang("jdn.shareBody", "Send a friend your link. You each get $5 once you have both finished a job or a Declutter sale or purchase.")}
              </p>
            </DialogBody>
            {referralLink ? (
              <div className="flex items-center gap-2 rounded-ds-md border border-border bg-muted/40 p-2 pl-3">
                <span className="flex-1 text-ds-11 font-mono truncate text-foreground">
                  {referralLink}
                </span>
                <Button size="sm" onClick={copyReferral} className="shrink-0">
                  {referralCopied ? (
                    <><Check className="w-4 h-4 mr-1" /> Copied</>
                  ) : (
                    <><Copy className="w-4 h-4 mr-1" /> Copy</>
                  )}
                </Button>
              </div>
            ) : null}

            {/* More work nearby — only shown to helpers once the share step
                loads. Gives them 1-2 open jobs in the same category so they
                can jump straight from completion to the next opportunity. */}
            {isHelper && nearbyJobs && nearbyJobs.length > 0 && (
              <div className="pt-3 border-t border-border/40">
                <p className="text-ds-12 font-medium text-foreground mb-2" data-more-jobs-heading="">
                  {moreJobsHeading(jobCategory)}
                </p>
                <div className="space-y-1.5">
                  {nearbyJobs.filter((j): j is typeof j & { budget: number } => j.budget != null).slice(0, 2).map((j) => (
                    <div key={j.id} className="flex items-center justify-between gap-2 text-ds-12">
                      <span className="truncate text-muted-foreground">{j.title}</span>
                      <Link
                        // This row names ONE job (its title and its budget),
                        // so it points at that job. It used to open a generic
                        // list, which made the price beside it a promise the
                        // destination could not keep.
                        to={`/jobs/${j.id}`}
                        onClick={onDone}
                        className="shrink-0 font-semibold"
                        style={{ color: "hsl(var(--sage))" }}
                      >
                        {/* What THIS Helpr takes home, the figure Home and Browse show (FTU-0085). */}
                        <JobPriceTakeHome job={j} /> →
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {/* Lone footer control -> `outline`, not a bare ghost label. */}
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setStep("nps")}>{wordInLang("jdn.notNow", "Not now")}</DialogSecondaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* NPS prompt — terminal step. Self-gates on eligibility (2nd
          qualifying completed job + no prior submission + no local
          cooldown). For users who don't qualify it resolves to a no-op
          and immediately calls onDone(); for those who do, it shows the
          bottom-sheet survey and onDone() runs once they submit/dismiss.
          Either way the dialog stack closes correctly. */}
      {step === "nps" && (
        <Suspense fallback={null}>
          <NpsPrompt userId={userId} onClose={closeNps} />
        </Suspense>
      )}
      {checkoutPage.sheet}
    </>
  );
};

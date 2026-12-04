import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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
import { TipCostBreakdown, TipPicker, tipPayLabel, useTipJob } from "@/components/TipCostBreakdown";
import { useHelprTakesTips } from "@/hooks/useHelprTakesTips";
import { formatPriceExact } from "@/lib/format";
import { recordReviewInActivityCache } from "@/lib/reviewActivityCache";
import { unwrapMutation, WriteRejectedError } from "@/lib/mutationResult";
import { userFacingError } from "@/lib/userFacingError";
import { ReviewQuestionCard } from "@/components/reviewPanel/ReviewQuestionCard";
import { quickTagsFor } from "@/components/reviewPanel/types";
import { insertReviewWithTags } from "@/lib/reviewTags";
import { trackReviewLeft } from "@/lib/reviewLeftEvent";
import { JobDoneSummary } from "@/components/jobDone/JobDoneSummary";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { usePosterTipState } from "@/hooks/usePosterTipState";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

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
  // F29: the tip step is skipped when the person reviewed can't receive a tip yet.
  const takesTips = useHelprTakesTips(revieweeId);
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
    if (!offerTip || takesTips === false) setStep("share");
  }, [step, takesTips, offerTip, tipDecided, tipState, revieweeName, t]);

  // "More work nearby" — only useful when the viewer is the helper.
  // Fetches up to 3 open jobs in the same category once the share step opens.
  const { data: nearbyJobs } = useQuery({
    queryKey: ["more-work-nearby", jobId, jobCategory],
    queryFn: async () => {
      if (!jobCategory) return [];
      const { data, error } = await supabase
        .from("jobs")
        .select("id, title, budget, category")
        .eq("status", "open")
        .eq("category", jobCategory)
        .neq("id", jobId)
        .limit(3);
      if (error) {
        report(error, { tags: { source: "CompletionPrompts.nearbyJobs" } });
        return [];
      }
      return data ?? [];
    },
    staleTime: 60_000,
    enabled: isHelper && step === "share" && !!jobCategory,
  });
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const [, setAlreadyReviewed] = useState(false);
  const [customTip, setCustomTip] = useState<number | undefined>(undefined);
  // Board 180: the tip step's base price and the job title under the question.
  const tipJob = useTipJob(jobId);
  const tipValid = customTip !== undefined && Math.round(customTip * 100) >= TIP_MIN_CENTS && Math.round(customTip * 100) <= TIP_MAX_CENTS; // whole cents, as sent
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [referralCopied, setReferralCopied] = useState(false);
  // The shared, direction-aware tags (reviewPanel/types): the same words the
  // completed card's Review offers.
  const quickOptions = quickTagsFor(isHelper ? "poster" : "helper");
  const firstName = revieweeName.trim().split(/\s+/)[0] || revieweeName;

  // Lazy-fetch referral code only when we hit the share step. Job-completion
  // is the highest-affinity moment — both parties just had a good experience.
  useEffect(() => {
    if (step !== "share" || referralCode) return;
    // Best-effort: fetchReferralData now throws on a failed read, so
    // swallow it here — the share step degrades to no referral link
    // rather than surfacing an unhandled rejection.
    fetchReferralData(userId)
      .then((d) => setReferralCode(d.referralCode))
      .catch(() => { /* referral link unavailable — skip */ });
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
      toast.error("Couldn't copy. Try long-pressing the link.");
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
    if (rating === 0) { hapticError(); toast.error("Please select a rating."); return; }
    hapticMedium();
    setSaving(true);
    // `.select("id")` + unwrapMutation: a null error is not a review. An
    // RLS-filtered insert answers { data: [], error: null }, and only a row
    // proven to exist may mark the job Reviewed in the cache below
    // (src/test/reviewWritesUpdateActivityCache.test.ts).
    let error: (Error & { code?: string }) | null = null;
    try {
      unwrapMutation(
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
          rejectedMessage: "We couldn't post your review — this job may no longer be open for reviews. Refresh and try again.",
          context: { jobId },
        },
      );
    } catch (err) {
      // Not swallowed: every branch below toasts it, and unwrapMutation has
      // already report()ed a silent (zero-row) rejection.
      error = err instanceof Error ? err : new Error(String(err));
    }
    setSaving(false);
    if (error) {
      if (error.code === "23505") { recordReviewInActivityCache(jobId); setStep("tip"); }
      else if (error.code === "23514" && error.message) { hapticError(); toast.error(userFacingError(error, "We couldn't submit your review — please try again.")); } // server contact-leak refusal (TS-010)
      else if (error instanceof WriteRejectedError) { hapticError(); toast.error(error.userMessage); }
      else { hapticError(); toast.error("We couldn't submit your review — please try again."); }
    } else {
      hapticSuccess();
      // `onDone` only clears this prompt; nothing else tells the activity
      // cache the job is reviewed (nightly-red #1719).
      recordReviewInActivityCache(jobId);
      // review_left was emitted only by ReviewForm, so reviews made here (the
      // prompt that opens right after Done) were never counted (Q2815).
      trackReviewLeft(jobId, rating, userId);

      // Repeat low ratings → auto-flag for the admin fraud queue.
      //
      // This whole ladder used to run HERE, in the REVIEWER'S browser: read
      // every rating the reviewee had ever received, count the <= 2s in JS,
      // and — if that count crossed 3 — insert a `low_ratings` violation
      // against ANOTHER USER and fan a notification to every admin it had just
      // enumerated out of user_roles.
      //
      // It never actually worked. `user_violations` only grants "Admins can
      // manage violations", and `notifications` INSERT needs admin or
      // service_role, so for an ordinary reviewer both writes were rejected by
      // RLS and the errors were merely report()ed — the flag has been silently
      // failing to fire for its entire life. It fired only when the reviewer
      // happened to be an admin.
      //
      // The fix is not to loosen that RLS: it is to stop a client deciding a
      // consequence for a third party. apply_low_rating_flag() re-counts the
      // reviewee's low ratings from the source of truth, verifies the caller
      // actually reviewed them, dedupes to one flag per 30 days, and writes
      // under its own authority — the same house pattern as
      // apply_message_violation_consequence.
      const { error: flagErr } = await supabase.rpc("apply_low_rating_flag", {
        p_reviewee_id: revieweeId,
      });
      if (flagErr) {
        // PGRST202 = the RPC isn't deployed yet (the window between merge and
        // db-deploy finishing). The review itself already landed and the next
        // genuine reviewer re-evaluates the threshold, so degrade quietly
        // rather than falling back to a client-side flag.
        report(flagErr, {
          severity: isMissingRpcNamed(flagErr, "apply_low_rating_flag") ? "warning" : "error",
          tags: { source: "CompletionPrompts.applyLowRatingFlag" },
        });
      }
      setStep("tip");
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
  const tipAttemptIdRef = useRef<string>(crypto.randomUUID());

  const sendTip = async (rawAmount: number) => {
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
        body: { action: "tip", jobId, amount, tipAttemptId: tipAttemptIdRef.current, native: isNativePlatform, ...askEmbedded },
      });
      // A non-2xx leaves `error` a FunctionsHttpError whose .message is
      // "Edge Function returned a non-2xx status code"; the function's own
      // sentence (a 409 guard, a 429) is in the body. See functionErrorMessage.
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't send that tip — please try again"));
      if (data?.error) throw new Error(data.error);
      // Phase W: a page of this same tip was paid while it was opened again elsewhere. Good news, not an error.
      if (data?.paid === true) { toast("Your tip went through."); setStep("share"); return; }
      const page = data && typeof data === "object" ? checkoutPageFrom(data as Record<string, unknown>) : null;
      if (page) await checkoutPage.open(page);
      else throw new Error("Couldn't start checkout. Please try again.");
    } catch (err) {
      // Reported like TipDialog's (a sheet that failed to load is otherwise invisible).
      report(err, { tags: { source: "money.tip", action: "tip", screen: "job_done" }, context: { jobId } });
      const message = userFacingError(err, "Couldn't send that tip — please try again.");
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
          <DialogHero moment title="Job done" />
          <div className="space-y-3 min-w-0">
            <JobDoneSummary
              jobId={jobId}
              side={isHelper ? "helper" : "poster"}
              otherName={revieweeName}
              viewerId={userId}
            >
            <ReviewQuestionCard
              question={isHelper ? `How was working for ${firstName}?` : `How did ${firstName} do?`}
              rating={rating}
              onRating={setRating}
              tags={quickOptions}
              feedback={feedback}
              onFeedback={setFeedback}
            />
            </JobDoneSummary>
          </div>
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setStep("tip")}>Skip for now</DialogSecondaryAction>
            <DialogPrimaryAction onClick={submitReview} disabled={saving || rating === 0}>
              {saving ? "Sending…" : "Send review"}
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tip Prompt (board 180) — close advances to share step (peak
          emotional moment for a referral ask). Skipping the tip still hits
          the share step. */}
      <Dialog open={step === "tip" && tipDecided && offerTip && takesTips !== false} onOpenChange={() => setStep("share")}>
        <DialogContent
          stepped>
          <DialogHero moment title={`Add a tip for ${firstName}?`} />
          <div className="space-y-3 min-w-0">
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              Optional.{tipJob ? ` ${tipJob.title} · $${formatPriceExact(tipJob.shareDollars)}` : ""}
            </p>
            <TipPicker jobPriceDollars={tipJob?.shareDollars ?? null} valueDollars={customTip} onChange={setCustomTip} />
            {tipValid && <TipCostBreakdown tipDollars={customTip!} receiverName={revieweeName} />}
          </div>
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setStep("share")}>No tip</DialogSecondaryAction>
            <DialogPrimaryAction onClick={() => sendTip(customTip ?? 0)} disabled={saving || customTip === undefined || customTip <= 0}>
              {saving ? "Opening checkout…" : tipPayLabel(customTip)}
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Share Prompt — peak emotional moment. Job is done, both parties
          are happy. Best time to ask for a referral. Hidden if we
          couldn't load a referral code (offline / first-time edge). */}
      <Dialog open={step === "share"} onOpenChange={() => setStep("nps")}>
        <DialogContent
          stepped>
          <DialogHero
            title="Loved it? Share Helpr"
          />
          <div className="space-y-4">
            <DialogBody>
              <p>
                Helpr grows by neighbors telling neighbors. Send a friend
                your link — when they sign up and complete their first job,
                you both get a credit.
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
            ) : (
              <DialogBody><p>Loading your invite link…</p></DialogBody>
            )}

            {/* More work nearby — only shown to helpers once the share step
                loads. Gives them 1-2 open jobs in the same category so they
                can jump straight from completion to the next opportunity. */}
            {isHelper && nearbyJobs && nearbyJobs.length > 0 && (
              <div className="pt-3 border-t border-border/40">
                <p className="text-ds-12 font-medium text-foreground mb-2">
                  More {jobCategory} work nearby
                </p>
                <div className="space-y-1.5">
                  {nearbyJobs.slice(0, 2).map((j) => (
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
                        ${j.budget} →
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {/* Lone footer control -> `outline`, not a bare ghost label. */}
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setStep("nps")}>Skip</DialogSecondaryAction>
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

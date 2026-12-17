import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
// Derive the auto-release window rather than restating "48 hours" in prose.
// This is checkout copy — a legally load-bearing promise about when money
// moves — so it must follow the config the cron actually enforces. Imported
// straight from the Deno _shared module, the same pattern the parity tests use.
import { APPROVAL_WINDOW_HOURS } from "../../../supabase/functions/_shared/escrowTiming";
import { readCardHoldLine, readCardHoldState, type CardHoldLine } from "@/lib/cardHoldRead";
import type { PosterChargedJob } from "@/lib/posterJobCost";
import { PaymentReturnBody } from "./PaymentReturnBody";
import { checkoutNudgeLink } from "../../../supabase/functions/_shared/checkoutNudge";
import { Button } from "@/components/ui/button";
import { Share2, RotateCcw } from "lucide-react";
import { usePageTitle } from "@/hooks/usePageTitle";
import { hapticSuccess, hapticLight } from "@/lib/haptics";
import { PaymentStateMark } from "./PaymentStateMark";
import { PaymentWhatsNext, usePostedJobApplicants } from "./PaymentWhatsNext";
import AuthShell from "@/components/auth/AuthShellChrome";
import { supabase } from "@/integrations/supabase/client";
import { track, AhaEvent } from "@/lib/analytics";
import { ppoTrackingProps } from "@/lib/ppoAttribution";
import { report } from "@/lib/errorLogger";
import { trackFirstPaymentCollected } from "./firstPaymentCollected";
import { isJobPoster } from "@/lib/checkoutReturnOwner";
import { safeStorage } from "@/lib/safeStorage";
import { offerPushAskAfterPostReturn } from "@/hooks/useNotificationPermissionPrompt";
import { dropDraftPaidAs } from "@/hooks/useDraftJob";
import { GoToDashboardButton } from "./GoToDashboardButton";
import { ContactSupportButton } from "./ContactSupportButton";
import { MaterialsPanel } from "@/components/postjob/MaterialsPanel";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { shareNative } from "@/lib/nativeShare";
import { PaymentLifecycleSteps, lifecycleStepFor } from "@/components/postjob/PaymentLifecycleSteps";
import { fetchJobOfferTargets } from "@/lib/jobOfferTargets";
import {
  paymentHeading,
  paymentPageTitle,
  unknownPaymentBody,
  type ConfirmState,
  type UnknownReason,
} from "./paymentReturnCopy";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useTellPendingSetupLink } from "./useTellPendingSetupLink";
import { useTellPostPartial } from "./useTellPostPartial";
import { maybeFireFirstPostConfetti } from "./firstPostConfetti";
import { optionalLazy } from "@/lib/optionalLazy";
import { jobAwaitsBankPayment } from "@/lib/pendingBankPayment";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";
import { declutterOrderPath, useDeclutterOrderIdForJob } from "@/lib/declutter/jobOrigin";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * TRUTHFULNESS CONTRACT FOR THIS SCREEN
 * =====================================
 * This page used to assert "Payment authorized. Held securely…" just because the
 * router landed here: telling someone their money is secured without knowing.
 *
 * So the claim is now EARNED, from `jobs.payment_status` — the same column the
 * `checkout.session.completed` webhook writes (`→ 'escrow'`) and the gift card
 * `redeem_gift_card` RPC writes for a fully-gifted job. Nothing here changes
 * payment or escrow LOGIC; it is a read-only confirmation lookup that decides
 * which of four honest things the page is allowed to say.
 *
 *   held      — payment_status is escrow / payout_pending. The money really is
 *               in escrow. Only here may the page say so.
 *   not_held  — payment_status proves no money was ever taken. We say that.
 *   unknown   — we could not read the row, the row is missing, the money has
 *               already moved on from escrow, the row still says 'unpaid'
 *               after the webhook grace window, or there is no job reference
 *               at all. We do NOT know that escrow holds this job's money —
 *               and the page must not imply the money was taken OR that it
 *               wasn't. It says plainly that it can't confirm, tells the user
 *               not to pay twice, and points at My Posts + support.
 *   bank_pending — 'unpaid' with the PaymentIntent stored (jobAwaitsBankPayment):
 *               a bank payment the poster finished, still settling. Says so;
 *               claims no money held (fix queue 12-03 JOB-097).
 *   checking  — the lookup is still in flight.
 *   not_yours — the signed-in account did not post this job (owner bug,
 *               2026-10-05: an admin account was shown another account's
 *               held payment). No claim, no amount, no poster actions.
 */
/**
 * `jobs.payment_status` values where "held securely until you confirm the work
 * is done" is literally true: the customer's money is captured and still
 * sitting in escrow. Mirrors the `jobs_payment_status_check` constraint — see
 * supabase/migrations/20260628000001_payment_status_add_failed_chargeback.sql.
 *
 * Deliberately narrow. `released`, `refunded` and `chargeback` are all states
 * where money HAS moved, so this screen's escrow copy would be false for them
 * even though nothing failed — they fall through to `unknown`, which sends the
 * user to My Posts where the job's real state is shown. Better to say "we
 * can't confirm that here" than to print a sentence that isn't true.
 */
// "released" added (ME-041, lh-money-escrow 2026-09-04): re-opening this
// return URL for a job whose payout already completed fell through every
// poll attempt (matched neither set) and landed on the "hasn't been
// confirmed on our side yet… please don't pay again" pending copy — actively
// wrong for a payment that not only succeeded but has already been paid out.
// `released` means the charge succeeded at least as much as `escrow` did.
const HELD_STATUSES = new Set(["escrow", "payout_pending", "released"]);
const SmsPhonePrompt = optionalLazy(() => import("@/components/notificationPreferences/SmsPhonePrompt").then((m) => ({ default: m.SmsPhonePrompt })), "SmsPhonePrompt");

/** States that mean this job never got funded. */
const NOT_HELD_STATUSES = new Set(["failed", "cancelled", "abandoned"]);

/**
 * Stripe bounces the browser to `success_url` the instant checkout completes;
 * the webhook that flips `payment_status` off 'unpaid' lands a beat later. So
 * a row that still reads 'unpaid' is a RACE, not a failure — poll briefly
 * before admitting we can't confirm.
 *
 * A read ERROR is deliberately NOT retried on this timer: it tells us nothing
 * about the payment either way, so the honest move is to say so immediately
 * and hand the user a Try again button, rather than sit on a spinner.
 */
const PENDING_POLL_ATTEMPTS = 4;
const PENDING_POLL_INTERVAL_MS = 1_500;
// JOB-126 (audit 12-03): after the quick polls the page says so calmly and keeps checking (backing off to 30 s, ~5 min).
const BACKGROUND_POLL_MAX_MS = 30_000;
const BACKGROUND_POLL_ATTEMPTS = 14;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PaymentSuccess = () => {
  const navigate = useNavigate();
  const { underAge, explain: explainAgeGate } = useAgeGate();
  const [searchParams] = useSearchParams();
  // The job id flows through either the success URL (Stripe-driven) or
  // the stashed `helpr_last_posted_job_id` (set right after job insert).
  // We resolve it once and use it for share / repost / view-applicants.
  // Q305: only a well-formed uuid is ever sent to Postgres; anything else
  // (a hand-edited or truncated link) is treated as having no reference.
  const rawJobId =
    searchParams.get("job_id") ||
    (typeof window !== "undefined" ? safeStorage.getItem("helpr_last_posted_job_id") : null) ||
    null;
  const resolvedJobId = rawJobId && UUID_RE.test(rawJobId) ? rawJobId : null;
  const [sharing, setSharing] = useState(false);
  // The held-in-escrow amount, read in the confirmation lookup for display.
  // Only ever rendered in the `held` branch — quoting an amount next to an
  // unconfirmed payment would re-introduce exactly the claim this screen is
  // no longer allowed to make.
  const [escrowAmount, setEscrowAmount] = useState<number | null>(null);
  // JOB-103: what the poster paid in all, for its own line.
  const [chargedJob, setChargedJob] = useState<PosterChargedJob | null>(null);
  // JOB-104: a card hold released because nobody was hired ends 'cancelled'; nothing failed, so it says so.
  const [releasedHoldTitle, setReleasedHoldTitle] = useState<string | null>(null);
  // Job category, read in the same lookup, purely to pick the materials list.
  // Null (or a category with no entry in categoryMaterials) renders nothing.
  const [category, setCategory] = useState<string | null>(null);
  // ME-041: distinguishes "still escrowed, releases on your confirmation"
  // from "already released" — both are `isHeld`, but they are not the same
  // claim, and the escrow copy below is false for the second one.
  const [alreadyReleased, setAlreadyReleased] = useState(false);
  // Q2087: payout_pending = both sides confirmed and the payout is scheduled, so "held until you confirm" is false.
  const [payingOut, setPayingOut] = useState(false);
  const [cardHold, setCardHold] = useState<CardHoldLine | null>(null); // Q2399: card only HELD; cardHoldRead.ts words it
  const [confirmState, setConfirmState] = useState<ConfirmState>(resolvedJobId ? "checking" : "unknown");
  const [unknownReason, setUnknownReason] = useState<UnknownReason>(
    resolvedJobId ? "unreachable" : "no-reference",
  );
  // Bumped by the Try again button to re-run the confirmation lookup.
  const [confirmAttempt, setConfirmAttempt] = useState(0);

  const isHeld = confirmState === "held";
  // Q1788: the job's real stage (jobs.status), read with the payment state.
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  const lifecycleStep = lifecycleStepFor(jobStatus, alreadyReleased);
  const [directOffer, setDirectOffer] = useState(false);
  // Board 56: "live" only while Helprs can find it (paymentReturnCopy.ts).
  const live = jobStatus === "open" && !alreadyReleased && !directOffer;
  const applicants = usePostedJobApplicants(resolvedJobId, isHeld && lifecycleStep === 0); // FTU-0282
  const declutterOrderId = useDeclutterOrderIdForJob(resolvedJobId, isHeld); // DEC-534: back to the purchase

  // JOB-102: a held direct offer is sent to one Helpr, not live for everyone.
  const variant = confirmState === "held" && directOffer ? "offer" : confirmState === "not_held" && releasedHoldTitle != null ? "released" : null;
  usePageTitle(paymentPageTitle(confirmState, live, variant));
  // Q1942: a Declutter "Add a Helpr" job whose order link failed at posting is linked again, and told here if not.
  useTellPendingSetupLink(resolvedJobId);
  // JOB-056: notes, pets or photos that did not attach at posting, told where they can be read.
  useTellPostPartial(resolvedJobId);

  /**
   * Share the just-posted job so a neighbour can see it and apply.
   *
   * THREE THINGS WERE WRONG HERE, none of which threw or logged.
   *
   * 1. The link was `/home?job=<id>`. `/home` is a `ProtectedRoute`,
   *    so a recipient without an account was bounced to
   *    `/login?redirect=%2Fdashboard%3Fjob%3D…` (verified against production,
   *    signed out) — a login wall in place of the job. And `Dashboard` never
   *    reads a `?job=` param at all, so even a signed-in recipient landed on
   *    their own dashboard with the job nowhere in sight. It is now the same
   *    public `/jobs/:id` preview route `ShareJobButton` uses, which renders
   *    for guests and routes Apply to signup.
   * 2. There was no `text` — the OS got a bare URL, so the recipient saw a
   *    naked link with no idea what it was or who sent it.
   * 3. The ladder was a third private copy of the share chain, and its last
   *    rung was `else if (navigator.clipboard?.writeText)`. When neither
   *    `navigator.share` NOR `navigator.clipboard` exists — desktop Safari on
   *    an insecure origin, older browsers — every branch was skipped and the
   *    function returned having done nothing and said nothing. Reproduced: the
   *    tap produced zero side effects and zero toasts. Even the branch that
   *    DID copy gave no feedback. `shareNative` owns all of it now and every
   *    rung ends in something the user can perceive.
   */
  const handleShareJob = async () => {
    if (sharing || !resolvedJobId) return;
    setSharing(true);
    void hapticLight();
    const url = `${getPublicSiteUrl()}/jobs/${resolvedJobId}?ref=share`;
    const text = "I just posted a job on Louisiana Helpr. Can you help, or know someone who can?";
    try {
      await shareNative({
        title: "Job posted on Helpr",
        text,
        url,
        dialogTitle: "Share this job",
        clipboardText: `${text}\n${url}`,
      });
    } finally {
      setSharing(false);
    }
  };

  const handlePostAnother = () => {
    void hapticLight();
    // Clear the cached id so the next visit to this page doesn't re-surface the wrong job.
    try {
      safeStorage.removeItem("helpr_last_posted_job_id");
    } catch {
      // Silent by design: this only clears a convenience pointer to the job
      // just posted. A stale value is read defensively everywhere it is used,
      // and safeStorage already swallows the private-mode throw.
    }
    // Q1586(c): another post is greyed out under 18 (unreachable today: an
    // under-18 member cannot post the first one).
    if (underAge) {
      explainAgeGate("post");
      return;
    }
    // Owner, 2026-10-21: "Post another" starts FRESH, never pre-filled with the job just posted
    // (a ?rebook= link copied it). Repost lives on Post a job's own Repost tile.
    navigate("/post-job");
  };

  const handleViewApplicants = (linkJob = true) => {
    // `linkJob` false (JOB-097 / FTU-0267 / FTU-0268): a job we haven't confirmed as paid is in no Posted bucket, so
    // a `?job=` link to it toasted "That job is no longer in Posted." Plain Posts shows a bank payment on its way.
    void hapticLight();
    try {
      safeStorage.removeItem("helpr_last_posted_job_id");
    } catch {
      // Silent by design: this only clears a convenience pointer to the job
      // just posted. A stale value is read defensively everywhere it is used,
      // and safeStorage already swallows the private-mode throw.
    }
    if (resolvedJobId && linkJob) {
      navigate(`/posts?job=${resolvedJobId}`);
    } else {
      navigate("/posts");
    }
  };

  // FTU-0268: a failed payment is retried from Post a job (Posts never shows an unpaid job). JOB-104: the finish link
  // loads the server row on any device, not a draft that only lives on the device that made it.
  const handleTryPaymentAgain = () => {
    void hapticLight();
    // A released hold's job was posted and closed with nobody hired, so it is posted again (a repost), not finished.
    navigate(!resolvedJobId ? "/post-job" : releasedHoldTitle != null ? `/post-job?rebook=${resolvedJobId}` : checkoutNudgeLink(resolvedJobId));
  };

  const handleRetryConfirm = useCallback(() => {
    void hapticLight();
    setConfirmAttempt((n) => n + 1);
  }, []);

  // Funnel events for the checkout return. Fired ONCE, from the confirmation
  // lookup, for everyone except a signed-in account the lookup proved did not
  // post the job (Q1386b: a non-poster opening the link used to be counted as
  // a payment). Still NOT gated on the payment being confirmed held: a failed
  // or unreadable lookup must not drop the checkout-completed funnel step.
  const returnEventsFired = useRef(false);
  const fireReturnEvents = useCallback(() => {
    if (returnEventsFired.current) return;
    returnEventsFired.current = true;
    // OPEN.md item "payment_made fires on any /payment-success visit": only a checkout RETURN counts, and
    // every one names its job in the link (create-payment's success_url and
    // its gift-covered return are both `/payment-success?job_id=<id>`). A
    // visit without a well-formed job_id in the URL (a bookmark, the browser
    // history, a robot, or the stored last-posted fallback above) is not a
    // payment: measured 2026-10-15, such visits were 2378 of 2487
    // payment_made rows.
    const urlJobId = searchParams.get("job_id");
    if (!urlJobId || !UUID_RE.test(urlJobId)) return;
    const jobId = urlJobId;
    const ppoProps = ppoTrackingProps();
    // Funnel: customer returned from checkout — closes the customer funnel
    // that previously stopped at job_posted with no record of payment.
    track(AhaEvent.PaymentMade, { job_id: jobId, ...ppoProps });
  }, [searchParams]);

  // Q2003: a post's pending notifications ask is offered here, on the page it comes back to (waits for any open dialog).
  useEffect(() => {
    offerPushAskAfterPostReturn();
  }, []);

  // First-payment aha (Q2114, Q2115): once, and only after the lookup has READ this job as paid (the webhook often
  // lands after the first read, which is what the poll waits for), for the same well-formed checkout return.
  const firstPaymentFired = useRef(false);
  const fireFirstPayment = useCallback(() => {
    if (firstPaymentFired.current) return;
    const linkJobId = searchParams.get("job_id");
    if (!linkJobId || !UUID_RE.test(linkJobId)) return;
    firstPaymentFired.current = true;
    void trackFirstPaymentCollected(linkJobId, ppoTrackingProps());
  }, [searchParams]);

  // ── The confirmation lookup ───────────────────────────────────────────
  // Read-only. Decides which claim the page is allowed to make; touches no
  // payment or escrow logic.
  useEffect(() => {
    if (!resolvedJobId) {
      setConfirmState("unknown");
      setUnknownReason("no-reference");
      fireReturnEvents();
      return;
    }
    let cancelled = false;
    setConfirmState("checking");
    void (async () => {
      let sawReadError = false;
      // Audit 11-21 (L29): a well-formed id with no row the poster can read was told "We couldn't reach our records";
      // the read did answer, with nothing. Only when EVERY attempt answers with no row is that its own reason
      // (not-found): right after Stripe a just-paid poster's first read can briefly come back empty (the session
      // settling, a lagging replica), so an empty read keeps polling (lh-money-escrow review).
      let lastNoRow = false;
      let shownPending = false;
      // Who is asking: only the job's poster may be told this payment is held.
      const { data: auth, error: authError } = await supabase.auth.getSession();
      if (cancelled) return;
      const viewerId = authError ? null : auth.session?.user?.id ?? null;
      for (let attempt = 0; attempt < PENDING_POLL_ATTEMPTS + BACKGROUND_POLL_ATTEMPTS; attempt += 1) {
        if (attempt >= PENDING_POLL_ATTEMPTS) {
          // JOB-126: the quick polls ran out on a row that still reads unpaid. Say so calmly, keep checking.
          if (lastNoRow) break;
          if (!shownPending) { shownPending = true; fireReturnEvents(); setUnknownReason("pending"); setConfirmState("unknown"); }
          await sleep(Math.min(BACKGROUND_POLL_MAX_MS, PENDING_POLL_INTERVAL_MS * 2 ** (attempt - PENDING_POLL_ATTEMPTS + 1)));
          if (cancelled) return;
        } else if (attempt > 0) {
          await sleep(PENDING_POLL_INTERVAL_MS);
          if (cancelled) return;
        }
        const { data, error } = await supabase
          .from("jobs")
          .select("budget, urgent_fee, customer_fee_amount, sales_tax_amount, onboarding_fee_amount, title, category, payment_status, customer_id, status, stripe_payment_intent_id")
          .eq("id", resolvedJobId)
          .maybeSingle();
        if (cancelled) return;

        if (error) {
          // We asked and could not get an answer. That is evidence of
          // nothing about the payment, so stop and say exactly that.
          report(error, { tags: { source: "PaymentSuccess.confirmPayment" } });
          sawReadError = true;
          break;
        }
        if (!viewerId) {
          // No session to compare the row with: we cannot confirm, and must not guess.
          sawReadError = true;
          break;
        }
        if (!data) {
          // An answered read with no row: ask again; not-found only if every attempt says so.
          lastNoRow = true;
          continue;
        }
        lastNoRow = false;
        if (!isJobPoster(data.customer_id, viewerId)) {
          setConfirmState("not_yours");
          return;
        }
        fireReturnEvents();

        // JOB-103: escrow holds the budget plus the urgent bonus for the Helpr; tax and the setup fee are not held.
        if (typeof data.budget === "number") setEscrowAmount(data.budget + (typeof data.urgent_fee === "number" ? data.urgent_fee : 0));
        setChargedJob(data);
        if (typeof data.category === "string") setCategory(data.category);
        // Q1788: the stepper and the primary follow the job's real stage.
        setJobStatus(typeof data.status === "string" ? data.status : null);
        // The offeree is never read from jobs by a client (offeredHelperPrivacy): the sanctioned RPC answers the poster.

        const status = data.payment_status;
        if (status && HELD_STATUSES.has(status)) fireFirstPayment();
        if (status === "held" || (status && HELD_STATUSES.has(status))) {
          if (status === "released") setAlreadyReleased(true);
          if (status === "payout_pending") setPayingOut(true);
          // Once, only when held, and awaited before the held state: a direct offer never flashes
          // "Your job is live" first (money review notes, 2026-10-21). JOB-126: the two reads run together.
          // Only a card hold (Q2399) reads its own line, never the escrow copy.
          const [line, offerTargets] = await Promise.all([status === "held" ? readCardHoldLine(resolvedJobId) : Promise.resolve(null), fetchJobOfferTargets([resolvedJobId])]);
          if (cancelled) return;
          if (line) setCardHold(line);
          setDirectOffer(offerTargets.has(resolvedJobId));
          setConfirmState("held");
          return;
        }
        if (status && NOT_HELD_STATUSES.has(status)) {
          // JOB-104: a cancelled job whose card hold was released was never a failed payment.
          const holdReleased = status === "cancelled" && (await readCardHoldState(resolvedJobId)) === "released";
          if (cancelled) return;
          if (holdReleased) setReleasedHoldTitle(typeof data.title === "string" ? data.title : "");
          setConfirmState("not_held");
          return;
        }
        // JOB-097 (FTU-0267): a bank (ACH) Checkout completes with the job still 'unpaid' and its PaymentIntent
        // stored; the bank settles in up to 4 business days. Not a webhook race, so stop polling and say so.
        if (jobAwaitsBankPayment(data)) {
          setConfirmState("bank_pending");
          return;
        }
        // 'unpaid' / null → the webhook hasn't landed yet. Keep polling.
      }
      if (cancelled) return;
      fireReturnEvents(); // unreadable or still pending: we cannot say it is not the poster
      setUnknownReason(sawReadError ? "unreachable" : lastNoRow ? "not-found" : "pending");
      setConfirmState("unknown");
    })();
    return () => { cancelled = true; };
  }, [resolvedJobId, confirmAttempt, fireReturnEvents, fireFirstPayment]);

  // Celebrate only what we actually confirmed. The success haptic used to
  // fire on mount, i.e. also when every request behind this screen had died.
  const celebrated = useRef(false);
  useEffect(() => {
    if (isHeld && !celebrated.current) {
      celebrated.current = true;
      hapticSuccess();
      // JOB-076: the first-post confetti waits for money that is really held (it fired before checkout, so a
      // failed or abandoned payment still celebrated and used up one of the three per device).
      void maybeFireFirstPostConfetti();
      // Paid: drop the draft kept through checkout, but only when it was sent to
      // Checkout for THIS job (Q1873); a cancel keeps "Load Draft".
      if (resolvedJobId) dropDraftPaidAs(resolvedJobId);
    }
  }, [isHeld, resolvedJobId]);

  const heading = paymentHeading(confirmState, live, variant);
  const unknownBody = unknownPaymentBody(unknownReason);

  return (
    // `centerColumn`: without it AuthShell snaps to `items-start` and the
    // card pins to the left edge (measured at 1440: card x 48–496, dead
    // canvas across the other ~940px). Same prop, same reason as Signup.
    // hideHeader (owner, 2026-10-05): the Helpr·LA wordmark and its
    // "PAYMENT AUTHORIZED" eyebrow repeated the card's own headline.
    // Audit 11-21 (L30): at 1440 the card sat on soft grey blobs while the phone page is white. A plain white page.
    <AuthShell hideBack hideHeader centerColumn maxWidth="md">
      <div className="liquid-glass p-7 sm:p-8 space-y-6 text-center">
        <PaymentStateMark isHeld={isHeld} confirmState={confirmState} />

        <div className="space-y-2">
          {/* mt-2: the space-y-2 gap the hidden eyebrow span gave it, which
              outranked its mt-1 (Q1129), kept so nothing moves.
              No `truncate` here. PLATFORM_CONVENTIONS exempts centred
              full-screen outcome states from the one-line-title rule for
              exactly this reason: with it, the unconfirmed-payment heading
              cut to "We couldn't confirm your …" at 375 — the one screen
              where the user most needs the whole sentence. Wrapping is the
              lesser evil, same call as DashboardBlockedScreen. */}
          <h1 className="text-page-title leading-tight mt-2 text-balance">{heading}</h1>
          {/* V-296 (visual audit 12-3): 15px in the full olive, not 13px light grey: this is the line people need. */}
          <p
            className="font-sans text-ds-15 leading-relaxed"
            style={{ color: "hsl(var(--olivewood))" }}
            aria-live="polite"
          >
            <PaymentReturnBody
              confirmState={confirmState} cardHold={cardHold} escrowAmount={escrowAmount} chargedJob={chargedJob}
              releasedHoldTitle={releasedHoldTitle} alreadyReleased={alreadyReleased} payingOut={payingOut} unknownBody={unknownBody}
            />
          </p>
        </div>

        {/* The escrow promise, the lifecycle preview and the auto-release
            window all describe what happens to money we are holding. They
            render ONLY when we have confirmed we're holding it. */}
        {/* Owner-approved 2026-10-27: the one-time "Add your phone" ask at a member's FIRST job (the server decides). */}
        {isHeld && <Suspense fallback={null}><SmsPhonePrompt moment="first_job" /></Suspense>}
        {isHeld && (
          <>
            <div className="space-y-3 text-left">
              {/* mt-3: the space-y-3 gap the hidden eyebrow gave it (Q1129). */}
              <PaymentLifecycleSteps current={lifecycleStep} directOffer={directOffer} />
              {lifecycleStep === 0 && !directOffer && <PaymentWhatsNext jobId={resolvedJobId} cardHold={cardHold} />}
              <p className="text-ds-11 font-sans leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                Nothing is released until you approve the work. If you haven't answered within {APPROVAL_WINDOW_HOURS} hours of your Helpr marking it done, Helpr support will reach out.
              </p>
            </div>
          </>
        )}

        <div className="space-y-2.5">
          {isHeld ? (
            <>
              {/* Primary CTA — View applicants. Most actionable next step for
                  the poster who just finished paying. */}
              <Button
                variant="primary"
                size="lg"
                onClick={() => handleViewApplicants()}
                className="w-full rounded-full"
              >
                {/* Q1788: applicants only matter while the job is still open. */}
                {/* JOB-102: a direct offer has no applicants; it waits on one Helpr. */}
                {lifecycleStep === 0 ? (directOffer ? "View offer" : applicants === 0 ? t("postJob.ret.seeYourJob") : "View applicants") : "View job"}
              </Button>
              {/* Secondary CTA row — share + post-another-like-this. Side by
                  side only where both labels fit at full size (12rem a
                  column), else stacked full width: in two forced columns
                  "Post Another" ran through its button's right edge at 375
                  (lead's look, 2026-10-13, Q1536). Same h-14 targets either
                  way. Guard: e2e/prod-audit/clipped-labels.spec.ts
                  ("no control's label runs past its own box"). */}
              <div className="grid gap-2.5 grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleShareJob}
                  disabled={sharing || !resolvedJobId}
                  className="w-full rounded-full"
                >
                  <Share2 className="w-4 h-4 mr-1" /> Share job
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePostAnother}
                  className="w-full rounded-full"
                >
                  <RotateCcw className="w-4 h-4 mr-1" /> Post another
                </Button>
              </div>
            </>
          ) : confirmState === "not_yours" ? null : (
            <>
              {/* Unconfirmed / failed / still-checking: the only honest primary
                  action is "go look at the job's real payment state". Sharing
                  or reposting a job we can't confirm is funded would be
                  actively misleading, so those CTAs are not offered here. */}
              <Button
                variant="primary"
                size="lg"
                onClick={confirmState === "not_held" ? handleTryPaymentAgain : () => handleViewApplicants(false)}
                className="w-full rounded-full"
              >
                {/* JOB-097: a bank payment on its way waits in Posts (PendingBankPayments), so it points there. */}
                {/* V-293: with no job in the link, the two buttons say in plain words which payment each one checks. */}
                {confirmState === "not_held" ? (releasedHoldTitle != null ? t("postJob.ret.postAgain") : t("postJob.ret.tryAgain")) : resolvedJobId ? "See your posted jobs" : t("postJob.ret.jobIPosted")}
              </Button>
              {/* F141 (owner UI audit 11-09): opened with no job reference, this page cannot tell a job's checkout from
                  a Declutter one, so it offers both lists. */}
              {(!resolvedJobId || declutterOrderId) && (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="payment-success-declutter-orders"
                  onClick={() => navigate(declutterOrderId ? declutterOrderPath(declutterOrderId) : "/declutter?tab=buying")}
                  className="w-full rounded-full"
                >
                  {declutterOrderId ? wordInLang("jw.page.seeDeclutterOrder", "See your Declutter order") : t("postJob.ret.boughtDeclutter")}
                </Button>
              )}
              {resolvedJobId && confirmState !== "not_held" && confirmState !== "bank_pending" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleRetryConfirm}
                  disabled={confirmState === "checking"}
                  className="w-full rounded-full"
                >
                  <RotateCcw className="w-4 h-4 mr-2" />
                  {confirmState === "checking" ? "Checking…" : "Try again"}
                </Button>
              )}
              {confirmState !== "checking" && confirmState !== "bank_pending" && <ContactSupportButton />}
            </>
          )}
          {/* "You might need" (affiliate list): after the job is posted and paid,
              below View Applicants / Share / Post Another, and ABOVE Back to
              Dashboard (owner, 2026-10-08). Collapsed by default; null for a
              category with no materials. Gated on `isHeld`: it presumes a funded job. */}
          {isHeld && category && <MaterialsPanel category={category} className="text-left" />}
          <GoToDashboardButton />
        </div>

      </div>
    </AuthShell>
  );
};

export default PaymentSuccess;

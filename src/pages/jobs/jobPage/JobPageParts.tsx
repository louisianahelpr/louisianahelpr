/**
 * The job page's pieces (boards 15, 42, 168, 169): the four-step tracker, the
 * poster's money card, the Helpr's take-home card and the "posted by" card.
 * Rust is money only (spec §1.1); every figure comes from the job row or the
 * real fee rule, or it is not shown (§1.5).
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { workIsBackWithHelper } from "@/components/job-card/activityFilters";
import { completedAndRefunded } from "@/lib/completedAndRefunded";
import { Link } from "react-router-dom";
import { getLang, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import "@/lib/i18n/enJobs";
import "@/lib/i18n/enJobWorking";
import { BadgeDollarSign, Loader2 } from "lucide-react";
import { JobStepPrimaryButton } from "@/components/job-card/JobActionRow";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { formatPriceExact, formatPriceFloor } from "@/lib/format";
import { useHelprPaidOut } from "@/hooks/useHelprPaidOut";
import { setupFeeWords } from "@/lib/takeHomeFeeWords";
import { computeNet } from "@/components/dashboard/JobPrice";
import { helperShareCount } from "@/lib/helperEarnings";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { DeclutterSellerCard } from "@/components/declutter/DeclutterSellerCard";
import { paidWaitsOnBankLine, useHelprPayoutWaitsOnBank } from "@/hooks/useHelprTakesTips";
import type { JobPageRow } from "./useJobPage";
import { JobProgress } from "@/components/tracker/JobProgress";
import { JobPetCareSheet } from "@/pages/jobs/JobPetCareSheet";
import { useJobRescheduled } from "@/hooks/useJobRescheduled";
import { useJobRefundedCents } from "@/hooks/useJobRefundedCents";
import { usePosterJobRefund } from "@/hooks/usePosterJobRefund";
import { refundedWords } from "@/lib/refundWords";
import { jobProgress } from "@/components/tracker/jobProgressState";
import { helperProgress } from "@/pages/jobs/appliedJobCard/steps/helperProgress";
import type { Job } from "@/components/job-card/activityConstants";
import { isFlatFeeJob, isGiveawayFixedPayJob } from "@/lib/helprFlatFee";
import { cancellationHelperShare } from "@/lib/cancellationHelperShare";
import { hasJobStarted, jobStartDateTime } from "@/lib/dateUtils";
import { hiringClosed } from "@/lib/offerDeadline";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { isExpiredListing } from "@/lib/expiredListing";
import { jobNextStep } from "@/components/tracker/jobNextStep";
import { approveDeadlineMs } from "./reviewTimeLeft";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";

/** The "What to fix" card (RevisionAsk): a card on a phone, flat inside the desktop side column. */
const CARD = "rounded-2xl border border-border bg-card p-4 lg:border-0 lg:p-0 lg:rounded-none lg:bg-transparent lg:!shadow-none";
/** Phone polish C #18 (11-25): the job page price is the dark ink every other price wears, at 24px (was 28px rust,
 * read 34px on a phone beside a 3-line title); rust stays for warnings. */
const MONEY = "text-[hsl(var(--ink-deep))]";

/** JobProgressState words that only say the job is up or offered. */
const BEFORE_HIRE_WORDS: ReadonlySet<string> = new Set(["Posted", "Offered"]);

/**
 * The job page's tracker is THE one tracker (owner, 2026-10-21): the same four segments and next line as
 * chat and the job cards (jobProgress). A Helpr browsing an open job is not on it yet: no tracker for them.
 */
export function JobTracker({ job, side, trackingStatus = null, pendingApplicants, otherFirst = null, hideNext = false, crewMember, offerOut = false, offerUntil = null, noShowRepostedOn = null, approveLeft = null, continueStep = null, helprCancelled = null }: {
  job: JobPageRow; side: "poster" | "helpr" | null; trackingStatus?: string | null; pendingApplicants?: number;
  /** The poster's offer or booking is out (JA-48 / JA-49): the line waits on that Helpr, never "Helprs to apply". */
  offerOut?: boolean;
  /** JA-49: when the pending direct offer runs out. */
  offerUntil?: string | null;
  /** JA-27: the day a no-show put this job back up ("Sat, Nov 1"), for the poster's line. */
  noShowRepostedOn?: string | null;
  /** Q2693: the hired Helpr cancelled and the job is open again: who and when, for the poster's line. */
  helprCancelled?: { name: string | null; at: string } | null;
  /** The poster's review window in words ("23h 52m left, then Helpr support steps in"), in the line itself. */
  approveLeft?: string | null;
  /** Continue another day (owner 2026-11-01): "Continuing Thu, Nov 5 at 9:00 AM · waiting on Yusef" over the tracker's own line. */
  continueStep?: NextStepValue | null;
  /** The page says the step above the tracker (OnTheWayNow): the tracker draws its bar without repeating the line. */
  hideNext?: boolean;
  /** The viewer is on this crew's roster (JA-33): whether they confirmed their spot. Undefined = not a crew member. */
  crewMember?: { confirmed: boolean };
  /** The other person's first name, as the page's own buttons name them ("Message Eli"); null reads "Your Helpr". */
  otherFirst?: string | null;
}) {
  const rescheduled = useJobRescheduled(job.id, !!side && job.status === "accepted");
  // Q2701: only a poster's cancelled, refunded job reads the refund ledger.
  const refundedCents = useJobRefundedCents(job.id, side === "poster" && job.status === "cancelled" && job.payment_status === "refunded");
  // F105: what the card kept on it (the Receipts numbers, the same the Posted card says), so the line says the card
  // processing cost isn't refunded.
  const refund = usePosterJobRefund(side === "poster" ? job : { id: job.id });
  if (!side) return null;
  // The Working card's own progress (helperProgress off the tracking row), so the page's line and the card's agree.
  const progress = jobProgress(job, {
    viewer: side,
    otherFirst,
    rescheduled,
    workUnderway: helperProgress(job as unknown as Job, trackingStatus).workUnderway,
    tracking: trackingStatus ? { status: trackingStatus } : null,
    pendingApplicants,
    crewMember,
    refundedCents,
    refundKeptCents: refund?.keptCents ?? null,
  });
  if (progress.stage === null && !progress.next) return null;
  // Polish audit 11-27 #9: a job never paid for says "Not posted yet" ONCE, in the money line under the price
  // (PosterMoneyNotes); the "Next: not posted yet: pay to post it" card and the tracker's grey "Not posted yet" said it
  // two more times above the page's own "Pay to post" button. Guard: src/pages/jobs/jobPage/JobPage.test.tsx ("says 'Not posted yet' once").
  if (progress.unpaid) return null;
  // THE STATUS LINE IS THE NEXT STEP (owner 11-01 12:05 PM): what to do or who we wait on, with its deadline, ABOVE the
  // bar (mockups 4 and 5); the bar draws no line of its own under it. Off the path the tracker keeps its own words.
  // FTU-1738 (fix queue 1203 Q3-33): after Mark done the hired Helpr is told who approves and by when, on the poster's
  // own clock (approveDeadlineMs: a fix sent is timed by its own deadline); a fix asked for is revisionLine's.
  const approveBy = side === "helpr" && !job.is_group_job && job.status !== "revision_requested" && !job.poster_completed_at ? approveDeadlineMs(job) : null;
  const step = hideNext ? null : continueStep ?? jobNextStep(progress, { side, otherFirst, pendingApplicants, offerOut, offerUntil, noShowRepostedOn, startPassed: job.status === "open" && hiringClosed(job), noShowStartPassed: noShowRepostedOn != null && hasJobStarted(job.date_needed, job.start_time ?? null), helprCancelled, approveBy, approveLeft, crew: job.is_group_job === true });
  return (
    <div data-job-tracker="" className="space-y-3">
      {step && <NextStep value={step} />}
      {/* W-POSTEDWORD (walk 12-29): before a hire there is no bar, so with the step said above a lone "Posted" or
          "Offered" was left under it. */}
      <JobProgress progress={step || hideNext ? { ...progress, next: "", ...(step && BEFORE_HIRE_WORDS.has(progress.word) ? { word: "" } : {}) } : progress} />
    </div>
  );
}

/** How the poster's money stands, from payment_status. Unlisted states print nothing rather than a guess. */
const HELD_LINE: Partial<Record<string, string>> = {
  // Owner 11-01: "Remove paid Louisiana Helpr holds until job is done." A paid (escrow) job prints no line here.
  // Q2399: the card is held (or, far out, only saved) at posting and charged at the hire.
  held: "Your card isn't charged until you hire a Helpr.",
  unpaid: "Not posted yet. Pay to post it so Helprs can see it.",
  abandoned: "Not posted yet. Pay to post it so Helprs can see it.",
  // Q2608 (Jobs audit 1102b row 22): the same words as the Job done sheet ("Paid to Eli · It's on its way to their bank").
  released: "Paid to your Helpr. It's on its way to their bank.",
};


/** JWO-20: dates in the reader's language, so a Spanish line never carries "Wed, Dec 30". */
const dateLocale = () => (getLang() === "es" ? "es-US" : "en-US");

/** "Sat, Oct 31 at 11:13 PM" in Louisiana time (the payout schedule is Louisiana's). */
function payoutWhen(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(dateLocale(), { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
  const time = d.toLocaleTimeString(dateLocale(), { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
  return wordInLang("jw.money.dayAt", `${day} at ${time}`, { day, time });
}

/** Area 04 #31 (11-18): the payout DAY alone ("Thu, Nov 19"): payouts go out on a day, and "at 1:16 AM" read as a promise. */
function payoutDay(iso: string): string {
  return new Date(iso).toLocaleDateString(dateLocale(), { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
}

/**
 * The poster's money once they approved (audit 2026-10-28 F32: a finished, released job still read "Your budget
 * $40" with no line at all, because payout_pending had none): that it was paid and released, when the Helpr's pay
 * goes out (jobs.payout_scheduled_at, the release's own schedule), and where the receipt is.
 */
const RELEASED = new Set(["payout_pending", "released"]);
function releasedLine(job: JobPageRow): string {
  if (job.payment_status === "released") return wordInLang("jw.money.paidHelpr", HELD_LINE.released!);
  const at = job.payout_scheduled_at && new Date(job.payout_scheduled_at).getTime() > Date.now() ? job.payout_scheduled_at : null;
  // Area 11 L3 (11-18): "Paid and released" read as final beside the Helpr Guarantee under it; the pay has not gone
  // out yet (payout_scheduled_at), so the line says only what is true now. Copy only.
  return at
    ? wordInLang("jw.money.helprPayOut", `Paid. Your Helpr's pay goes out ${payoutWhen(at)}.`, { when: payoutWhen(at) })
    : wordInLang("jw.money.helprPayNext", "Paid. Your Helpr's pay goes out with the next payout.");
}

/**
 * The poster's amount, on the RIGHT of the title block at every width (mockup 5; Q2599, owner 11-02: mockup 4's
 * "Job price" side box is overruled). The paid or held words are ONE sentence under it (PosterMoneyNotes),
 * from payment_status alone (JA-47: "Paid · held" beside "card held, not charged" said two things about one payment).
 */
export function PosterPrice({ job }: { job: JobPageRow }) {
  const amount = <p className={`text-ds-24 font-bold tabular-nums leading-none ${MONEY}`}>${formatPriceExact(job.budget)}</p>;
  return <div data-poster-money="" className="shrink-0 text-right">{amount}</div>;
}

/**
 * What the old budget card said that a word cannot (no box, under the header): the release and when the pay goes out,
 * why an unpaid job is not live, the receipt, and the applicant count. The "held" line is the header's word now.
 */
export function PosterMoneyNotes({ job, total, loading }: { job: JobPageRow; total: number; loading: boolean }) {
  // Area 03 H4 (design audit 11-18): the unpaid and held lines, the receipt link and the applicant count in Spanish too.
  const { t } = useLanguage();
  const heldWords: Partial<Record<string, string>> = { held: t("jp.heldLine"), unpaid: t("jp.unpaid"), abandoned: t("jp.unpaid") };
  const released = RELEASED.has(job.payment_status ?? "");
  // F108: a released job whose Helpr has no bank yet says so, never "on its way to their bank".
  const waitsOnBank = useHelprPayoutWaitsOnBank(released && !job.is_group_job ? job.helper_id : null);
  const status = job.payment_status ?? "";
  // ONE sentence about the money, from payment_status alone (JA-47); a paid (escrow) job has none (owner 11-01).
  // Lead 11-01 (B107): a cancelled job's tracker line already says the refund (JA-26,
  // jobProgressState cancelledLine), so the refund is said ONCE, there. An expired listing's line says only "No
  // Helpr was hired in time", so it keeps the refund line here. Guard: src/test/refundSaidOnce.test.tsx.
  const refundInTracker = status === "refunded" && (job.status === "cancelled" || job.status === "expired") && !isExpiredListing(job);
  // F105: an expired listing's refund says the Receipts numbers ("$28.83 refunded · Card processing cost isn't
  // refunded."), never a bare "Refunded to your card." that read as whole.
  const refund = usePosterJobRefund(job);
  const refundLine = status === "refunded" ? `${refundedWords(refund).replace(/\.$/, "")}.` : null;
  const line = released ? (waitsOnBank ? paidWaitsOnBankLine(waitsOnBank.firstName) : releasedLine(job)) : refundInTracker ? null : refundLine ?? heldWords[status] ?? HELD_LINE[status] ?? null;
  // JOB-464: a released job that also refunded part (an agreed refund, a split) says what came back, from the refund
  // ledger (payment_refunds), so "Paid to your Helpr" never stands alone over the full price.
  const partRefundCents = useJobRefundedCents(job.id, released);
  const partBack = released && partRefundCents ? `$${formatPriceExact(partRefundCents / 100)} of it came back to you.` : null;
  // Polish audit 11-27 #9: no applicant count on a job nobody can see yet (never paid for).
  const unposted = (NEVER_PAID_STATUSES as readonly string[]).includes(status);
  const count = job.status === "open" && !loading && total > 0 && !unposted;
  if (!line && !released && !count) return null;
  return (
    <div data-poster-money-notes="" className="space-y-1.5">
      {line && <p className="text-ds-13 text-muted-foreground">{line}</p>}
      {partBack && <p className="text-ds-13 text-muted-foreground" data-part-refund="">{partBack}</p>}
      {released && (
        <Link data-receipt-link="" to={`/profile?tab=receipts&job=${job.id}`} className="inline-block text-ds-14 font-semibold text-primary underline underline-offset-2">
          {t("jp.seeReceipt")}
        </Link>
      )}
      {/* Zero applicants is the page's own "No applicants yet" block (board 57), not a line here. */}
      {count && <p data-applicant-count="" className="text-ds-14 font-semibold">{total === 1 ? t("jp.applicantOne") : t("jp.applicantN", { n: total })}</p>}
    </div>
  );
}

/**
 * What a Helpr reads instead of a take-home when there is nothing to take home (audit 11-01 JA-24): a cancelled job,
 * a finished job that was refunded, or one where they were reported a no-show, pays them nothing (JOBS-3: a no-show member gets nothing), except a
 * poster's late cancel, whose fee is shared with them (poster_cancel_job: cancellation_fee > 0). Null = the normal box.
 * Guard: src/test/helprMoneyNotOnACancelledJob.test.tsx.
 */
function helprNoPayWords(job: JobPageRow, noShow = false): { title: string; line: string } | null {
  if (noShow) return { title: "Not paid", line: "You were reported as a no-show, so you aren't paid for this job." };
  // An admin's full refund leaves a finished job 'completed' with its payment 'refunded': no pay is coming.
  if (completedAndRefunded(job)) return { title: "Not paid", line: "This job was refunded, so there's nothing to pay out." };
  if (job.status !== "cancelled") return null;
  const fee = Number(job.cancellation_fee ?? 0);
  if (fee > 0 && !!job.cancelled_by && job.cancelled_by === job.customer_id) {
    // Q2696 (audit 1102e row 4): when, and the dollars, never "a share of the late-cancel fee" (owner 10-25: no fee
    // words). The amount is the cancel dialog's own quote of what void-cancelled-payments sends (cancellationHelperShare:
    // the flat job's exact whole dollars; a legacy job's floor, "at least"). Guard: src/test/lateCancelByPosterSaysTheMoney.test.tsx.
    const share = cancellationHelperShare(fee, job);
    const line = share.helperPayout > 0
      ? `${lateBy(job)}, so you get ${share.noFee || isFlatFeeJob(job) ? "" : "at least "}$${formatPriceFloor(share.helperPayout)} for your time.`
      : `${lateBy(job)}. Your part for your time comes to under $1, so there is no payment for it.`;
    return { title: "Cancelled late", line };
  }
  return { title: "Not paid", line: "This job was cancelled, so there's nothing to pay out." };
}

/**
 * "It was cancelled less than 24 hours before the start" (Louisiana start time), or "close to the start" without one.
 * F285 (audit 11-10): it named the rounded-up gap ("less than 23 hours"), which read as a different rule from the
 * 24-hour one everywhere else. It names the cancel ladder's own step instead (cancellationFeePercent: under 24 h,
 * under 2 h), with "an hour" kept for the last hour.
 */
function lateBy(job: Pick<JobPageRow, "cancelled_at" | "date_needed" | "start_time">): string {
  const start = job.date_needed && job.start_time ? jobStartDateTime(job.date_needed, job.start_time) : null;
  const atMs = Date.parse(job.cancelled_at ?? "");
  const left = start && !Number.isNaN(atMs) ? start.getTime() - atMs : NaN;
  if (Number.isNaN(left) || left <= 0) return "It was cancelled close to the start";
  const hours = left / 3_600_000;
  if (hours <= 1) return "It was cancelled less than an hour before the start";
  return `It was cancelled less than ${hours < 2 ? 2 : 24} hours before the start`;
}

/** The Helpr's take-home and the words that go with it (one computation: takeHomeOneComputation.test.ts). */
export function useHelprMoney(job: JobPageRow, noShow = false) {
  const noPay = helprNoPayWords(job, noShow);
  // JA-29: during a dispute the money is held, not theirs yet.
  const disputed = job.status === "disputed" || !!job.has_active_dispute;
  const firstPayoutFee = useFirstPayoutFeeDollars();
  const { profile } = useCurrentUser();
  // Split only on a group job (helperShareCount; helpersNeededSplitIsGroupGated).
  const helpers = helperShareCount(job);
  // A fee-stamped job pays by its stamp; an older unstamped job is
  // charged the viewer's own tier rate at payout, the same rate the feed's
  // "You earn" figure uses (useDashboardData: tierFeePercent of the profile).
  const tierPct = tierFeePercent(profile?.subscription_tier, profile?.subscription_expires_at);
  const net = computeNet(job.budget, tierPct, job.urgent_fee ?? 0, helpers, job.status === "disputed" ? 0 : firstPayoutFee, job).netEarnings;
  // Owner 2026-10-30: the giveaway shows its $50 with no words and no setup-fee line.
  const fixedPay = isGiveawayFixedPayJob(job);
  // Owner 2026-10-25: members never see the Helpr fee, its rate or its maths,
  // only the take-home (and the one-time setup fee on the payout it comes out of).
  const lines = [
    helpers > 1 ? wordInLang("pub.job.payShare", "Your share of a job for {n} Helprs.", { n: helpers }) : null,
    firstPayoutFee > 0 && !disputed && !fixedPay ? setupFeeWords(firstPayoutFee) : null,
  ].filter(Boolean) as string[];
  return { net, fixedPay, lines, noPay, disputed };
}

/**
 * The Helpr's amount, on the RIGHT of the page header like the poster's (owner 2026-11-01), "You take home" under it.
 * Nothing to take home (JA-24): the word ("Not paid", "Cancelled late") and no figure. A dispute (JA-29): the amount
 * with "On hold while we review" under it, never a certain take-home.
 */
export function HelprPrice({ job, noShow = false }: { job: JobPageRow; noShow?: boolean }) {
  const { net, fixedPay, noPay, disputed } = useHelprMoney(job, noShow);
  if (noPay) {
    return (
      <div data-helpr-money="" data-helpr-no-pay="" className="shrink-0 text-right">
        <p className="text-ds-16 font-bold leading-none">{noPay.title}</p>
      </div>
    );
  }
  return (
    <div data-helpr-money="" className="shrink-0 text-right">
      {/* Owner 11-01: "Remove you take home." The figure stands alone; a screen reader still hears "Your pay". */}
      <p className={`text-ds-24 font-bold tabular-nums leading-none ${MONEY}`}>{!fixedPay && <span className="sr-only">{wordInLang("jw.money.yourPay", "Your pay")} </span>}${formatPriceFloor(net)}</p>
      {/* Owner 2026-11-27: the job's own page shows the figure alone (no "after fees"). Guard: jobRowsPriceAlone1127.test.tsx. */}
      {disputed && <p data-helpr-money-held="" className="mt-1 text-ds-12 font-semibold text-muted-foreground">{wordInLang("jw.money.onHold", "On hold while we review")}</p>}
    </div>
  );
}

/** F287 (audit 11-10): a paid job names what was sent and when ("Paid out $83 on Mon, Nov 9 at 2:10 PM."), from the
 *  Helpr's own paid payout_transfers rows (useHelprPaidOut); the old words until that read answers. */
function PaidOutLine({ jobId, fallback }: { jobId: string; fallback: string }) {
  const { user } = useCurrentUser();
  const out = useHelprPaidOut(jobId, user?.id, true);
  const words = out
    ? wordInLang("jw.done.paidOut", `Paid out $${formatPriceExact(out.cents / 100)} on ${payoutWhen(out.at)}.`, { amount: `$${formatPriceExact(out.cents / 100)}`, day: payoutWhen(out.at) })
    : fallback;
  return <p data-helpr-paid="" className="text-ds-14 font-semibold text-foreground">{words}</p>;
}

/** JOB-286: the one button that starts payout setup (or, while setup is not offered, the paused notice). */
function HelprBankSetup() {
  const { t } = useLanguage();
  const setupPaused = usePayoutSetupPaused();
  const { start, loading } = useStartPayoutSetup("job_page");
  if (setupPaused) return <PayoutSetupPausedNotice compact />;
  return (
    <div data-helpr-payout-setup="" className="pt-1">
      <JobStepPrimaryButton
        icon={loading ? Loader2 : BadgeDollarSign}
        iconClassName={loading ? "animate-spin" : undefined}
        label={t("jw.payout.setUpBtn")}
        onClick={() => void start()}
        disabled={loading}
      />
    </div>
  );
}

/**
 * Under the header: a crew share and the one-time setup fee; and for the hired Helpr of a finished, approved job, that
 * it is paid and when the pay goes out (JA-22, Jobs audit 11-01: the poster's page said it, the Helpr's did not).
 * A job that pays them nothing says why (JA-24) and nothing else; a held one never says it is paid.
 */
export function HelprMoneyNotes({ job, hired, noShow = false }: { job: JobPageRow; hired: boolean; noShow?: boolean }) {
  const { net, lines, noPay, disputed } = useHelprMoney(job, noShow);
  const { t } = useLanguage();
  const { profile } = useCurrentUser();
  if (noPay) {
    return (
      <div data-helpr-money-notes="" className="space-y-1.5">
        <p className="text-ds-13 text-muted-foreground">{noPay.line}</p>
      </div>
    );
  }
  const approved = hired && !disputed && RELEASED.has(job.payment_status ?? "");
  const at = approved && job.payout_scheduled_at && new Date(job.payout_scheduled_at).getTime() > Date.now() ? job.payout_scheduled_at : null;
  // JOB-286 (audit 12-03): approved, but no payout account is ready, so nothing goes out on the scheduled day. Say what
  // to do (the Money page's and the Working card's rule), with the one button that starts payout setup.
  const waitsOnBank = approved && job.payment_status === "payout_pending" && !!profile && !payoutAccountReady(profile);
  const paid = !approved ? null
    : waitsOnBank ? t("jw.payout.addBank", { amount: `$${formatPriceFloor(net)}` })
    : job.payment_status === "released" ? wordInLang("jw.done.paidOutNoAmount", "Approved and paid out to you.")
    : wordInLang(at ? "jw.done.payGoesOut" : "jw.money.payNext",
      at ? `Approved. Your pay goes out ${payoutDay(at)}.` : "Approved. Your pay goes out with the next payout.",
      { day: at ? payoutDay(at) : "" });
  // FTU-1741 (audit 12-16): Helprs only ever see funded jobs, but the page never said so. Before the hire, a held
  // payment is said once, the landing page's promise ("held until the work is done") on the job itself.
  // JFI-04: only "escrow" is money Helpr has (a bank payment that arrived, a gift card, a charged card). "held" is a card
  // that was saved, or held near the job's day, and is charged at the hire (_shared/cardHold.ts), so it says that.
  const beforeHire = !hired && !disputed && job.status === "open";
  // On a repeating job that is the first visit's pay only; charge-recurring-visits takes each later one on its own.
  const repeats = !job.parent_job_id && (job.recurrence_days?.length ?? 0) > 0;
  const heldLine = !beforeHire ? null
    : job.payment_status === "escrow" ? t(repeats ? "jw.page.payHeldRepeats" : "jw.page.payHeld")
    : job.payment_status === "held" ? t(repeats ? "jw.page.payAtHireRepeats" : "jw.page.payAtHire") : null;
  if (!paid && !heldLine && lines.length === 0) return null;
  return (
    <div data-helpr-money-notes="" className="space-y-1.5">
      {heldLine && <p data-helpr-pay-held="" className="text-ds-13 text-muted-foreground">{heldLine}</p>}
      {paid && job.payment_status === "released" ? <PaidOutLine jobId={job.id} fallback={paid} />
        : paid && <p data-helpr-paid="" className="text-ds-14 font-semibold text-foreground">{paid}</p>}
      {waitsOnBank && <HelprBankSetup />}
      {lines.length > 0 && <p className="text-ds-13 text-muted-foreground">{lines.join(" ")}</p>}
    </div>
  );
}

/**
 * WHAT TO FIX, ON THE PAGE (audit 11-01 JA-31): a job sent back for a fix said "Dana asked for a fix" and never what or
 * by when; the Helpr had to open the Working card. The poster's own words (revision_note) and the fix deadline
 * (revision_deadline, Louisiana time) show here for both parties while the fix is open. Nothing when neither is set.
 * Guard: src/test/revisionNoteOnJobPage.test.tsx.
 */
export function RevisionAsk({ job, side, posterFirst }: { job: JobPageRow; side: "poster" | "helpr"; posterFirst?: string | null }) {
  if (job.status !== "revision_requested") return null;
  const note = (job.revision_note ?? "").trim();
  // Q2668: once the Helpr marked the fix done, no deadline is left to meet here (the step line says who checks it, by when).
  // Audit 11-30 Medium #23: "sent" is the tracker's own test (workIsBackWithHelper: a resubmission after the ask counts,
  // not only revision_completed_at), so a sent fix says when it was sent, never "Fix it ... by Thu, Nov 12" 18 days on.
  const sent = !!job.revision_requested_at && !workIsBackWithHelper(job);
  const sentAt = sent ? (job.revision_completed_at ?? job.helper_completed_at ?? null) : null;
  const dueMs = sent ? NaN : Date.parse(job.revision_deadline ?? "");
  const stamp = (ms: number, withClock: boolean) => new Date(ms).toLocaleString(dateLocale(), { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", ...(withClock ? { hour: "numeric", minute: "2-digit" } : {}) });
  const sentLine = sentAt && !Number.isNaN(Date.parse(sentAt))
    ? wordInLang(side === "poster" ? "jw.fix.sentPoster" : "jw.fix.sentHelpr",
      `${side === "poster" ? "The fix was sent on" : "You sent the fix on"} ${stamp(Date.parse(sentAt), false)}.`, { when: stamp(Date.parse(sentAt), false) })
    : null;
  if (!note && Number.isNaN(dueMs) && !sentLine) return null;
  const due = Number.isNaN(dueMs) ? null : stamp(dueMs, true);
  const overdue = !Number.isNaN(dueMs) && dueMs < Date.now();
  const name = posterFirst?.trim() ?? "";
  const whose = side === "poster" ? wordInLang("jw.fix.yourNote", "Your note")
    : name ? wordInLang("jw.fix.nameNote", `${name}'s note`, { name }) : wordInLang("jw.fix.theirNote", "Their note");
  const title = wordInLang("jw.fix.title", "What to fix");
  const dueKey = overdue ? "jw.fix.wasDue" : side === "poster" ? "jw.fix.dueBy" : "jw.fix.fixBy";
  return (
    <section aria-label={title} data-revision-ask="" className={CARD}>
      <p className="text-ds-15 font-semibold">{title}</p>
      {note && <p className="mt-1.5 whitespace-pre-line text-ds-14 [overflow-wrap:anywhere]"><span className="font-semibold">{whose}: </span>{note}</p>}
      {sentLine && <p data-revision-sent="" className="mt-1.5 text-ds-13 text-muted-foreground">{sentLine}</p>}
      {due && <p className="mt-1.5 text-ds-13 text-muted-foreground">{wordInLang(dueKey, `${overdue ? `This was due ${stamp(dueMs, false)}.` : `${side === "poster" ? "The fix is due by" : "Fix it, then tap Mark fix done by"} ${due}.`}`, { when: overdue ? stamp(dueMs, false) : due })}</p>}
    </section>
  );
}

const PET_CARE_LIVE = new Set<string>(["accepted", "in_progress", "revision_requested"]);
/** JOB-258: the hired sitter keeps the pet's care sheet on the job page while the job is live (the sheet hides itself with
 *  no pets). SEC-10: from their yes, as the server (get_job_pets) answers; asking earlier would hold its empty answer.
 *  A crew member's yes is on their own roster row (crewConfirmed); their job stays "open" until the crew is booked. */
export function HiredPetCare({ job, userId, crewConfirmed }: { job: JobPageRow; userId: string; crewConfirmed: boolean }) {
  const saidYes = crewConfirmed || (job.helper_id === userId && !!job.helper_confirmed_at);
  const live = PET_CARE_LIVE.has(job.status ?? "") || (crewConfirmed && job.status === "open");
  if (!saidYes || !live || job.category !== "pet_care") return null;
  return <JobPetCareSheet jobId={job.id} />;
}

export function PostedBy({ posterId }: { posterId: string }) {
  const { t } = useLanguage();
  return (
    <section aria-labelledby="job-page-posted-by">
      {/* V-111 (fix queue 1203): say who this person is to the job, at every width. */}
      <h2 id="job-page-posted-by" data-posted-by-heading="" className="mb-1.5 text-ds-13 font-medium text-muted-foreground">{t("jobPage.postedBy")}</h2>
      <DeclutterSellerCard sellerId={posterId} noun="poster" seeLabel={t("jobPage.seePoster")} />
    </section>
  );
}

/**
 * AUD31-80: the poster's page never named the hired Helpr (PostedBy is the Helpr's view of the poster). The poster now
 * sees the same person card for their Helpr; "Message <name>" is already the page's own button (posterPageActions).
 */
export function HiredHelpr({ helprId }: { helprId: string }) {
  const { t } = useLanguage();
  return (
    <section aria-label={t("jobPage.yourHelpr")}>
      {/* V-142 (visual audit 12-3): the card had no heading, so it was not clear this is who did the job. */}
      <h2 data-hired-helpr-heading="" className="mb-1.5 text-ds-13 font-medium text-muted-foreground">{t("jobPage.yourHelpr")}</h2>
      <DeclutterSellerCard sellerId={helprId} noun="Helpr" seeLabel={t("jobPage.seeHelpr")} />
    </section>
  );
}

/** DEC-534: the Declutter listings or purchase a job came from (one line; nothing for other jobs). */
export { DeclutterJobOrigin } from "@/components/declutter/DeclutterJobOrigin";

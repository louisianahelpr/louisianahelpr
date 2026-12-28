import { useState } from "react";
import { serviceDate } from "./homeHistoryDates";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useQuery } from "@tanstack/react-query";
import { Gift, Loader2, Share2 } from "lucide-react";
import { jobIsUnfundedDraft } from "@/components/job-card/activityFilters";
import { supabase } from "@/integrations/supabase/client";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useAuthReady } from "@/hooks/useAuthReady";
import { shareNative } from "@/lib/nativeShare";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { publicReviewIds } from "@/hooks/useProfileTabData";
import { formatCategory, formatPrice, formatPriceFloor, wrappedSeasonLabel } from "@/lib/format";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { earnedDollarsWithLedger, isEarnedJob } from "@/components/profile/earningsTab/earningsTabHelpers";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { jobLocalMidnightMs } from "../../../supabase/functions/_shared/cancellationFee";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
// The tab's NAME comes from the registry, not from a template rebuilt here.
// Both used to compute it independently and the two disagreed: the registry
// said the literal "Helpr Wrapped", this screen said "Your 2026 so far", and
// the loading header rendered the first while the loaded screen rendered the
// second — in the same box, one frame apart. Now there is one expression, in
// TAB_TITLES, and this screen reads it.
import { TAB_TITLES } from "./types";
import { StatCard, WrappedPreviewTiles, type StatCardProps } from "./WrappedStatCard";
import { WrappedEmptyYear } from "./WrappedEmptyYear";
import { wordInLang } from "@/lib/i18n/inLang";
import { posterKeptPaidDollars, type PosterChargedJob } from "@/lib/posterJobCost";
import { readJobsAheadOfDb } from "@/lib/jobColumns";

const YEAR = new Date().getFullYear();
// "Wrapped" in December, "so far" the rest of the year (see LH-39).
const SEASON = wrappedSeasonLabel();

// NO HOURS TILE. The "earned" card used to carry a "~26 hrs" sublabel computed
// as `totalEarned / 15` — an undisclosed $15/hr assumption rendered in the same
// grid, at the same weight, as the figures that are actually measured. Nothing
// in this app records hours: not the job row, not the tracker, not the payout.
// So the number was a guess wearing a measurement's clothes, on the ONE screen
// built to be screenshotted and posted publicly, where a caption cannot travel
// with it. Disclosing the rate in the sublabel was the alternative and it is
// not enough — "~26 hrs (at $15/hr)" still leaves "26 hrs" as the thing a
// reader repeats. It is gone rather than annotated.

interface WrappedStats {
  jobsPosted: number;
  totalSpent: number;
  jobsCompleted: number;
  totalEarned: number;
  uniquePeople: number;
  topCategory: string | null;
  avgRating: number | null;
  reviewsGiven: number;
  reviewsReceived: number;
  /** True when at least one (but not every) stat query failed, so the
   *  numbers below are an undercount rather than the whole year. */
  incomplete: boolean;
}

/** One posted job as Wrapped reads it: the activity fields plus every column the poster's charge is built from. */
interface WrappedPostedJob extends PosterChargedJob {
  id: string;
  category: string | null;
  helper_id: string | null;
  status: string;
  payment_status: string | null;
  created_at: string;
  poster_completed_at: string | null;
  helper_completed_at: string | null;
}

async function fetchWrappedStats(userId: string, firstPayoutFee = 0): Promise<WrappedStats> {
  // The year window is the PLATFORM's year, not UTC's. `${YEAR}-01-01T00:00Z`
  // is 6pm on Dec 31 of the previous year in Louisiana, so the UTC bounds
  // silently pulled in the last six hours of last year and dropped the last
  // six hours of this one — including New Year's Eve, which is exactly when a
  // "year in review" gets opened. `jobLocalMidnightMs` resolves a YYYY-MM-DD
  // at midnight America/Chicago, the same primitive the job-date comparisons
  // use, so Wrapped and the rest of the app agree on which day a job was.
  const yearStart = new Date(jobLocalMidnightMs(`${YEAR}-01-01`)).toISOString();
  const yearEnd = new Date(jobLocalMidnightMs(`${YEAR + 1}-01-01`) - 1).toISOString();

  // F093 (owner UI audit 2026-11-09): Wrapped said "1 review received" while Reviews and Work record said "No
  // reviews yet". Measured on prod: the one review (12bef9e6) was left between two accounts of one person, which
  // get_public_profile_reviews / get_public_profile_stats hide everywhere (Q2759) and this direct read did not.
  // Received reviews now keep exactly the ids that RPC shows, the same rule the Reviews tab applies.
  const shownIdsPromise = publicReviewIds(userId).then(
    (ids) => ({ ids, error: null as unknown }),
    (error: unknown) => ({ ids: new Set<string>(), error }),
  );
  // FTU-0647: finished work belongs to the year it was DONE (serviceDate, the date Home history files it under), so a
  // job posted in December and finished in January is this year's. Both job reads take any row posted or finished in
  // the window; the exact day is decided below.
  const touchedThisYear = ["created_at", "poster_completed_at", "helper_completed_at"]
    .map((col) => `and(${col}.gte.${yearStart},${col}.lte.${yearEnd})`)
    .join(",");
  const inYear = (iso: string | null | undefined) => {
    const ms = Date.parse(iso ?? "");
    return ms >= Date.parse(yearStart) && ms <= Date.parse(yearEnd);
  };

  const [postedRes, completedRes, reviewsGivenRes, reviewsReceivedRaw, profileRes] = await Promise.all([
    // `status` is selected so the MONEY figure below can be scoped to jobs
    // that actually happened. The row count stays every posted job.
    // FTU-0645: the charge columns too, so "paid for help" is what the card was
    // charged (posterPaidDollars), the same figure Home history shows per job.
    // onboarding_fee_amount is ahead of the db on some deploys, hence readJobsAheadOfDb.
    readJobsAheadOfDb(
      "id, budget, category, helper_id, status, payment_status, customer_fee_amount, urgent_fee, sales_tax_amount, onboarding_fee_amount, created_at, poster_completed_at, helper_completed_at",
      (columns) =>
        supabase
          .from("jobs")
          .select(columns)
          .eq("customer_id", userId)
          .or(touchedThisYear),
    ),
    supabase
      .from("jobs")
      .select("id, budget, category, customer_id, helper_fee_percent, helper_fee_flat_cents, platform_fee_amount, urgent_fee, helpers_needed, is_group_job, payment_status, status, created_at, poster_completed_at, helper_completed_at")
      .eq("helper_id", userId)
      .eq("status", "completed")
      .or(touchedThisYear),
    supabase
      .from("reviews")
      .select("id, rating")
      .eq("reviewer_id", userId)
      .gte("created_at", yearStart)
      .lte("created_at", yearEnd),
    // Reviews RECEIVED must obey the two filters `src/lib/reviewStats.ts`
    // names as the single source of truth: past the anti-retaliation reveal
    // (`feedback_visible_at`), and not attached to a cancelled job. Without
    // them this screen counted reviews the recipient is not yet allowed to
    // see. Measured on the seeded helper 2026-08-31: /profile showed
    // "5.0 · 1 review" while /wrapped showed "2 REVIEWS RECEIVED", because
    // review c3ee22a8 is embargoed until 2026-09-14 — and `bestRating` below
    // surfaced its score too. Wrapped is the app's most screenshotted screen,
    // so it was the one place the embargo leaked.
    supabase
      .from("reviews")
      .select("id, rating, jobs!inner(status)")
      .eq("reviewee_id", userId)
      .eq("status", "published")
      .lte("feedback_visible_at", new Date().toISOString())
      .neq("jobs.status", "cancelled")
      .gte("created_at", yearStart)
      .lte("created_at", yearEnd),
    supabase
      .from("profiles")
      .select("subscription_tier, subscription_expires_at")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const shown = await shownIdsPromise;
  // A failed id read counts as a failed received-reviews read (never the unfiltered rows: that was the leak).
  // The response is spread, so its status rides along with the error (queryReadsThrowThroughUnwrap: never a bare
  // { data, error } that drops it).
  const reviewsReceivedRes = shown.error
    ? { ...reviewsReceivedRaw, data: null, error: shown.error as NonNullable<typeof reviewsReceivedRaw.error> }
    : { ...reviewsReceivedRaw, data: (reviewsReceivedRaw.data ?? []).filter((r) => shown.ids.has(r.id)) };

  for (const [label, res] of [
    ["posted", postedRes],
    ["completed", completedRes],
    ["reviews_given", reviewsGivenRes],
    ["reviews_received", reviewsReceivedRes],
    ["profile", profileRes],
  ] as const) {
    if (res.error) {
      report(res.error, {
        severity: "warning",
        tags: { area: `helpr_wrapped.${label}` },
        context: { user_id: userId },
      });
    }
  }

  // The four stat queries above are the page's whole substance — `profile`
  // only supplies a fee-percent fallback. If EVERY one of them failed this
  // isn't a quiet year, it's an outage: throw so React Query flags isError
  // and the page can offer a retry instead of telling someone with a full
  // year of history "No activity yet". If only some failed, hand back an
  // `incomplete` flag so the render side can say the numbers are partial
  // rather than presenting an undercount as the truth.
  const coreErrors = [
    postedRes.error,
    completedRes.error,
    reviewsGivenRes.error,
    reviewsReceivedRes.error,
  ].filter((e): e is NonNullable<typeof e> => !!e);

  if (coreErrors.length === 4) unwrap(postedRes); // all four failed: unwrap keeps the PostgREST code + HTTP status the retry policy reads (Q1182)

  // The SAME rows the Posted list counts (truth rule, audit 2026-10-21: a
  // poster saw "416 jobs posted" here while their Posted tab held a fraction
  // of that). A never-paid job is a draft, not a posted job: it leaves the
  // Posted list, its tab counts and Next up through `jobIsUnfundedDraft`, so
  // it leaves this year too.
  const postedRows = ((postedRes.data ?? []) as unknown as WrappedPostedJob[]).filter((j) => !jobIsUnfundedDraft(j));
  // Posted this year (an activity count) and finished this year (money and people) are two different sets (FTU-0647).
  const posted = postedRows.filter((j) => inYear(j.created_at));
  const finished = postedRows.filter((j) => j.status === "completed" && inYear(serviceDate(j)));
  const completed = (completedRes.data ?? []).filter((j) => inYear(serviceDate(j)));
  const reviewsGiven = reviewsGivenRes.data ?? [];
  const reviewsReceived = reviewsReceivedRes.data ?? [];

  // Total spent — COMPLETED posted jobs only. This renders as "paid for
  // help", which is a claim about money that moved, so it cannot be
  // summed over `open`, `cancelled`, `disputed` and `pending_approval` jobs
  // the way it used to be: a poster who listed four $200 jobs and cancelled
  // all four was told they had invested $800 in their neighbours. Every other
  // money aggregate in the app scopes the same way (AdminExport, Admin
  // analytics, money-reconciliation all `.eq("status","completed")`).
  // `jobsPosted` below intentionally still counts every posted job — that one
  // is an activity count, not a money claim.
  const totalSpent = finished
    .reduce((acc, j) => acc + posterKeptPaidDollars(j), 0); // a refunded job was not paid for
  // Total earned = take-home as on /work-record and Earnings: a job already paid out counts its transfer
  // (payout_transfers; Q1273: the one that bore the setup fee reads it lower), the rest resolve per job in
  // helperEarnings.ts (stamped fee, frozen %, tier rate; net urgent bonus; a group job's 1/N, hence helpers_needed).
  const feeFallbackPct = tierFeePercent(
    profileRes.data?.subscription_tier ?? null,
    profileRes.data?.subscription_expires_at ?? null,
  );
  // FTU-0646: a failed ledger read no longer blanks the page. It is reported, the earnings are worked out per job
  // without it, and the card says some of the year didn't load.
  const ledgerRes = await supabase.from("payout_transfers").select("job_id, amount_cents, status, metadata").eq("helper_id", userId);
  if (ledgerRes.error) report(ledgerRes.error, { severity: "warning", tags: { area: "helpr_wrapped.ledger" }, context: { user_id: userId } });
  const ledger = (ledgerRes.error ? [] : ledgerRes.data ?? []) as Array<{ job_id: string; amount_cents: number; status: "pending" | "paid" | "failed" | "reversed"; metadata: unknown }>;
  const totalEarned = earnedDollarsWithLedger(completed.filter(isEarnedJob), feeFallbackPct, firstPayoutFee, ledger);

  // Unique people worked with — union of helper_ids from posted jobs (who accepted)
  // and customer_ids from completed helper jobs. FTU-0647: finished posted jobs only (a cancelled one kept its helper_id).
  const peopleWorkedWith = new Set<string>([
    ...finished.map((j) => j.helper_id).filter(Boolean) as string[],
    ...completed.map((j) => j.customer_id).filter(Boolean) as string[],
  ]);

  // Top category by count across both sides
  const categoryCount: Record<string, number> = {};
  for (const j of [...new Set([...posted, ...finished]), ...completed]) {
    if (j.category) categoryCount[j.category] = (categoryCount[j.category] ?? 0) + 1;
  }
  const topCategory =
    Object.keys(categoryCount).sort((a, b) => (categoryCount[b] ?? 0) - (categoryCount[a] ?? 0))[0] ?? null;

  // AVERAGE rating received, the figure every other rating surface shows (reviewStats.ts), never the best single one:
  // a max is about the kindest reviewer, and on a shared card a stranger reads it as the person's standing.
  const receivedRatings = reviewsReceived.map((r) => r.rating).filter((r): r is number => typeof r === "number");
  const avgRating =
    receivedRatings.length > 0
      ? receivedRatings.reduce((acc, r) => acc + r, 0) / receivedRatings.length
      : null;

  return {
    jobsPosted: posted.length,
    totalSpent,
    jobsCompleted: completed.length,
    totalEarned,
    uniquePeople: peopleWorkedWith.size,
    topCategory,
    avgRating,
    reviewsGiven: reviewsGiven.length,
    reviewsReceived: reviewsReceived.length,
    incomplete: coreErrors.length > 0 || !!ledgerRes.error,
  };
}

/**
 * HelprWrapped — the Profile "Wrapped" tab.
 *
 * Was the standalone route `/wrapped` until 2026-09-02. It was only ever
 * reached FROM Profile's own chrome, so it was a Profile tab wearing a route's
 * clothes. Renders the canonical tab body — <ProfileTabBody> under a
 * ProfileTabHeader — and NOT AppPage: AppPage is AppShell + that header, and
 * Profile.tsx already owns the AppShell, so keeping it here would nest two
 * 100dvh viewport locks.
 */
const HelprWrapped = ({ onBack }: { onBack?: () => void }) => {
  // Both branches say what the h1 says (`Your ${SEASON.title}`) and both keep
  // the "— Helpr" suffix every other title carries. The December branch used
  // to drop the suffix AND reorder the words ("Helpr Wrapped 2026"), so the
  // one month the feature is at its most shareable was the one month its tab
  // stopped looking like the rest of the app.
  // `isReady` tells "auth is resolving" from "no user" in the query gate; ProtectedRoute owns the redirect.
  const { user, isReady } = useAuthReady();
  const [isSharing, setIsSharing] = useState(false);

  const firstPayoutFee = useFirstPayoutFeeDollars();
  const { data: stats, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["helpr-wrapped", user?.id, YEAR, firstPayoutFee],
    enabled: !!user?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: () => fetchWrappedStats(user!.id, firstPayoutFee),
  });

  const handleShare = async () => {
    // A double tap opened TWO share sheets: `shareNative` is async and nothing
    // guarded re-entry, so the second tap ran the whole ladder again while the
    // first sheet was still resolving. Same guard, same shape, as
    // /work-record's `isSharing` (WorkRecord.tsx) — one implementation of "a
    // share is in flight" across the two screens that share.
    if (isSharing) return;
    setIsSharing(true);
    try {
      await shareWrapped();
    } finally {
      setIsSharing(false);
    }
  };

  const shareWrapped = async () => {
    // Posting a job isn't helping a neighbor — only completed jobs count as
    // "helped"; posts get their own clause so the share text stays honest.
    const helped = stats?.jobsCompleted ?? 0;
    const posted = stats?.jobsPosted ?? 0;
    const earned = stats?.totalEarned ?? 0;
    const parts: string[] = [];
    // Audit 12-1 #75: jobsCompleted counts JOBS, not people (180 jobs for one poster read "180 neighbors").
    if (helped > 0) parts.push(helped === 1 ? wordInLang("jt.wrapped.finishedOne", "finished 1 job") : wordInLang("jt.wrapped.finishedMany", `finished ${helped} jobs`, { n: helped }));
    if (posted > 0) parts.push(posted === 1 ? wordInLang("jt.wrapped.postedOne", "posted 1 job") : wordInLang("jt.wrapped.postedMany", `posted ${posted} jobs`, { n: posted }));
    // `formatPriceFloor`, the SAME formatter the "earned" tile uses. This was
    // `earned.toLocaleString()`, which prints the raw take-home: a $382.50 year
    // read "$382" in the tile and "$382.5" in the message sent about the tile.
    // Two numbers for one figure, on the screen whose entire output is a
    // sentence about that figure.
    if (earned > 0) parts.push(wordInLang("jt.wrapped.earned", `earned $${formatPriceFloor(earned)}`, { amount: formatPriceFloor(earned) }));
    const summary =
      parts.length === 0
        ? wordInLang("jt.wrapped.wasPartOfTheCommunity", "was part of the community")
        : parts.length === 1
          ? parts[0]
          : wordInLang("jt.wrapped.andLast", `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`, { list: parts.slice(0, -1).join(", "), last: parts[parts.length - 1] });
    // NO `url`. This passed `https://www.louisianahelpr.com` — the marketing
    // homepage — which is the identical defect to the Work Record bug: iOS
    // prefers a URL over text and renders ITS link preview, so the recipient
    // got "Helpr — Louisiana's Local Job Partner | Hire or Find Work" and the
    // generic site blurb where the person's year was supposed to be. There is
    // no public page that shows someone's Wrapped, so per the contract on
    // `ShareContent.url` there is nothing real to link to and the field is
    // omitted. The summary is the whole point of this share, and without a
    // URL competing for the preview it is what actually gets sent.
    // The OUTCOME is read, not discarded. `shareNative` already speaks for the
    // clipboard and last-ditch tiers and toasts its own hard failure, so the
    // only rung with nothing to say is `failed` — where a second toast would
    // stack on the one it just showed. What this must NOT do is report success
    // it did not get, which is what ignoring the return value amounts to.
    const outcome = await shareNative({
      title: wordInLang("jt.wrapped.myOnHelpr", `My ${YEAR} on Helpr`, { year: YEAR }),
      // FTU-0647: the site is in the words (no `url`, see above), so a friend who sees it can find us.
      text: wordInLang("jt.wrapped.iOnLouisianaHelprThis", `I ${summary} on Louisiana Helpr this year! 🎉 louisianahelpr.com`, { summary }),
      dialogTitle: SEASON.isYearEnd ? wordInLang("jt.wrapped.shareYourHelprYearIn", "Share your Helpr year in review") : wordInLang("jt.wrapped.shareYourHelprYear", "Share your Helpr year"),
    });
    if (outcome === "failed") {
      report(new Error("wrapped share failed on every tier"), {
        severity: "warning",
        tags: { area: "helpr_wrapped.share" },
        context: { user_id: user?.id ?? null },
      });
    }
  };

  // Stat cards to render — only show if value > 0
  const statCards: StatCardProps[] = [];

  if (!isLoading && stats) {
    const helpersHired = stats.jobsPosted;
    const jobsDone = stats.jobsCompleted;

    if (helpersHired > 0) {
      statCards.push({
        value: String(helpersHired),
        label: helpersHired === 1 ? wordInLang("jt.wrapped.jobPosted", "job posted") : wordInLang("jt.wrapped.jobsPosted", "jobs posted"),
      });
    }
    if (jobsDone > 0) {
      statCards.push({
        value: String(jobsDone),
        // Audit 12-1 #75: a count of jobs, not of people ("people worked with" is the people count).
        label: jobsDone === 1 ? wordInLang("jt.wrapped.jobDone", "job done") : wordInLang("jt.wrapped.jobsDone", "jobs done"),
      });
    }
    if (stats.totalEarned > 0) {
      statCards.push({
        // Take-home (sumHelperTakeHomeDollars) → floor. `totalSpent` below
        // stays on formatPrice: that is what a poster PAID, not a payout owed
        // to anyone, so ordinary rounding is right for it.
        value: `$${formatPriceFloor(stats.totalEarned)}`,
        label: wordInLang("acct.wrapped.earned", "earned"),
        money: true,
      });
    }
    // Spend and earnings are INDEPENDENT facts. This used to read
    // `stats.totalSpent > 0 && stats.totalEarned === 0`, so the moment a poster
    // also helped once, the money they had spent hiring their neighbours
    // vanished from their own year — and it vanished silently, which made the
    // card look complete. Anyone who works both sides of this marketplace, the
    // exact person the "Louisiana Helpr Community" framing is about, never saw
    // this tile. Both sides show; the tile below already names which is which.
    if (stats.totalSpent > 0) {
      statCards.push({
        value: `$${formatPrice(stats.totalSpent)}`,
        label: wordInLang("acct.wrapped.paidForHelp", "paid for help"),
        money: true,
      });
    }
    if (stats.uniquePeople > 0) {
      statCards.push({
        value: String(stats.uniquePeople),
        label: stats.uniquePeople === 1 ? wordInLang("jt.wrapped.personWorkedWith", "person worked with") : wordInLang("jt.wrapped.peopleWorkedWith", "people worked with"),
      });
    }
    if (stats.topCategory) {
      statCards.push({
        value: wordInLang(`jc.${stats.topCategory}`, formatCategory(stats.topCategory)),
        label: wordInLang("jt.wrapped.topCategory", "top category"),
      });
    }
    if (stats.avgRating !== null && stats.avgRating > 0) {
      statCards.push({
        // One decimal, the same shape /profile prints ("5.0 · 1 review").
        value: stats.avgRating.toFixed(1),
        label: wordInLang("jt.wrapped.averageRating", "average rating"),
      });
    }
    if (stats.reviewsReceived > 0) {
      statCards.push({
        value: String(stats.reviewsReceived),
        label: stats.reviewsReceived === 1 ? wordInLang("jt.wrapped.reviewReceived", "review received") : wordInLang("jt.wrapped.reviewsReceived", "reviews received"),
      });
    }
    // Reviews WRITTEN. `reviewsGiven` was queried on every load of this page
    // and then dropped on the floor — fetched, counted, returned, never
    // rendered. Leaving a review is the one contribution here that costs the
    // member something and earns them nothing, and this card's whole subject is
    // what a person put into the community, so it belongs on it. (The other
    // option was deleting the query; it is cheaper to show a true number than
    // to keep paying for one nobody sees.)
    if (stats.reviewsGiven > 0) {
      statCards.push({
        value: String(stats.reviewsGiven),
        label: stats.reviewsGiven === 1 ? wordInLang("jt.wrapped.reviewWritten", "review written") : wordInLang("jt.wrapped.reviewsWritten", "reviews written"),
      });
    }
  }

  const hasActivity = statCards.length > 0;

  // "No activity yet" is a claim about the user's year — only make it when
  // we actually know. A hard failure (every stat query down), or a partial
  // failure that left us with nothing to show, both render as a retryable
  // error instead. `incomplete` alongside real cards is footnoted below.
  const loadFailed = isError || (!!stats?.incomplete && !hasActivity);
  const emptyYear = !isLoading && isReady && !loadFailed && !hasActivity;

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={wordInLang(SEASON.isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar", TAB_TITLES.wrapped, { year: YEAR })} onBack={onBack} />
      {/* Profile.tsx owns the shell (AppShell + the one centered content
          column), so this tab adds only the card's own centering. No
          `page-measure`/gutter wrapper here — that would be a second
          max-width inside Profile's. */}
      {/* Fix queue 1203 V-434: the card starts at the title's left edge (a 420px card floated mid-page on desktop
          with most of the screen blank). It follows the shared page width: owner rule 2026-10-21 "it should all be
          wide" (onePageColumn guard), so no cap of its own. */}
      <div className="pb-2 flex flex-col items-start">
        <div
          // Spec v2 rebuild (audit 2026-10-21): the one card; no rust/olive
          // gradient wash, no stacked shadows.
          className="w-full rounded-[20px] border border-border bg-card overflow-hidden"
        >
          {/* Header band */}
          <div className="px-6 pt-8 pb-4 text-center">
            <Gift className="w-10 h-10 mx-auto mb-3" style={{ color: "hsl(var(--bark))" }} />
            {/* The ProfileTabHeader above already names the year — it
                renders the page's <h1> ("Your {SEASON.title}"). This card used
                to repeat it ("Your {YEAR} on Helpr."), so two headings restated
                each other on screen at once. It now leads INTO the stats grid
                below instead of re-announcing the page, and stays an <h2> so
                the heading order still descends from the page title. Season-
                neutral on purpose: it has to read correctly under both "Your
                {YEAR} Wrapped" (December) and "Your {YEAR} so far". */}
            {/* Bodoni: a celebration heading (spec v2 §1.2). */}
            <h2
              className="text-ds-28 font-display font-semibold leading-tight"
              style={{ color: "hsl(var(--ink-deep))" }}
            >
              {/* Fix queue 1203 V-432: the celebration line only over real numbers. */}
              {emptyYear ? wordInLang("acct.wrapped.emptyHead", "Your year in review will show up here") : wordInLang("jt.wrapped.heresHowItAddedUp", "Here's how it added up.")}
            </h2>
          </div>

          {/* Stats grid */}
          <div className="px-5 pb-5">
            {isLoading || !isReady ? (
              // Q722 data-aware: the year is unknown, so draw the ZERO state's lines (110px:
              // the 333px card the chunk fallback reserved); a year with activity grows below.
              <div className="text-center py-6 space-y-2" aria-hidden>
                {["h-[22px] w-44", "h-[12px] w-64", "h-[12px] w-40"].map((size) => (
                  <div key={size} className={`${size} mx-auto rounded motion-safe:animate-pulse`} style={{ background: "hsl(var(--parchment) / 0.20)" }} />
                ))}
              </div>
            ) : loadFailed ? (
              <div className="flex py-2">
                <ErrorState
                  variant="inline"
                  title={wordInLang("jt.wrapped.couldntLoadYour", `Couldn't load your ${YEAR}.`, { year: YEAR })}
                  body={wordInLang("jt.wrapped.yourJobsEarningsAndReviews", "Your jobs, earnings and reviews are all still there — we just couldn't add them up right now. Tap Try again.")}
                  onRetry={() => void refetch()}
                  retryDisabled={isFetching}
                />
              </div>
            ) : !hasActivity ? (
              <div className="text-center py-6 space-y-2">
                <WrappedEmptyYear year={YEAR} />
                {/* Fix queue 1203 V-434: a grayed preview of what this card will count, so an empty year still has shape.
                    The zeros are true: there is no activity this year yet. */}
                <div className="!mt-4 grid grid-cols-3 gap-2.5" data-wrapped-preview="">
                  <WrappedPreviewTiles />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-flow-dense grid-cols-2 gap-2.5">
                  {statCards.map((card, i) => (
                    <StatCard key={i} {...card} />
                  ))}
                </div>
                {/* Part of the year failed to load — say so rather than let
                    an undercount pass for the full picture. */}
                {/* THE UNDERCOUNT WARNING USES --accent-ink, not
                    --burnt-sienna. This is the line that admits the numbers
                    above it may be wrong, so it is the last text on the page
                    that should be hard to read — and at `--burnt-sienna/0.85`
                    it measured 3.63:1 on a dark card against a 4.5:1 floor.
                    Raw sienna clears AA on dark at no alpha below 1.0;
                    `--accent-ink` is the same colour in light mode
                    (19 75% 35%) and the legible lift in dark (19 70% 66%), so
                    this is a dark-mode-only pixel change. Full strength since
                    Q949: 0.9 measured 4.46:1 on the rendered card. */}
                {stats?.incomplete && (
                  <p
                    className="text-center text-ds-11 font-sans"
                    style={{ color: "hsl(var(--accent-ink))" }}
                  >
                    {wordInLang("jt.wrapped.someDidntLoad", `Some of your ${YEAR} didn't load, so these numbers may be low.`, { year: YEAR })}{" "}
                    <InlineTextButton
                      onClick={() => void refetch()}
                      disabled={isFetching}
                      className="underline underline-offset-2 disabled:opacity-60"
                    >
                      {wordInLang("jt.wrapped.tryAgain", "Try again")}
                    </InlineTextButton>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Share button */}
          {hasActivity && (
            <div className="px-5 pb-7 space-y-3">
              <Button
                variant="primary"
                size="lg"
                // UI-14's class (audit 12-25): at 320 these words ran to the button's edges.
                className="w-full rounded-full max-[359px]:px-3 max-[359px]:text-ds-14"
                onClick={() => { void handleShare(); }}
                disabled={isSharing}
                aria-busy={isSharing}
              >
                {isSharing ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Share2 className="w-4 h-4 mr-2" />
                )}
                {isSharing
                  ? wordInLang("jt.wrapped.opening", "Opening\u2026")
                  : SEASON.isYearEnd
                    ? wordInLang("jt.wrapped.shareYourYearInReview", "Share your year in review")
                    : wordInLang("jt.wrapped.shareYourYear", "Share your year")}
              </Button>
              {/* Polish audit 11-27 #134: no caption under the button ("Share it with the community" repeated "Share your
                  year" in other words; before that a dead "See yours" anchor sat here). */}
            </div>
          )}
        </div>
      </div>
    </ProfileTabBody>
  );
};

export default HelprWrapped;

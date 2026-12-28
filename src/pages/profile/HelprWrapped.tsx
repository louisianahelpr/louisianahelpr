import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useQuery } from "@tanstack/react-query";
import { Gift, Loader2, Share2 } from "lucide-react";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { ErrorState } from "@/components/ui/ErrorState";
import { useAuthReady } from "@/hooks/useAuthReady";
import { shareNative } from "@/lib/nativeShare";
import { report } from "@/lib/errorLogger";
import { formatCategory, formatPrice, formatPriceFloor, wrappedSeasonLabel } from "@/lib/format";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
// The tab's NAME comes from the registry, not from a template rebuilt here.
// Both used to compute it independently and the two disagreed: the registry
// said the literal "Helpr Wrapped", this screen said "Your 2026 so far", and
// the loading header rendered the first while the loaded screen rendered the
// second — in the same box, one frame apart. Now there is one expression, in
// TAB_TITLES, and this screen reads it.
import { TAB_TITLES } from "./types";
import { fetchWrappedStats, reviewYears } from "./wrapped/fetchWrappedStats";
import { StatCard, WrappedPreviewTiles, type StatCardProps } from "./WrappedStatCard";
import { WrappedEmptyYear } from "./WrappedEmptyYear";
import { wordInLang } from "@/lib/i18n/inLang";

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
  // PRO-02 (audit 12-27): on January 1 the finished year disappeared behind an empty new one. Last year's review leads
  // through February, and every year since the member joined is one tap away.
  // Both branches say what the h1 says (`Your <year> <noun>`) and both keep
  // the "— Helpr" suffix every other title carries. The December branch used
  // to drop the suffix AND reorder the words ("Helpr Wrapped 2026"), so the
  // one month the feature is at its most shareable was the one month its tab
  // stopped looking like the rest of the app.
  // `isReady` tells "auth is resolving" from "no user" in the query gate; ProtectedRoute owns the redirect.
  const { user, isReady } = useAuthReady();
  const [isSharing, setIsSharing] = useState(false);
  // PRO-22: the money stays out of the share until the member puts it in.
  const [shareEarned, setShareEarned] = useState(false);
  const years = reviewYears(user?.created_at);
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const YEAR = pickedYear ?? Math.max(wrappedSeasonLabel().year, years[years.length - 1]);
  /** A finished year, or this one in December: "year in review". Else "so far". */
  const isYearEnd = YEAR < years[0] || new Date().getMonth() === 11;

  const firstPayoutFee = useFirstPayoutFeeDollars();
  const { data: stats, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["helpr-wrapped", user?.id, YEAR, firstPayoutFee],
    enabled: !!user?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: () => fetchWrappedStats(user!.id, YEAR, firstPayoutFee),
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
    if (shareEarned && earned > 0) parts.push(wordInLang("jt.wrapped.earned", `earned $${formatPriceFloor(earned)}`, { amount: formatPriceFloor(earned) }));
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
      text: YEAR === years[0]
        ? wordInLang("jt.wrapped.iOnLouisianaHelprThis", `I ${summary} on Louisiana Helpr this year! 🎉 louisianahelpr.com`, { summary })
        : wordInLang("jt.wrapped.iOnLouisianaHelprIn", `I ${summary} on Louisiana Helpr in ${YEAR}! 🎉 louisianahelpr.com`, { summary, year: YEAR }),
      dialogTitle: isYearEnd ? wordInLang("jt.wrapped.shareYourHelprYearIn", "Share your Helpr year in review") : wordInLang("jt.wrapped.shareYourHelprYear", "Share your Helpr year"),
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
      <ProfileTabHeader title={wordInLang(isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar", TAB_TITLES.wrapped.startsWith(`Your ${YEAR} `) && pickedYear === null ? TAB_TITLES.wrapped : `Your ${YEAR} ${isYearEnd ? "year in review" : "so far"}`, { year: YEAR })} onBack={onBack} />
      {/* Profile.tsx owns the shell (AppShell + the one centered content
          column), so this tab adds only the card's own centering. No
          `page-measure`/gutter wrapper here — that would be a second
          max-width inside Profile's. */}
      {/* Fix queue 1203 V-434: the card starts at the title's left edge (a 420px card floated mid-page on desktop
          with most of the screen blank). It follows the shared page width: owner rule 2026-10-21 "it should all be
          wide" (onePageColumn guard), so no cap of its own. */}
      <div className="pb-2 flex flex-col items-start">
        {years.length > 1 && (
          <div role="group" aria-label={wordInLang("jt.wrapped.pickYear", "Pick a year")} data-wrapped-years="" className="mb-3 flex flex-wrap gap-2">
            {years.map((y) => (
              <ToggleChip key={y} pressed={y === YEAR} onClick={() => setPickedYear(y)}>{String(y)}</ToggleChip>
            ))}
          </div>
        )}
        <div
          // Spec v2 rebuild (audit 2026-10-21): the one card; no rust/olive
          // gradient wash, no stacked shadows.
          className="w-full rounded-[20px] border border-border bg-card overflow-hidden"
        >
          {/* Header band */}
          <div className="px-6 pt-8 pb-4 text-center">
            <Gift className="w-10 h-10 mx-auto mb-3" style={{ color: "hsl(var(--bark))" }} />
            {/* The ProfileTabHeader above already names the year — it
                renders the page's <h1> ("Your <year> <noun>"). This card used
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
              {(stats?.totalEarned ?? 0) > 0 && (
                <label className="flex min-h-11 items-center justify-between gap-3 font-sans text-ds-14 text-foreground">
                  {wordInLang("jt.wrapped.includeEarned", "Include what I earned")}
                  <Switch checked={shareEarned} onCheckedChange={setShareEarned} aria-label={wordInLang("jt.wrapped.includeEarned", "Include what I earned")} />
                </label>
              )}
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
                  : isYearEnd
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

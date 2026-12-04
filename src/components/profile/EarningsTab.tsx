import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ListRow } from "@/components/ui/ListRow";
import { useNavigate } from "react-router-dom";
import { Zap, Info, ChevronRight, ChevronDown } from "lucide-react";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { instantPayoutFeeLabel, instantPayoutMinLabel } from "@/lib/instantPayoutFee";
import { helperTakeHomeDollars, sumHelperTipDollars } from "@/lib/helperEarnings";
import { tierFeePercent, profileHasPerk } from "@/lib/subscriptionTiers";
import { EarningsExport } from "@/components/EarningsExport";
import InstantPayoutDialog from "@/components/InstantPayoutDialog";
import ProUpgradeSheet from "@/components/ProUpgradeSheet";
import { use1099kBanner } from "@/components/profile/earningsTab/use1099kBanner";
import { hasPayoutToCelebrate } from "@/components/wallet/payoutCelebrationGate";
import { EarningsForecastCard } from "@/components/profile/EarningsForecastCard";
import { EarningsNoAccountHold, EarningsPageSkeleton, EarningsPayoutSetupSkeleton, EarningsWalletBones } from "@/components/profile/earningsTab/EarningsPageSkeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HelperStreakBadge, streakShows, useHelperStreak } from "@/components/profile/HelperStreakBadge";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { MonthlyGoalCard } from "@/components/profile/MonthlyGoalCard";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useMembershipsOn } from "@/hooks/useMembershipsOn";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { useHelperMilestones } from "@/hooks/useHelperMilestones";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import type { EarningsTabProps } from "@/components/profile/earningsTab/types";
import {
  completedWithin,
  firstPayoutFeeDueFrom,
  formatCents,
  earnedDollarsWithLedger,
  isEarnedJob,
  paidOutDollars,
  rangeStartMs,
} from "@/components/profile/earningsTab/earningsTabHelpers";
import { useEarningsData } from "@/components/profile/earningsTab/useEarningsData";
import { usePayoutsCsvExport } from "@/components/profile/earningsTab/usePayoutsCsvExport";
import { EarningsToolsMenu } from "@/components/profile/earningsTab/EarningsToolsMenu";
import { type EarningsRange } from "@/components/profile/earningsTab/EarningsRangeToggle";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { DeclutterSalesEarned } from "@/components/profile/earningsTab/DeclutterSalesEarned";
import { ConnectReturnBanner } from "@/components/profile/earningsTab/ConnectReturnBanner";
import { salesEarnedIn } from "@/lib/declutter/salePayouts";
import { withSalesComing } from "@/components/profile/earningsTab/salesComing";
import { ThresholdBanner } from "@/components/profile/earningsTab/ThresholdBanner";
import { WalletCard } from "@/components/profile/earningsTab/WalletCard";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";
import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import { MoneyViewSwitcher } from "@/components/profile/earningsTab/MoneyViewSwitcher";
import { useMoneyOpenView } from "@/components/profile/earningsTab/useMoneyOpenView";
import { SpentSection } from "@/components/profile/earningsTab/SpentSection";
import { OpenOnSpent } from "@/components/profile/earningsTab/OpenOnSpent";
import { MoneyRecordRows } from "@/components/profile/earningsTab/MoneyRecordRows";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { PayoutFailedCard } from "@/components/money/PayoutFailedCard";
import { SectionRule } from "./SectionRule";
import { usePayoutSetupHireStatus } from "@/hooks/usePayoutSetupHireAllowed";
import { usePayoutChecking } from "@/hooks/usePayoutChecking";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
// MERGED IN 2026-08-19 (owner request, stated three times): "My earnings",
// "Earnings & Analytics" (/analytics) and "Payout & Payments" were three
// separate Profile entry points onto three screens about the same subject —
// what you earned, what it says about your work, and where the money lands.
// They are now ONE screen: this tab, with the payout setup as a section of it
// rather than a destination of its own. Code-split because it isn't needed
// for the first paint of the wallet.
//
// The former "Insights" content (HelperAnalyticsBody — an Activity Trend
// chart plus a grid of PRO-locked, non-functional teaser cards: earnings by
// month, best categories, best days, success rate, profile views, repeat
// hire, ratings & reviews) was removed 2026-08-30. None of it was wired to a
// real Pro feature; it only ever showed a lock icon and an upgrade CTA. The
// breakdown section now shows the real, unlocked charts only.
//
// SPLIT 2026-09-11 into two views (Earnings / Payouts), which listed the same
// money in both (owner, 2026-10-01: "messy and repeat itself a lot"). Since
// Q1177 the tab is "Money", split the other way (owner, 2026-10-04: "earning
// and payouts are the same. So do earning and spent instead"): EARNED (wallet,
// the earned summary, ONE payouts list with each transfer inside its job and
// the bank payouts, the insights, the bank account) and SPENT (SpentSection).
// Lazy (AUD31-61 B63, B72): the breakdown charts (recharts, ~100 KB gz) load when the closed "breakdown" disclosure
// opens, so Money's payout reads do not wait on them (src/test/adminAndMoneySkipChartLibrary.test.ts); the "you got
// paid" card (framer-motion) loads only when there is a payout to celebrate (payoutCelebrationGate.ts says why).
const PayoutCelebration = lazy(() => import("@/components/wallet/PayoutCelebration").then(m => ({ default: m.PayoutCelebration })));
const EarningsBreakdownCharts = lazy(() => import("@/components/profile/EarningsBreakdownCharts").then(m => ({ default: m.EarningsBreakdownCharts })));
const PaymentTab = lazy(() => import("@/components/PaymentTab").then(m => ({ default: m.PaymentTab })));

export function EarningsTab({ earningsJobs, tips, loading, onBack, helperId, helperName, onSettled }: EarningsTabProps) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { user, profile } = useCurrentUser();
  const money = useHomeMoney(user);
  const streakState = useHelperStreak(helperId);
  const [payoutDialogOpen, setPayoutDialogOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  // FTU-0702: whether the week projection card drew; the Week caption shows only then.
  const [weekProjectionShown, setWeekProjectionShown] = useState(false);
  // Instant Payout comes with ANY paid membership — Basic and up (see
  // TIER_PERKS.basic). Free helpers see a paywall when they tap Cash out.
  // Subscription must be active (not expired) to count; a NULL expiry on a
  // paid tier means "no scheduled end" and counts as active — the same
  // convention tierFeePercent uses, so the gate and the fee rate can never
  // disagree about whether a membership is live.
  const subTier = (profile?.subscription_tier ?? "free") as string;
  // Fee % to apply when a job row's helper_fee_percent is null (legacy row
  // pre-dating the column). Derive it from the helper's own subscription
  // tier — same ladder /analytics and /work-record use — so a Free helper's
  // net renders at 12%, NOT the historical flat-10 fallback that made this
  // tab disagree with every other earnings surface. A populated per-job
  // column still wins (it's the fee actually charged on that payout).
  const helperFeeFallbackPct = tierFeePercent(subTier, profile?.subscription_expires_at ?? null);
  // Q753: the one-time setup fee still due; it comes off the totals ONCE.
  const firstPayoutFee = useFirstPayoutFeeDollars();
  // CC-019: this was a hand-typed `basic || pro || elite` list, and the
  // instant-payout edge function held a second copy of it. Plus was missing
  // from both, so a paying Plus member saw no button and, if they reached the
  // endpoint anyway, a 403 telling them to downgrade. Both sides now call the
  // same `profileHasPerk`, which also owns the expiry convention (null expiry
  // on a paid tier = active).
  // Roadmap F4a (owner 2026-10-15): while memberships are off, instant
  // cash-out and Advanced analytics are off for EVERYONE, plan holders
  // included, and nothing offers an upgrade: Cash Out is the standard payout
  // only. The instant-payout edge function refuses on the same switch.
  const membershipsOn = useMembershipsOn();
  const canUseInstantPayout = membershipsOn && profileHasPerk(
    profile?.subscription_tier,
    profile?.subscription_expires_at,
    "instantPayout",
  );

  const { stripeData, stripeLoading, stripeError, ledgerError, ledgerPending, payoutLedger, refreshing, handleRefresh, salePayouts, salesError, refetchSales, salesBeforeHandover } = useEarningsData(helperId);
  // DEC-287: a sale payout waiting while Stripe checks the bank the seller just added says so (no "Set up payouts").
  // DEC-293: the "On its way" tile counts the Declutter payouts still to send, from the same rows as Declutter sales,
  // and the paid sales not handed over yet; the Earned card treats either as a seller's sales.
  // DEC-293 review: the tile's account test is Home's (useHomeMoney: a Stripe account exists), not payouts-enabled, so a
  // seller whose bank Stripe is still checking is not told to add a payout account here while Home says it goes out.
  const moneyWithSales = withSalesComing(money, salePayouts ?? [], !!profile?.stripe_account_id, salesBeforeHandover ?? null);
  const hasSales = (salePayouts ?? []).length > 0 || !!salesBeforeHandover;
  const salesPayoutChecking = usePayoutChecking(!payoutAccountReady(profile) && (salePayouts ?? []).some((r) => r.status === "pending"));
  // Latched: the card advances the last-seen marker as it opens, so the gate then reads false.
  const celebrateRef = useRef(false);
  if (!celebrateRef.current && hasPayoutToCelebrate(payoutLedger)) celebrateRef.current = true;
  const celebrate = celebrateRef.current;

  // ONE PAINT for the page's OWN data (Q169): the earnings rows, then (capped)
  // the streak badge and the transfer ledger, whose rows sit INSIDE the
  // payouts list's job cards. The page does NOT wait for Stripe (owner,
  // 2026-10-04: "Don't wait for Stripe"): each Stripe-backed part — the
  // connect card, the wallet, the bank payouts, the bank account — holds its
  // own slot with its own bones until it lands. The connect card's bones stay
  // until PaymentTab reports its reads settled, so the card replaces them in
  // one swap instead of growing in place (the 68->519px shove of page-settle
  // CLS 0.54 at 375 was that card arriving late and growing).
  const [connectSettled, setConnectSettled] = useState(false);
  const markConnectSettled = useCallback(() => setConnectSettled(true), []);
  const pageReady = useArrivalGate(!loading, streakState.settled && !ledgerPending);
  const hasStripeAccount = !!profile?.stripe_account_id;
  // Q2708: which shape the connect slot's bones take (the connect card, or the not-hired-yet note). The same query
  // PayoutSetupForm reads, so starting it here adds no request and the answer is usually in before the bones paint.
  const { allowed: payoutHireAllowed, settled: payoutHireSettled } = usePayoutSetupHireStatus();
  const stripeAnswered = !stripeLoading && !stripeError;
  const showConnect = stripeAnswered && !stripeData?.connected;
  // Q1816 / Q169: with no payout account, everything below the money tiles waits on ONE skeleton until the Stripe
  // status, the hire answer and (when the connect card is coming) PaymentTab's own reads are all in, then paints in
  // one commit. Before, the slot's bones took the note's shape, grew to the connect card's when the hire answer
  // landed (Earned | Spent moved 158px), then the real card (386px) replaced the 252px bones (134px more): page-settle
  // 0.12 + 0.07 at 375 (prod-audit run 43691657529). Only the earnings rows are primary; Stripe, the hire answer and
  // PaymentTab are capped at ARRIVAL_CAP_MS ("Don't wait for Stripe", owner 2026-10-04): past the cap each slot
  // falls back to its own bones, as before.
  const noAccountBodyReady = useArrivalGate(
    !loading,
    !stripeLoading && payoutHireSettled && (!showConnect || connectSettled) && streakState.settled && !ledgerPending,
  );
  const holdBody = !hasStripeAccount && !noAccountBodyReady;

  const { handleExportCSV } = usePayoutsCsvExport(stripeData?.payouts);

  // EARNED, not merely "completed" (the test until 2026-09-06): a job refunded
  // to the poster or charged back stays `completed` forever. `isEarnedJob` adds
  // the payment_status half: money committed (`payout_pending`) or moved
  // (`released`). See the state table in earningsTabHelpers.ts.
  const completedJobs = earningsJobs.filter(isEarnedJob);
  // FTU-1377: anything to download (an earned job, a sale payout or a Stripe payout). With none, the
  // download items in Money tools and the tax note's download link stay hidden.
  const hasExportable = completedJobs.length > 0 || (salePayouts?.length ?? 0) > 0 || (stripeData?.payouts?.length ?? 0) > 0;
  const feeDue = firstPayoutFeeDueFrom(completedJobs, firstPayoutFee);
  const inProgressJobs = earningsJobs.filter((j) => j.status === "in_progress");
  // Take-home per job: helperEarnings.ts (a group helper sees only their share,
  // #114). The one-time fee comes off a total only while a payout is still to come (Q753).

  const availableTotal = (stripeData?.available ?? []).reduce((s, b) => s + b.amount, 0);
  const pendingTotal = (stripeData?.pending ?? []).reduce((s, b) => s + b.amount, 0);

  // Approved-not-sent money (on the PLATFORM's balance until release-payout fires, so in neither Stripe
  // bucket) shows ONCE, in board 51's "Coming to you" tile at the top of this page (HomeMoneyTiles over
  // useHomeMoney -> earningsTabHelpers.comingToYou). It mounts with or without a payout account.

  // Helper-milestone retention nudges — one-shot toasts at meaningful
  // job/earnings/streak thresholds. Pulls from stats already computed
  // above; the five-star streak is read from the React Query cache
  // populated by <HelperStreakBadge /> below. Closes #120.
  useHelperMilestones({
    helperId,
    completedJobCount: completedJobs.length,
    totalEarningsDollars: paidOutDollars(payoutLedger),
    // Gates whether a milestone is still worth celebrating. `earningsJobs`
    // arrives newest-first, so the first completed row is the latest
    // completion. `poster_completed_at` is the moment the job actually became
    // completed (the poster's approval is the terminal step); `updated_at` is
    // the fallback for older rows written before that column existed.
    lastCompletedAt:
      completedJobs[0]?.poster_completed_at ?? completedJobs[0]?.updated_at ?? null,
  });

  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  /* Which slice of time the summary's numbers cover. Opens on "lifetime" —
     the wallet balance is always lifetime; selecting "week" or "month" opts
     into the forward-looking cards those ranges fold in (see EarningsRangeToggle). */
  const [range, setRange] = useState<EarningsRange>("lifetime");

  /* THE FIGURES <EarningsSummaryCard /> ACTUALLY PRINTS, scoped to `range`.
     Until 2026-08-31 the range toggle scoped nothing: the headline total, the
     job count and the tips figure were lifetime under every option, so "This
     Year" was a no-op and "This Week" printed a lifetime total under a label
     that said otherwise. `rangeStartMs` buckets by completion timestamp, so
     "This Week" means one week.
     The milestone hook reads paidOutDollars (JOBS2-40), a lifetime fact that must not follow the toggle. */
  const rangeSince = rangeStartMs(range);
  const rangeJobs = completedWithin(completedJobs, rangeSince);
  const rangeTipRows =
    rangeSince === null
      ? tips
      : tips.filter((tip) => new Date(tip.created_at).getTime() >= rangeSince);
  const rangeEarnings = earnedDollarsWithLedger(rangeJobs, helperFeeFallbackPct, firstPayoutFee, payoutLedger);
  // A3-56: Declutter sales count in Earned too (a sale counts once its payout is sent), with their own rows.
  const rangeSales = salesEarnedIn(salePayouts ?? [], rangeSince);
  // Tips land in full: the poster pays the card fee on top (ME-006).
  const rangeTips = sumHelperTipDollars(rangeTipRows);

  // 1099-K banner: shown once YTD payouts cross the federal gross threshold, dismissible per user per year.
  const { ytdYear, show1099Banner, dismiss1099Banner } = use1099kBanner(helperId, stripeData?.payouts);

  /* Stripe-backed bones: each part holds its own slot while Stripe answers.
     Drawn only for a profile with a Stripe account (data-aware, owner
     2026-10-03): without one there is no wallet and no bank payouts. */
  const stripeBones = stripeLoading && hasStripeAccount;
  // Which half is on screen, and the scroll to the payout account once its block is in (FTU-1347 / FTU-0671 / FTU-1371).
  const bankBlockReady = !holdBody && (showConnect ? connectSettled : pageReady && stripeAnswered && !!stripeData?.connected);
  const { view, setView, chooseView, decideOpenView, viewDecided, scrollToPayoutAccount } = useMoneyOpenView(bankBlockReady);
  const askOpenOnSpent = !viewDecided && !loading && money.pending === false && !money.failed && salePayouts !== undefined;
  // Q2708: every part of the open half is in, so what ProfileTabPanels draws under it (MoneyHelp) cannot be pushed.
  const settled = !!profile && !holdBody && !money.pending && !stripeLoading && (view === "spent" || (pageReady && (!showConnect || connectSettled)));
  useEffect(() => { onSettled?.(settled); }, [settled, onSettled]);
  useEffect(() => () => onSettled?.(false), [onSettled]);

  return (
    <ProfileTabBody>
      <ProfileTabHeader
        title={t("mny.title")}
        onBack={onBack}
        rightSlot={
          <EarningsToolsMenu
            onExportPdf={() => setExportDialogOpen(true)}
            onExportCsv={handleExportCSV}
            onNavigatePayment={scrollToPayoutAccount}
            hasExportable={hasExportable}
          />
        }
      />
      {/* Hidden controlled export dialog (PDF + CSV by date range) */}
      <EarningsExport
        helperId={helperId}
        helperName={helperName}
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        hideTrigger
      />

      {/* FTU-0670 / DEC-291: "back from Stripe", above the tiles so it is seen whether the bank card is at the top or the floor. */}
      <ConnectReturnBanner />

      {/* One-time "you got paid" celebration. Pulls from the
          payout_transfers ledger already loaded above, so no extra
          Supabase read. Suppression is per-device via safeStorage. */}
      {/* Floats OVER the page instead of sitting in the flow: it appears
          after the ledger loads and auto-dismisses, and in the flow both of
          those moments shoved the whole page down and back up (VN-3, measured
          as the last layout shift on a cold load). */}
      <div className="relative h-0 z-20">
        <div className="absolute inset-x-0 top-0">
          {celebrate && (
            <Suspense fallback={null}>
              <PayoutCelebration payouts={payoutLedger} />
            </Suspense>
          )}
        </div>
      </div>

      {/* BOARD 51's head (spec v2 §9.17): "Coming to you" and "Held for you",
          the same tiles and the same reads as Home's money strip
          (useHomeMoney), amounts in rust, each hidden at $0, while loading and
          on a failed read. A tile opens its own half of this page: Held opens
          Spent; Coming opens Earned, or the payout account when there is none. */}
      {/* FTU-0671: an open bank payout failure says so here too, above the tiles (renders nothing otherwise). */}
      <PayoutFailedCard />

      <HomeMoneyTiles
        money={moneyWithSales}
        placement="money"
        // The open half's tile is not a control; Coming still scrolls to the payout account while there is none.
        openKind={view === "spent" ? "held" : moneyWithSales.coming && !moneyWithSales.coming.hasPayoutAccount ? undefined : "coming"}
        onOpen={(kind) => {
          if (kind === "held") setView("spent");
          else if (moneyWithSales.coming && !moneyWithSales.coming.hasPayoutAccount) scrollToPayoutAccount();
          else setView("earned");
        }}
      />

      {askOpenOnSpent && user && (
        <OpenOnSpent userId={user.id} earnedAny={earningsJobs.length > 0 || tips.length > 0 || (salePayouts?.length ?? 0) > 0} onDecide={decideOpenView} />
      )}

      {/* NOT CONNECTED YET: the connect card sits at the top of both halves,
          because it is the one thing a helpr can act on. `!stripeError`
          matters: a failed status fetch is NOT "not connected" (it has its own
          retry banner). Mounted so its reads run and hidden until they settle;
          until then, with no Stripe account on the profile row, its
          data-aware bones hold the slot (owner, 2026-10-03). */}
      {showConnect && (
        <div id="earnings-bank-connect" hidden={!connectSettled || holdBody}>
          <Suspense fallback={null}>
            <PaymentTab onSettled={markConnectSettled} />
          </Suspense>
        </div>
      )}
      {/* PaymentTab above stays mounted (hidden) through the hold, so its reads run and it reports settled. */}
      {holdBody && <EarningsNoAccountHold />}
      {!holdBody && (<>
      {!hasStripeAccount && (stripeLoading || (showConnect && !connectSettled)) && <EarningsPayoutSetupSkeleton hireAllowed={payoutHireAllowed} />}

      {/* 1099-K banner — appears once YTD payouts cross the federal gross
          threshold (FORM_1099K_GROSS_THRESHOLD_DOLLARS). Quiet, dismissible
          per-user-per-year so it doesn't nag after the helper has seen it.
          Tapping the CTA opens the existing PDF tax-export dialog. */}
      {pageReady && show1099Banner && (
        <ThresholdBanner
          ytdYear={ytdYear}
          onOpenExport={() => setExportDialogOpen(true)}
          onDismiss={dismiss1099Banner}
        />
      )}

      {/* Wallet card (Available + Pending side-by-side), ABOVE the Earned |
          Spent switcher on both halves (owner, 2026-10-08: "move wallet above
          the earned and spent toggle"). NOT RENDERED
          UNTIL STRIPE IS CONNECTED: a helpr who has not connected does not
          have a wallet, so the honest page for them has no wallet card —
          they get the connect card at the top (owner: "needs a full
          upgrade and polish alot of the same info"). */}
      {stripeData?.connected ? (
        <WalletCard
          stripeData={stripeData}
          refreshing={refreshing}
          availableTotal={availableTotal}
          pendingTotal={pendingTotal}
          canUseInstantPayout={canUseInstantPayout}
          instantOffered={membershipsOn}
          onRefresh={handleRefresh}
          onCashOut={() => setPayoutDialogOpen(true)}
          onUpgrade={() => setUpgradeOpen(true)}
          onFinishSetup={scrollToPayoutAccount}
        />
      ) : stripeBones ? <EarningsWalletBones /> : null}

      {/* EARNED | SPENT (Q1177, owner 2026-10-04). Needs no data, so it is
          never held back. */}
      <MoneyViewSwitcher value={view} onChange={chooseView} />

      {/* SPENT: its own read, its own bones (SpentSection). */}
      {view === "spent" && <SpentSection />}
      {view === "spent" && <MoneyRecordRows showPayouts={false} />}

      {/* EARNED. Nothing renders piecemeal: until the page's own data has
          settled, the half is ONE skeleton with the loaded layout
          (useArrivalGate). Stripe-backed parts inside it hold their own
          slots (see `stripeBones`). */}
      {view === "earned" && !pageReady && <EarningsPageSkeleton withHeader={false} />}
      {view === "earned" && pageReady && (
        <section className="space-y-3">
          {/* Payout data failed to load — say so, with a Retry. Without this
              the tab silently rendered the "not connected" journey to a
              connected helper whenever stripe-payouts hiccuped. */}
          {(stripeError || ledgerError) && !stripeLoading && (
            <ErrorState
              variant="inline"
              title={t("mny.loadFailed")}
              body={t("mny.loadFailedBody")}
              onRetry={handleRefresh}
              retryDisabled={refreshing}
            />
          )}


          {/* Only when the badge draws (Q437): an EMPTY wrapper here still
              took space-y-3's margin, so the Earned card sat 24px under the
              switcher instead of the shared 12. */}
          {helperId && streakShows(streakState.streak) && (
            <div className="flex">
              <HelperStreakBadge helperId={helperId} />
            </div>
          )}

          <EarningsSummaryCard
            loading={loading}
            range={range}
            onRangeChange={setRange}
            earnedDollars={rangeEarnings + rangeSales.cents / 100}
            jobCount={rangeJobs.length}
            saleCount={rangeSales.count}
            hasSales={hasSales}
            tipsDollars={rangeTips}
            tipCount={rangeTipRows.length}
            inProgressCount={inProgressJobs.length}
            weekProjectionShown={weekProjectionShown}
          />

          <DeclutterSalesEarned rows={salePayouts ?? []} failed={!!salesError} onRetry={() => refetchSales?.()} onSetUp={scrollToPayoutAccount} payoutChecking={salesPayoutChecking} />

          {range === "week" && (
            <EarningsForecastCard
              helperId={helperId}
              // Was `approval_status === "approved"` (retired, Q205b). Every
              // account that reaches this tab has passed the only entry gate
              // (a confirmed email, ProtectedRoute), so "profile loaded" is
              // the whole condition.
              enabled={!!profile}
              feeFallbackPercent={helperFeeFallbackPct}
              // FTU-1358: "Earned so far" is the summary's own week figure (same rows, sales included, in cents).
              earnedSoFarDollars={rangeEarnings + rangeSales.cents / 100}
              onShownChange={setWeekProjectionShown}
            />
          )}

          {range === "month" && (
            <MonthlyGoalCard
              completedJobs={completedJobs.map((j) => ({
                // helper_completed_at so the month bucket matches when the
                // job was done, not when it was posted
                created_at: j.helper_completed_at ?? j.created_at,
                netPayout: helperTakeHomeDollars(j, helperFeeFallbackPct),
              }))}
              // FTU-1358: this month's figure is the summary's own month figure (same rows, sales included).
              thisMonthDollars={rangeEarnings + rangeSales.cents / 100}
            />
          )}

          {/* Board 143 (lead 10-21): what Helpr takes from the next payout, read-only, just above the
              setup-fee line, which is the other thing a next payout is less by; nothing when nothing is owed. */}
          <FeesOwedLine />

          {/* The one-time payout setup fee (Q753), one line under the totals.
              It stood over the payouts list, which is gone (owner,
              2026-10-08: "remove payout", "delete sent to your bank"). */}
          {feeDue > 0 && (
            <p className="text-ds-12 px-1" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
              {t("mny.feeDue", { amount: formatCents(Math.round(feeDue * 100)) })}
            </p>
          )}

          {/* Board 177: Payout history and Receipts, each its own screen. */}
          {/* While the wallet bones show, its row is held too: an account on the profile row reads connected. */}
          <MoneyRecordRows showPayouts={!!stripeData?.connected || stripeBones} />

          {/* Polish audit 11-27 #72: no rule between Receipts and More insights (two rows of one list). */}
          {/* BOTH ROWS BELOW ARE olivewood/0.7 — subtitles and chevrons alike.
              The subtitles were 0.65 (4.24:1) and the `›` affordances 0.5
              (2.84:1), against a 4.5:1 AA floor. 0.7 is the lowest alpha on
              this token that clears (0.5 → 2.84, 0.65 → 4.24, 0.7 → 4.90) and
              it is already the app's quiet-ink tier. A disclosure arrow that
              is fainter than the text it discloses reads as disabled. */}
          <Collapsible>
            <CollapsibleTrigger asChild>
              <ListRow className="group rounded-2xl liquid-glass gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
                    {t("mny.insights")}
                  </span>
                  <span className="block text-ds-11 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
                    {t("mny.insightsSub")}
                  </span>
                </span>
                {/* Audit 11-30 #92: it opens in place, so it points down (a right chevron promised a new page). */}
                <ChevronDown
                  className="h-5 w-5 shrink-0 transition-transform group-data-[state=open]:rotate-180"
                  style={{ color: "hsl(var(--olivewood) / 0.7)" }}
                  aria-hidden="true"
                  data-money-chevron=""
                />
              </ListRow>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-3 pt-3">
              <Suspense fallback={<HelprSpinner />}>
                <EarningsBreakdownCharts earningsJobs={earningsJobs} feeFallbackPercent={helperFeeFallbackPct} firstPayoutFee={firstPayoutFee} ledger={payoutLedger} salePayouts={salePayouts ?? []} />
              </Suspense>
              {/* The ONE entry point to /analytics (Advanced Analytics). A
                  link, not a locked teaser: the page it opens decides
                  server-side whether this helper gets the dashboard or the
                  upgrade offer. */}
              {membershipsOn && profileHasPerk(profile?.subscription_tier, profile?.subscription_expires_at, "advancedAnalytics") && (<ListRow
                onClick={() => navigate("/profile?tab=analytics")}
                className="rounded-2xl liquid-glass gap-3 px-4 py-3"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
                    {t("mny.analytics")}
                  </span>
                  <span className="block text-ds-11 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
                    {t("mny.analyticsSub")}
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" data-money-chevron="" />
              </ListRow>)}
            </CollapsibleContent>
          </Collapsible>

          {/* THE PAYOUT ACCOUNT, the floor of the Earned half once connected:
              the bank account and when the next payout is expected. A helpr
              who has not connected gets this block at the top instead. It
              draws its own bones while its Stripe read answers. */}
          {((stripeAnswered && stripeData?.connected) || stripeBones) && (
            <>
              <SectionRule />
              <section id="earnings-bank-account" className="space-y-4">
                <Suspense fallback={<Skeleton className="h-24 w-full rounded-2xl" />}>
                  {stripeBones ? <Skeleton className="h-24 w-full rounded-2xl" /> : <PaymentTab />}
                </Suspense>
              </section>
            </>
          )}

          {/* The tax note closes the Earned half.

              IT NO LONGER STATES THE THRESHOLD (2026-09-06 rewrite). It read
              "exceed $20,000 in gross payments and 200 transactions" — a bare,
              undated number rendered as tax guidance. The federal 1099-K
              threshold has moved repeatedly (a $600 rule scheduled, deferred by
              the IRS twice, then repealed), so a typed number goes stale and a
              helper under the stated line concludes nothing is coming. The
              honest version says what we know and sends anyone who needs the
              current number to the IRS. The threshold constants stay in
              `moneyLimits.ts` because ThresholdBanner still needs a level. */}
          <p className="text-ds-11 text-muted-foreground leading-relaxed pt-2 flex gap-1.5">
            <Info className="w-3 h-3 mt-0.5 shrink-0" />
            <span>
              {/* Polish audit 11-27 #72: two lines and "Learn more" (it was 8 lines with an em dash and a forced break
                  before the link). Still no typed threshold, still the IRS rule and the IRS link. */}
              <strong className="text-muted-foreground">{t("mny.taxLead")}</strong> {t("mny.taxBody")}{" "}
              <a
                href="https://www.irs.gov/businesses/understanding-your-form-1099-k"
                target="_blank"
                rel="noopener noreferrer"
                // Audit 11-30 #92: a 44px target in the link colour, not a faint 18px word. Polish 12-02 #174/#201:
                // the 44px comes from `tap-44` (an ::after hit area), so the line keeps its height and the note's
                // spacing stays even (min-h-11 on an inline-flex link stretched that one line).
                className="link-standard whitespace-nowrap tap-44 font-semibold"
              >
                {t("mny.learnMore")}
              </a>
            </span>
          </p>
          {/* FTU-1377: the tax download sits right under the tax note too, not only in the Money tools menu.
              Its own line, so the note still ends on "Learn more" (polish 11-27 #72). Only with something to download. */}
          {hasExportable && (
            <button
              type="button"
              onClick={() => setExportDialogOpen(true)}
              className="link-standard tap-44 text-ds-13 font-semibold pl-[18px]"
              data-tax-download=""
            >
              {t("mny.taxDownload")}
            </button>
          )}
        </section>
      )}
      </>)}

      {membershipsOn && <ProUpgradeSheet
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        icon={Zap}
        // Title Case, no full stop — the only popup title in the app that
        // was sentence-cased with a period, sitting one tap away from
        // "Cash Out Instantly" (InstantPayoutDialog). Named for what the
        // sheet does (unlock), not the feature it gates, so the two are
        // distinguishable when read aloud.
        title="Unlock instant cash out"
        body="Skip the 1–2 business day wait. Subscribed Helprs can route earnings to a debit card in about 30 minutes."
        perks={[
          "Instant payouts to debit card (~30 min)",
          // Derived from the instant-payout authority, never hand-typed. This
          // line used to read "Stripe's standard 3% + $1 fee applies" — a fee
          // that is neither Stripe's nor charged: instant payout is a flat
          // percent of the amount cashed out with NO fixed add-on, and at the
          // $25 floor the invented "+ $1" more than doubled the real fee
          // ($1.75 quoted vs $0.75 charged).
          `${instantPayoutFeeLabel()} per instant cash-out · ${instantPayoutMinLabel()} minimum`,
          "Plus every other subscriber perk on your plan",
        ]}
        // Basic unlocks instant payouts (TIER_PERKS.basic) — the paywall
        // names the CHEAPEST tier that actually opens the gate, not Pro.
        requiredTier="basic"
      />}

      <InstantPayoutDialog
        open={payoutDialogOpen}
        onOpenChange={setPayoutDialogOpen}
        onSuccess={handleRefresh}
      />
    </ProfileTabBody>
  );
}

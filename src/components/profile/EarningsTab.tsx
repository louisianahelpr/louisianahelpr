import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ListRow } from "@/components/ui/ListRow";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronRight, ChevronDown } from "lucide-react";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { otherEarnedCents } from "@/lib/otherEarnings";
import { helperTakeHomeDollars, sumHelperTipDollars } from "@/lib/helperEarnings";
import { tierFeePercent, profileHasPerk } from "@/lib/subscriptionTiers";
import { use1099kBanner } from "@/components/profile/earningsTab/use1099kBanner";
import { hasPayoutToCelebrate } from "@/components/wallet/payoutCelebrationGate";
import { EarningsForecastCard } from "@/components/profile/EarningsForecastCard";
import { EarningsNoAccountHold, EarningsPageSkeleton, EarningsPayoutAccountBones, EarningsPayoutSetupSkeleton, EarningsSummaryBones, EarningsWalletBones } from "@/components/profile/earningsTab/EarningsPageSkeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HelperStreakBadge, streakShows, useHelperStreak } from "@/components/profile/HelperStreakBadge";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { MonthlyGoalCard } from "@/components/profile/MonthlyGoalCard";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useTipWaitsOnId } from "@/hooks/useHelprTakesTips";
import { useMembershipsOn } from "@/hooks/useMembershipsOn";
import { useFeature } from "@/hooks/useFeature";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { useHelperMilestones } from "@/hooks/useHelperMilestones";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import type { EarningsTabProps } from "@/components/profile/earningsTab/types";
import {
  paidWithin,
  firstPayoutFeeDueFrom,
  formatCents,
  earnedDollarsWithLedger,
  isEarnedJob,
  paidOutDollars,
  rangeStartMs,
} from "@/components/profile/earningsTab/earningsTabHelpers";
import { useEarningsData } from "@/components/profile/earningsTab/useEarningsData";
import { usePayoutsCsvExport } from "@/components/profile/earningsTab/usePayoutsCsvExport";
import { EarningsToolsMenu, TaxDownloadLink } from "@/components/profile/earningsTab/EarningsToolsMenu";
import { type EarningsRange } from "@/components/profile/earningsTab/EarningsRangeToggle";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { TipsByJob } from "@/components/profile/earningsTab/TipsByJob";
import { DeclutterSalesEarned } from "@/components/profile/earningsTab/DeclutterSalesEarned";
import { ConnectReturnBanner } from "@/components/profile/earningsTab/ConnectReturnBanner";
import { salesEarnedIn } from "@/lib/declutter/salePayouts";
import { withSalesComing } from "@/components/profile/earningsTab/salesComing";
import { ThresholdBanner } from "@/components/profile/earningsTab/ThresholdBanner";
import { WalletCard } from "@/components/profile/earningsTab/WalletCard";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";
import { moneyTileHeightKnown } from "@/pages/home/homeDashboard/MoneyTilesLoading";
import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import { MoneyViewSwitcher, MoneyChooseView } from "@/components/profile/earningsTab/MoneyViewSwitcher";
import { MoneyBalances } from "@/components/profile/earningsTab/MoneyBalances";
import { useMoneyOpenView } from "@/components/profile/earningsTab/useMoneyOpenView";
import { SpentSection } from "@/components/profile/earningsTab/SpentSection";
import { MoneyTaxNote } from "@/components/profile/earningsTab/MoneyTaxNote";
import { MoneyNewMemberCard } from "@/components/profile/earningsTab/MoneyNewMemberCard";
import { OpenOnSpent } from "@/components/profile/earningsTab/OpenOnSpent";
import { MoneyRecordRows } from "@/components/profile/earningsTab/MoneyRecordRows";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { PayoutFailedCard } from "@/components/money/PayoutFailedCard";
import { SectionRule } from "./SectionRule";
import { usePayoutSetupHireStatus } from "@/hooks/usePayoutSetupHireAllowed";
import { usePayoutChecking } from "@/hooks/usePayoutChecking";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { usePayoutAccountState } from "@/components/payouts/usePayoutAccountState";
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
// The tax export dialog (Radix Select, its date pickers, the PDF and CSV writers) loads the first time it opens, then
// stays mounted so it closes with its animation. Static, it put Radix Select on Money's first paint
// for a dialog most visits never open (Q178 critical path, land #5209: /profile?tab=earnings 382 vs 381 KB).
const EarningsExport = lazy(() => import("@/components/EarningsExport").then(m => ({ default: m.EarningsExport })));

export function EarningsTab({ earningsJobs, tips, loading, onBack, helperId, helperName, onSettled, sectionError }: EarningsTabProps) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { user, profile } = useCurrentUser();
  const money = useHomeMoney(user);
  const streakState = useHelperStreak(helperId);
  const [cardHeightKnown] = useState(moneyTileHeightKnown); // as the page opened: the card saves its height once it fills
  const holdSwitch = !cardHeightKnown && money.pending;
  // FTU-0702: whether the week projection card drew; the Week caption shows only then.
  const [weekProjectionShown, setWeekProjectionShown] = useState(false);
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
  // Roadmap F4a (owner 2026-10-15): while memberships are off, Advanced analytics is off for EVERYONE. FTU-1376:
  // memberships are retired (owner 11-04), so the instant cash-out dialog and its upgrade sheet are no longer mounted
  // here; Cash out is the standard payout only.
  const membershipsOn = useMembershipsOn();
  // OWN-8 (owner 2026-12-11): bank transfers free at $100 or more, $2.25 under. OFF until the Terms are approved.
  const bankTransfers = useFeature("bank_transfer_fee");

  const { stripeData, stripeLoading, stripeError, ledgerError, ledgerPending, payoutLedger, refreshing, handleRefresh, salePayouts, salesError, refetchSales, openProblemOrders, salesBeforeHandover, salesSettled, salesKnown, otherEarnings = [] } = useEarningsData(helperId);
  // FTU-1464: the server's own answer (payout_waits_on_identity) for a connected account; false while the ID switch is
  // off, so no read then (useTipWaitsOnId).
  const waitsOnId = useTipWaitsOnId(user?.id, !!stripeData?.connected);
  // DEC-287: a sale payout waiting while Stripe checks the bank the seller just added says so (no "Add your bank").
  // DEC-293: the "On its way" tile counts the Declutter payouts still to send, from the same rows as Declutter sales,
  // and the paid sales not handed over yet; the Earned card treats either as a seller's sales.
  // DEC-293 review: the tile's account test is Home's (useHomeMoney: a Stripe account exists), not payouts-enabled, so a
  // seller whose bank Stripe is still checking is not told to add a payout account here while Home says it goes out.
  const moneyWithSales = withSalesComing(money, salePayouts ?? [], !!profile?.stripe_account_id, salesBeforeHandover ?? null, openProblemOrders);
  const hasSales = (salePayouts ?? []).length > 0 || !!salesBeforeHandover;
  const salesPayoutChecking = usePayoutChecking(!payoutAccountReady(profile) && (salePayouts ?? []).some((r) => r.status === "pending"));
  // Latched: the card advances the last-seen marker as it opens, so the gate then reads false.
  const celebrateRef = useRef(false);
  if (!celebrateRef.current && hasPayoutToCelebrate(payoutLedger, user?.id)) celebrateRef.current = true;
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
  // Q3-24 review (FTU-1345): and the sales reads, which decide the new-member card, so it never swaps for the summary.
  const pageReady = useArrivalGate(!loading, streakState.settled && !ledgerPending && salesSettled);
  const hasStripeAccount = !!profile?.stripe_account_id;
  // Q2708: which shape the connect slot's bones take (the connect card, or the not-hired-yet note). The same query
  // PayoutSetupForm reads, so starting it here adds no request and the answer is usually in before the bones paint.
  const { allowed: payoutHireAllowed, settled: payoutHireSettled } = usePayoutSetupHireStatus();
  const stripeAnswered = !stripeLoading && !stripeError;
  const showConnect = stripeAnswered && (!stripeData?.connected || !stripeData.payouts_enabled); // JOB-327: unfinished setup stays on top
  // Q1816 / Q169: with no payout account, everything below the money tiles waits on ONE skeleton until the Stripe
  // status, the hire answer and (when the connect card is coming) PaymentTab's own reads are all in, then paints in
  // one commit. Before, the slot's bones took the note's shape, grew to the connect card's when the hire answer
  // landed (Earned | Spent moved 158px), then the real card (386px) replaced the 252px bones (134px more): page-settle
  // 0.12 + 0.07 at 375 (prod-audit run 43691657529). Only the earnings rows are primary; Stripe, the hire answer and
  // PaymentTab are capped at ARRIVAL_CAP_MS ("Don't wait for Stripe", owner 2026-10-04): past the cap each slot
  // falls back to its own bones, as before.
  const noAccountBodyReady = useArrivalGate(
    !loading,
    !stripeLoading && payoutHireSettled && (!showConnect || connectSettled) && streakState.settled && !ledgerPending && salesSettled,
  );
  const holdBody = !hasStripeAccount && !noAccountBodyReady;

  const { handleExportCSV, payoutYears } = usePayoutsCsvExport(stripeData?.payouts, stripeData?.payouts_has_more);

  // EARNED, not merely "completed" (the test until 2026-09-06): a job refunded
  // to the poster or charged back stays `completed` forever. `isEarnedJob` adds
  // the payment_status half: money committed (`payout_pending`) or moved
  // (`released`). See the state table in earningsTabHelpers.ts.
  const completedJobs = earningsJobs.filter(isEarnedJob);
  // FTU-1377: anything to download (earned job, tip, sale payout, Stripe payout, cancellation pay); with none the download items stay hidden.
  const hasExportable = completedJobs.length > 0 || tips.length > 0 || (salePayouts?.length ?? 0) > 0 || (stripeData?.payouts?.length ?? 0) > 0 || otherEarnings.length > 0;
  const feeDue = firstPayoutFeeDueFrom(completedJobs, firstPayoutFee);
  // Q3-24: no job rows, tips, sales or Stripe account at all (data, never role). "No sales" only once both sales reads
  // answered (salesKnown): a failed or unfinished read is not "no sales".
  const brandNew = earningsJobs.length === 0 && tips.length === 0 && salesKnown && (salePayouts?.length ?? 0) === 0 && !salesBeforeHandover && !hasStripeAccount && otherEarnings.length === 0;
  const inProgressJobs = earningsJobs.filter((j) => j.status === "in_progress");
  // Take-home per job: helperEarnings.ts (a group helper sees only their share,
  // #114). The one-time fee comes off a total only while a payout is still to come (Q753).

  const availableTotal = (stripeData?.available ?? []).reduce((s, b) => s + b.amount, 0);
  const pendingTotal = (stripeData?.pending ?? []).reduce((s, b) => s + b.amount, 0);

  // Approved-not-sent money (on the PLATFORM's balance until release-payout fires, so in neither Stripe
  // bucket) shows ONCE, in board 51's "Coming to you" tile at the top of this page (HomeMoneyTiles over
  // useHomeMoney -> earningsTabHelpers.comingToYou). It mounts with or without a payout account.

  // Helper-milestone nudges (#120): one-shot toasts at job/earnings/streak thresholds, from the stats above and
  // the five-star streak <HelperStreakBadge /> caches below.
  useHelperMilestones({
    helperId,
    completedJobCount: completedJobs.length,
    totalEarningsDollars: paidOutDollars(payoutLedger),
    // Is a milestone still worth celebrating: `earningsJobs` is newest-first, so row 0 is the latest completion
    // (`poster_completed_at`, the poster's approval; `updated_at` for rows older than that column).
    lastCompletedAt:
      completedJobs[0]?.poster_completed_at ?? completedJobs[0]?.updated_at ?? null,
  });

  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportMounted, setExportMounted] = useState(false);
  if (exportDialogOpen && !exportMounted) setExportMounted(true);
  // FTU-1366: Receipts' tax row links here with ?export=1 to open the earnings statement dialog, once.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("export") !== "1") return;
    setExportDialogOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("export");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  /* Which slice of time the summary's numbers cover. Opens on "lifetime" —
     the wallet balance is always lifetime; selecting "week" or "month" opts
     into the forward-looking cards those ranges fold in (see EarningsRangeToggle). */
  const [range, setRange] = useState<EarningsRange>("lifetime");

  /* THE FIGURES <EarningsSummaryCard /> PRINTS, scoped to `range` (until 2026-08-31 every option showed lifetime
     figures). `paidWithin` counts a job on the day its pay was sent, as the earnings file does. The milestone hook reads
     paidOutDollars (JOBS2-40), a lifetime fact that must not follow the toggle. */
  const rangeSince = rangeStartMs(range);
  const { jobs: rangeJobs, ledger: rangeLedger } = paidWithin(completedJobs, payoutLedger ?? [], rangeSince);
  const rangeTipRows =
    rangeSince === null
      ? tips
      : tips.filter((tip) => new Date(tip.created_at).getTime() >= rangeSince);
  const rangeEarnings = earnedDollarsWithLedger(rangeJobs, helperFeeFallbackPct, firstPayoutFee, rangeLedger);
  // A3-56: Declutter sales count in Earned too (a sale counts once its payout is sent), with their own rows.
  const rangeSales = salesEarnedIn(salePayouts ?? [], rangeSince);
  // Tips land in full: the poster pays the card fee on top (ME-006).
  /* JOB-336: cancellation fees, crew block fees and delivery pay are the Helpr's money too. */
  const rangeOtherCents = otherEarnedCents(otherEarnings, rangeSince);
  const rangeTips = sumHelperTipDollars(rangeTipRows);

  // 1099-K banner: shown once YTD payouts cross the federal gross threshold, dismissible per user per year.
  const { ytdYear, show1099Banner, dismiss1099Banner } = use1099kBanner(helperId, stripeData?.payouts, stripeData?.payouts_has_more);

  /* Stripe-backed bones: each part holds its own slot while Stripe answers. Drawn only for a profile with a Stripe
     account (data-aware, owner 2026-10-03): without one there is no wallet and no bank payouts. */
  const stripeBones = stripeLoading && hasStripeAccount;
  const payoutsOnHint = payoutAccountReady(profile); // JOB-327 review: while Stripe answers, picks top or floor bones
  const topSlot = showConnect || (stripeBones && !payoutsOnHint);
  const [openFailure, setOpenFailure] = useState(false); // FTU-1344: told by PayoutFailedCard (its own read)
  const walletAcct = usePayoutAccountState(!!stripeData?.connected && !stripeData.payouts_enabled); // FTU-1338 / JOB-324
  // Which half is on screen, and the scroll to the payout account once its block is in (FTU-1347 / FTU-0671 / FTU-1371).
  const bankBlockReady = !holdBody && (showConnect ? connectSettled : pageReady && stripeAnswered && !!stripeData?.connected);
  const { view, setView, chooseView, decideOpenView, viewDecided, scrollToPayoutAccount } = useMoneyOpenView(bankBlockReady);
  const askOpenOnSpent = !viewDecided && !loading && money.pending === false && !money.failed && salePayouts !== undefined;
  // Q2708: every part of the open half is in, so what ProfileTabPanels draws under it (MoneyHelp) cannot be pushed.
  const settled = !!profile && !holdBody && !money.pending && !stripeLoading && (view === "spent" || (pageReady && (!showConnect || connectSettled)));
  useEffect(() => { onSettled?.(settled); }, [settled, onSettled]);
  useEffect(() => () => onSettled?.(false), [onSettled]);

  // FTU-0590 (Q3-03 review 3): with the earnings read failed, the parts built from earningsJobs / tips (the range
  // summary, the week forecast, the month goal, the breakdown charts) would draw $0 under "Couldn't load your earnings".
  // They stay off; the wallet, payout account, payout failure and sales keep their own reads and still show.
  const earnedFailed = !!sectionError;
  const analyticsRow = membershipsOn && profileHasPerk(profile?.subscription_tier, profile?.subscription_expires_at, "advancedAnalytics");

  return (
    <MoneyChooseView.Provider value={chooseView}><ProfileTabBody>
      <ProfileTabHeader
        title={t("mny.title")}
        onBack={onBack}
        rightSlot={
          <EarningsToolsMenu
            onExportPdf={() => setExportDialogOpen(true)}
            onExportCsv={(year) => void handleExportCSV(year)}
            csvYears={payoutYears}
            onNavigatePayment={scrollToPayoutAccount}
            hasExportable={hasExportable}
          />
        }
      />
      {sectionError}
      {/* Hidden controlled export dialog (PDF + CSV by date range), loaded on its first open */}
      {exportMounted && (
        <Suspense fallback={null}>
          <EarningsExport
            helperId={helperId}
            helperName={helperName}
            open={exportDialogOpen}
            onOpenChange={setExportDialogOpen}
            hideTrigger
          />
        </Suspense>
      )}

      {/* FTU-0670 / DEC-291: "back from Stripe", above the tiles so it is seen whether the bank card is at the top or the floor. */}
      <ConnectReturnBanner />

      {/* One-time "you got paid" celebration from the payout ledger above (no extra read; per-device suppression).
          Floats OVER the page: in the flow, appearing and auto-dismissing shoved the page (VN-3, last cold-load shift). */}
      <div className="relative h-0 z-20">
        <div className="absolute inset-x-0 top-0">
          {celebrate && (
            <Suspense fallback={null}>
              <PayoutCelebration payouts={payoutLedger} userId={user?.id} />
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
      <PayoutFailedCard onOpenChange={setOpenFailure} />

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

      {/* NOT SET UP YET (no account, or payouts not on): the card sits at the top of both halves, the one thing to act on.
          A failed status fetch is NOT "not connected" (own retry banner). Mounted so its reads run, hidden until they
          settle; until then data-aware bones hold the slot (owner 2026-10-03; account holders: JOB-327 review). */}
      {topSlot && (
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
      {hasStripeAccount && topSlot && !connectSettled && <EarningsPayoutAccountBones />}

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
          onRefresh={handleRefresh}
          onFinishSetup={scrollToPayoutAccount}
          accountState={walletAcct}
          openPayoutFailure={openFailure}
          bankTransfers={bankTransfers}
          waitsOnId={waitsOnId}
        />
      ) : stripeBones ? <EarningsWalletBones /> : null}

      {/* EARNED | SPENT (Q1177, owner 2026-10-04). Needs no data, so it is only
          held back on a device's first visit, while the card above can still grow and push it from under a finger (SPQ-26). */}
      {holdSwitch ? <Skeleton data-money-switch-hold="" className="h-[50px] w-full rounded-full" /> : <MoneyViewSwitcher value={view} onChange={chooseView} />}
      {/* FTU-1367: gift card balance and referral credit, on both halves, only when above $0. */}
      <MoneyBalances />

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

          {/* Q3-24 (FTU-1345 / FTU-0668 / V-314): nothing earned, sold or tipped yet, no payout account: one card with what
              this page is for and the next steps, decided inside this half's own gate (pageReady, which waits on the sales
              reads). Past the gate's cap with a sales read still out, the card's bones hold the slot until it answers.
              FTU-0590 (Q3-03): a failed earnings read draws none of them (no empty figures, no new-member card). */}
          {earnedFailed ? null : !salesSettled ? <EarningsSummaryBones /> : brandNew ? <MoneyNewMemberCard /> : <EarningsSummaryCard
            loading={loading}
            range={range}
            onRangeChange={setRange}
            earnedDollars={rangeEarnings + (rangeSales.cents + rangeOtherCents) / 100}
            otherCents={rangeOtherCents}
            jobCount={rangeJobs.length}
            saleCount={rangeSales.count}
            hasSales={hasSales}
            tipsDollars={rangeTips}
            tipCount={rangeTipRows.length}
            inProgressCount={inProgressJobs.length}
            weekProjectionShown={weekProjectionShown}
          />}
          {!earnedFailed && salesSettled && <TipsByJob tips={rangeTipRows} jobs={completedJobs} />}

          <DeclutterSalesEarned rows={salePayouts ?? []} failed={!!salesError} onRetry={() => refetchSales?.()} onSetUp={scrollToPayoutAccount} payoutChecking={salesPayoutChecking} />

          {!earnedFailed && range === "week" && (
            <EarningsForecastCard
              helperId={helperId}
              // Was `approval_status === "approved"` (retired, Q205b). Every
              // account that reaches this tab has passed the only entry gate
              // (a confirmed email, ProtectedRoute), so "profile loaded" is
              // the whole condition.
              enabled={!!profile}
              feeFallbackPercent={helperFeeFallbackPct}
              // FTU-1358: "Earned so far" is the summary's own week figure (same rows, sales included, in cents).
              earnedSoFarDollars={rangeEarnings + (rangeSales.cents + rangeOtherCents) / 100}
              onShownChange={setWeekProjectionShown}
            />
          )}

          {!earnedFailed && range === "month" && (
            <MonthlyGoalCard
              userId={helperId}
              completedJobs={completedJobs.map((j) => ({
                // helper_completed_at so the month bucket matches when the
                // job was done, not when it was posted
                created_at: j.helper_completed_at ?? j.created_at,
                netPayout: helperTakeHomeDollars(j, helperFeeFallbackPct),
              }))}
              // FTU-1358: this month's figure is the summary's own month figure (same rows, sales included).
              thisMonthDollars={rangeEarnings + (rangeSales.cents + rangeOtherCents) / 100}
            />
          )}

          {/* Board 143 (lead 10-21): what Helpr takes from the next payout, read-only, just above the
              setup-fee line, which is the other thing a next payout is less by; nothing when nothing is owed. */}
          <FeesOwedLine />

          {/* The one-time account setup fee (Q753), one line under the totals.
              It stood over the payouts list, which is gone (owner,
              2026-10-08: "remove payout", "delete sent to your bank"). */}
          {feeDue > 0 && (
            <p className="text-ds-12 px-1" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
              {t("mny.feeDue", { amount: formatCents(Math.round(feeDue * 100)) })}
            </p>
          )}

          {/* Board 177: Payout history and Receipts, each its own screen. */}
          {/* While the wallet bones show, its row is held too: an account on the profile row reads connected. */}
          <MoneyRecordRows showPayouts={!!stripeData?.connected || stripeBones} earned />

          {/* Polish audit 11-27 #72: no rule between Receipts and More insights (two rows of one list). */}
          {/* BOTH ROWS BELOW ARE olivewood/0.7 — subtitles and chevrons alike.
              The subtitles were 0.65 (4.24:1) and the `›` affordances 0.5
              (2.84:1), against a 4.5:1 AA floor. 0.7 is the lowest alpha on
              this token that clears (0.5 → 2.84, 0.65 → 4.24, 0.7 → 4.90) and
              it is already the app's quiet-ink tier. A disclosure arrow that
              is fainter than the text it discloses reads as disabled. */}
          {(!earnedFailed || analyticsRow) && <Collapsible>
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
              {!earnedFailed && <Suspense fallback={<HelprSpinner />}>
                <EarningsBreakdownCharts earningsJobs={earningsJobs} feeFallbackPercent={helperFeeFallbackPct} firstPayoutFee={firstPayoutFee} ledger={payoutLedger} salePayouts={salePayouts ?? []} />
              </Suspense>}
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
          </Collapsible>}

          {/* THE PAYOUT ACCOUNT, the floor of the Earned half once payouts are on (the bank account). Until then this
              block is at the top. Its own bones while Stripe answers, when the last answer said payouts are on. */}
          {((stripeAnswered && stripeData?.connected && stripeData.payouts_enabled) || (stripeBones && payoutsOnHint)) && (
            <>
              <SectionRule />
              <section id="earnings-bank-account" className="space-y-4">
                <Suspense fallback={<Skeleton className="h-24 w-full rounded-2xl" />}>
                  {stripeBones ? <Skeleton className="h-24 w-full rounded-2xl" /> : <PaymentTab />}
                </Suspense>
              </section>
            </>
          )}

          {/* The tax note closes the Earned half (MoneyTaxNote says why it states no threshold). */}
          <MoneyTaxNote />
          {/* FTU-1377: the tax download, on its own line under the note, only with something to download. */}
          {hasExportable && <TaxDownloadLink onClick={() => setExportDialogOpen(true)} />}
        </section>
      )}
      </>)}
    </ProfileTabBody></MoneyChooseView.Provider>
  );
}

import { Wallet, RefreshCw, Clock, Banknote, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { formatCents } from "./earningsTabHelpers";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import {
  instantPayoutFeeLabel,
  instantPayoutMinLabel,
  INSTANT_PAYOUT_MIN_CENTS,
} from "@/lib/instantPayoutFee";
import type { StripePayoutData } from "./types";
import type { PayoutAccountState } from "@/components/payouts/payoutAccountState";
import { getLang } from "@/lib/i18n/currentLang";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

/**
 * A3-89 (lead 11-01): with no instant cash-out the Wallet said "$40.00 ready to pay out" with no button and no date.
 * Connected accounts are on Stripe's DAILY automatic schedule (stripe-connect/index.ts sets
 * payouts.schedule.interval "daily"), so an available balance goes to the bank on its own. The line says when:
 *   - a payout already on its way (Stripe's own pending / in_transit payout): its arrival date, exactly;
 *   - otherwise: "usually by" two business days from today (Stripe's standard US arrival for a daily payout).
 * "ready to pay out" stays only where something can be tapped (the instant tile is drawn).
 */
const dayWords = (d: Date) => d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });
export function twoBusinessDaysFrom(now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let left = 2;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  return d;
}
export function availableLine(stripeData: StripePayoutData, instantTileShown: boolean, now: Date = new Date()): string {
  if (instantTileShown) return tr("mny.w.ready");
  if (!stripeData.payouts_enabled) return tr("mny.w.afterSetup");
  const onWay = stripeData.payouts
    .filter((p) => p.status === "pending" || p.status === "in_transit")
    .sort((a, b) => a.arrival_date - b.arrival_date)[0];
  if (onWay) return tr("mny.w.onWay", { day: dayWords(new Date(onWay.arrival_date * 1000)) });
  return tr("mny.w.usually", { day: dayWords(twoBusinessDaysFrom(now)) });
}

// EarningsTab only mounts this card once Stripe is connected and loaded —
// it owns the loading skeleton, and the disconnected state renders the
// Payout & payments connect card instead. So this component has exactly one
// state: a live, connected wallet.
interface WalletCardProps {
  stripeData: StripePayoutData;
  refreshing: boolean;
  availableTotal: number;
  pendingTotal: number;
  canUseInstantPayout: boolean;
  /**
   * Roadmap F4a: false while memberships are off. The instant cash-out tile is
   * then not rendered at all (no upgrade chip, no upgrade sheet): funds pay
   * out on the standard schedule.
   */
  instantOffered: boolean;
  onRefresh: () => void;
  onCashOut: () => void;
  onUpgrade: () => void;
  /** FTU-0672: scrolls to the payout account so the not-enabled line can be acted on. */
  onFinishSetup?: () => void;
  /**
   * Fix queue 12-3 Q1-21 (FTU-1338 / JOB-324): the payout card's state, so the not-enabled line says what the card
   * says. Null while unknown: the line stays "One more step".
   */
  accountState?: PayoutAccountState | null;
}

export function WalletCard({
  stripeData,
  refreshing,
  availableTotal,
  pendingTotal,
  canUseInstantPayout,
  instantOffered,
  onRefresh,
  onCashOut,
  onUpgrade,
  onFinishSetup,
  accountState,
}: WalletCardProps) {
  // The instant tile below draws only with memberships on and an instant balance; the Available line says what
  // happens without it (A3-89).
  const { t } = useLanguage();
  const instantTileShown = instantOffered && (stripeData.instant_available ?? []).reduce((t, b) => t + b.amount, 0) > 0;
  return (
    <div className="rounded-2xl liquid-glass p-card">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4 text-primary" />
          </div>
          <div className="flex items-center gap-2">
            <h2 className="font-display font-bold leading-tight text-ds-17" style={{ color: "hsl(var(--ink-deep))" }}>
              {t("mny.w.title")}
            </h2>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          onClick={onRefresh}
          disabled={refreshing}
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("mny.w.refresh")}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </Button>
      </div>
      {/* FTU-1378: no "$0.00 clearing soon" column; with nothing clearing, Available takes the full width. */}
      <div className={pendingTotal > 0 ? "grid grid-cols-2 gap-4" : "grid grid-cols-1 gap-4"}>
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <Banknote className="w-3 h-3 text-primary" />
            {/* Owner removed the small-caps eyebrow; kept sr-only so the money
                figure still announces which balance it is. Sighted users get
                it from the icon + the "ready to pay out" line below. */}
            <span className="sr-only">{t("mny.w.available")}</span>
          </div>
          <p className="font-sans font-bold tabular-nums leading-none text-ds-28" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}>
            {formatCents(Math.max(0, availableTotal))}
          </p>
          {/* A NEGATIVE Stripe balance is a real state, and it used to render
              verbatim as "-$2.07 · ready to pay out" — money the helper does
              not have, described as money they can withdraw. It happens after
              an Instant Payout: the payout drains the balance to zero and
              Stripe then debits its own instant-payout fee against it, so the
              connected account goes short by that fee and (payouts are on a
              manual schedule) stays there until the next job pays in.
              Show nothing available, and SAY what the shortfall is — clamping
              it away silently would leave the next payment mysteriously light. */}
          {availableTotal < 0 ? (
            <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--burnt-sienna))" }}>
              {t("mny.w.owed", { amount: formatCents(Math.abs(availableTotal)) })}
            </p>
          ) : availableTotal === 0 && !instantTileShown ? null : (
            // Audit 11-30 #93: at $0 there is nothing to send, so no payout day is promised for it.
            <p className="font-sans mt-1 text-ds-12" data-testid="wallet-available-line" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {availableLine(stripeData, instantTileShown)}
            </p>
          )}
        </div>
        {pendingTotal > 0 && (
        <div className="border-l border-border/40 pl-4" data-wallet-pending="">
          <div className="flex items-center gap-1.5 mb-1">
            {/* Audit 11-30 #93: a clock, not a spinner (Loader2 read as "still loading"). */}
            <Clock className="w-3 h-3" style={{ color: "hsl(var(--olivewood) / 0.8)" }} aria-hidden />
            {/* See the "Available" note above — sr-only for the same reason. */}
            <span className="sr-only">{t("mny.w.pending")}</span>
          </div>
          <p className="font-sans font-bold tabular-nums leading-none text-ds-28" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}>
            {formatCents(Math.max(0, pendingTotal))}
          </p>
          <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {t("mny.w.clearing")}
          </p>
        </div>
        )}
      </div>

      {/* THE "Released, on its way" ROW MOVED TO <EarningsSummaryCard /> on
          2026-09-06, and it is not coming back here. This card does not mount
          until Stripe is connected (see the note above the props), so stating
          approved-but-not-yet-transferred money here hid it from precisely the
          helper who has finished a job and not finished payout setup. It now
          sits in the Earned card directly above, which always renders.

          What stays here is Stripe's own two balances, and only those: a
          figure inside a card headed "Wallet · LIVE" must be one Stripe would
          agree with. */}

      {(() => {
        // Same reason as Available above: Stripe reports raw cents and this
        // bucket can go negative too. `<= 0` already hides the card, but the
        // clamp keeps the figure from ever being rendered as negative money if
        // that guard is ever loosened.
        const instantAvailable = Math.max(
          0,
          (stripeData.instant_available ?? []).reduce((s, b) => s + b.amount, 0),
        );
        if (!instantOffered || instantAvailable <= 0) return null;
        // Subscribed helpers still can't cash out below the minimum — a flat 3%
        // doesn't clear Stripe's per-instant-payout cost on tiny balances. Their
        // funds pay out free on the standard schedule; instant unlocks at the
        // threshold. Mirrors the server-side gate in instant-payout/index.ts.
        const belowMin = canUseInstantPayout && instantAvailable < INSTANT_PAYOUT_MIN_CENTS;
        const subCopy = !canUseInstantPayout
          ? t("mny.w.subscribe")
          : belowMin
          ? t("mny.w.belowMin", { min: instantPayoutMinLabel() })
          : `~30 min · ${instantPayoutFeeLabel()}`;
        return (
          <div className="mt-3 rounded-ds-md border border-primary/30 bg-gradient-to-br from-primary/10 to-primary/5 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              {/* flex-wrap + nowrap on the label: at 320px "Instant cash out"
                  was breaking across THREE lines ("Instant / cash / out") to
                  make room for the BASIC chip beside it, which also dropped
                  the Zap icon off the row. The words now stay intact and the
                  chip moves to its own line instead. */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <Zap className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="text-ds-11 font-semibold text-foreground whitespace-nowrap">{t("mny.w.instant")}</span>
                {!canUseInstantPayout && (
                  <span
                    className="text-ds-9 font-bold uppercase tracking-wider px-1 py-0.5 rounded-full"
                    style={{
                      background: "hsl(var(--burnt-sienna) / 0.14)",
                      color: "hsl(var(--burnt-sienna))",
                      letterSpacing: "0.06em",
                    }}
                  >
                    {/* Basic is the cheapest tier that unlocks instant
                        payouts (TIER_PERKS.basic) — the chip names the real
                        gate, matching the paywall sheet. */}
                    {TIER_PERKS.basic.name}
                  </span>
                )}
              </div>
              <p className="text-ds-15 font-bold text-foreground">{formatCents(instantAvailable)}</p>
              <p className="text-muted-foreground text-ds-11">{subCopy}</p>
            </div>
            <Button
              size="sm"
              disabled={belowMin}
              onClick={() => {
                if (belowMin) return;
                if (canUseInstantPayout) onCashOut();
                else onUpgrade();
              }}
              className="h-8 text-ds-11 gap-1.5 shrink-0"
            >
              <Zap className="w-3.5 h-3.5" /> {t("mny.w.cashOut")}
            </Button>
          </div>
        );
      })()}

      {/* FTU-0672: the payout card's words ("One more step"), and a way to do it from here. FTU-1338 / JOB-324: while
          Stripe checks the bank or reviews the account there is nothing to do, so the line is quiet and has no button. */}
      {!stripeData.payouts_enabled && accountState?.checking ? (
        <p className="mt-2 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-wallet-not-enabled="waiting">
          {t(accountState.underReview ? "mny.w.reviewWait" : "mny.w.checkingWait")}
        </p>
      ) : !stripeData.payouts_enabled && (
        <p className="mt-2 text-ds-11 text-[hsl(var(--destructive-ink))]" data-wallet-not-enabled="">
          {t(accountState?.closedByStripe ? "mny.w.closedStep" : "mny.w.notEnabledStep")}
          {onFinishSetup && (
            <>
              {" "}
              <InlineTextButton className="tap-44 font-semibold underline underline-offset-2" onClick={onFinishSetup} data-wallet-finish-setup="">
                {t("mny.w.finishSetup")} ›
              </InlineTextButton>
            </>
          )}
        </p>
      )}
    </div>
  );
}

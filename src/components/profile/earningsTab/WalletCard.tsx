import { Wallet, RefreshCw, Clock, Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { formatCents } from "./earningsTabHelpers";
import type { StripePayoutData } from "./types";
import type { PayoutAccountState } from "@/components/payouts/payoutAccountState";
import { getLang } from "@/lib/i18n/currentLang";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";
import { STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { lazy, Suspense, useState } from "react";

const SendToBankDialog = lazy(() => import("./SendToBankDialog"));

/**
 * A3-89 (lead 11-01): with no instant cash-out the Wallet said "$40.00 ready to pay out" with no button and no date.
 * Connected accounts are on Stripe's DAILY automatic schedule (stripe-connect/index.ts sets
 * payouts.schedule.interval "daily"), so an available balance goes to the bank on its own. The line says when:
 *   - a payout already on its way (Stripe's own pending / in_transit payout): its arrival date, exactly;
 *   - otherwise: "usually by" two business days from today (Stripe's standard US arrival for a daily payout).
 * Bank only (owner 2026-12-11): there is no instant cash-out, for anyone; every payout goes to the bank on the
 * standard schedule. src/test/noInstantCashOut.test.ts.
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
export function availableLine(stripeData: StripePayoutData, now: Date = new Date(), openFailure = false, bankTransfers = false): string {
  if (!stripeData.payouts_enabled) return tr("mny.w.afterSetup");
  // FTU-1344: a payout the bank refused is open, so nothing goes "on its own" until the bank is fixed.
  if (openFailure) return tr("mny.w.heldBank");
  const onWay = stripeData.payouts
    .filter((p) => p.status === "pending" || p.status === "in_transit")
    .sort((a, b) => a.arrival_date - b.arrival_date)[0];
  if (onWay) return tr("mny.w.onWay", { day: dayWords(new Date(onWay.arrival_date * 1000)) });
  // OWN-8 (bank_transfer_fee on): Stripe no longer pays out daily; the balance waits for $100 or a paid send.
  if (bankTransfers) return tr("mny.bt.waits");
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
  onRefresh: () => void;
  /** FTU-0672: scrolls to the payout account so the not-enabled line can be acted on. */
  onFinishSetup?: () => void;
  /**
   * Fix queue 12-3 Q1-21 (FTU-1338 / JOB-324): the payout card's state, so the not-enabled line says what the card
   * says. Null while unknown: the line stays "One more step".
   */
  accountState?: PayoutAccountState | null;
  /** FTU-1344: an open bank payout failure (useOpenPayoutFailures), so the Available line never promises a payout. */
  openPayoutFailure?: boolean;
  /** OWN-8: bank_transfer_fee is on for this member (free at $100 or more, $2.25 under). */
  bankTransfers?: boolean;
  /**
   * FTU-1464 (audit 12-3): the server holds this member's payouts until their one-time ID check
   * (payout_waits_on_identity, via useTipWaitsOnId). Words only: the way forward is the ID reminder notice.
   */
  waitsOnId?: boolean;
}

export function WalletCard({
  stripeData,
  refreshing,
  availableTotal,
  pendingTotal,
  onRefresh,
  onFinishSetup,
  accountState,
  openPayoutFailure = false,
  bankTransfers = false,
  waitsOnId = false,
}: WalletCardProps) {
  const { t } = useLanguage();
  const [sendOpen, setSendOpen] = useState(false);
  const [sentCents, setSentCents] = useState<number | null>(null);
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
              not have, described as money they can withdraw. It happens when
              Stripe takes money back after the balance was already paid out
              (a reversed transfer, or the fee on an instant payout from before
              they ended, owner 2026-12-11), and it stays there until the next
              job pays in. So the line names no cause.
              Show nothing available, and SAY what the shortfall is — clamping
              it away silently would leave the next payment mysteriously light. */}
          {availableTotal < 0 ? (
            <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--burnt-sienna))" }}>
              {t("mny.w.owed", { amount: formatCents(Math.abs(availableTotal)) })}
            </p>
          ) : availableTotal === 0 ? (
            // Audit 11-30 #93: at $0 there is nothing to send, so no payout day is promised for it. FTU-0669: the
            // caption still says what this figure is.
            <p className="font-sans mt-1 text-ds-12" data-testid="wallet-available-zero" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("mny.w.nothingWaiting")}
            </p>
          ) : (
            <p
              className="font-sans mt-1 text-ds-12"
              data-testid="wallet-available-line"
              style={{ color: openPayoutFailure && stripeData.payouts_enabled ? "hsl(var(--burnt-sienna))" : "hsl(var(--olivewood) / 0.8)" }}
            >
              {availableLine(stripeData, new Date(), openPayoutFailure, bankTransfers)}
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

      {/* FTU-1464: why pay isn't moving when the ID check holds it. No button here (owner: verify links live in the
          ID reminder notice, not on Money). */}
      {waitsOnId && (
        <p className="mt-2 text-ds-12 font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-wallet-waits-on-id="">
          {t("mny.w.waitsOnId")}
        </p>
      )}

      {/* FTU-0669 / FTU-1359: one quiet line on how the three amounts relate, from the real payout timing. */}
      {stripeData.payouts_enabled && (
        <p className="mt-2 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-wallet-how-paid="">
          {t("mny.w.howPaid3", { n: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, bankDays: STANDARD_PAYOUT_WINDOW_DAYS })}
        </p>
      )}

      {/* OWN-8 (owner 2026-12-11), behind bank_transfer_fee: the rule, in the owner's words, and the send-money
          screen, which shows the $2.25 and what reaches the bank before the member confirms. */}
      {bankTransfers && stripeData.payouts_enabled && (
        <div className="mt-3" data-wallet-bank-transfer="">
          <p className="text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{t("mny.bt.rule")}</p>
          {availableTotal > 0 && !openPayoutFailure && (
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setSendOpen(true)}>
              {t("mny.bt.send")}
            </Button>
          )}
          {sendOpen && (
            <Suspense fallback={null}>
              <SendToBankDialog
                open={sendOpen}
                onOpenChange={setSendOpen}
                onSent={(cents) => {
                  if (typeof cents === "number") setSentCents(cents);
                  onRefresh();
                }}
              />
            </Suspense>
          )}
          {sentCents !== null && (
            <p role="status" className="mt-2 text-ds-13 font-semibold" data-wallet-bank-sent="">
              {t("mny.bt.sent", { amount: formatCents(sentCents) })}
            </p>
          )}
        </div>
      )}

      {/* THE "Released, on its way" ROW MOVED TO <EarningsSummaryCard /> on
          2026-09-06, and it is not coming back here. This card does not mount
          until Stripe is connected (see the note above the props), so stating
          approved-but-not-yet-transferred money here hid it from precisely the
          helper who has finished a job and not finished payout setup. It now
          sits in the Earned card directly above, which always renders.

          What stays here is Stripe's own two balances, and only those: a
          figure inside a card headed "Wallet · LIVE" must be one Stripe would
          agree with. */}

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

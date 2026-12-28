import { Skeleton } from "@/components/ui/skeleton";
import { formatCents } from "./earningsTabHelpers";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import { EarningsRangeToggle, type EarningsRange } from "./EarningsRangeToggle";

/**
 * WHY THIS CARD EXISTS (owner, 2026-08-30: "357 is oddly placed. Fix it.").
 *
 * The lifetime take-home used to be printed as a bare `<p>` between two cards:
 * left-aligned straight onto the page background, with no container of its
 * own, wedged between the poster-spend card above and the Money/History/
 * Insights/Payouts tab bar below. Every other figure on the screen lived in a
 * card; that one didn't, which is exactly what "oddly placed" describes.
 *
 * Boxing it up would not have been enough, because the same number was ALSO
 * the first of the three small tiles further down the Money view — one figure,
 * stated twice, from the same variable, on one screen. So the orphan and the
 * tile row are both gone and this is their single replacement.
 *
 * ANATOMY IS DELIBERATELY WalletCard'S. This card renders directly above
 * <WalletCard /> and copies its shape exactly — icon + title header, a two-up
 * figure grid split by a left border, a footer strip. The two then read as a
 * matched pair answering the two halves of the same question: what you have
 * EARNED (this card) and where that money currently SITS (the wallet).
 *
 * THE RANGE TOGGLE LIVES INSIDE THE CARD IT SCOPES. It used to float
 * full-width between the tab bar and the wallet, governing nothing visible,
 * one screen below a second, near-identical segmented control (PaymentTab's
 * poster-spend scope). Two identical-looking pills, neither attached to
 * anything, was the real reason the screen read as incoherent. Placing it in
 * the card — the way the spend toggle then sat in the spend card (removed with
 * the one-page tab, Q1177) — makes
 * ownership obvious without a single word of explanatory copy.
 *
 * THE FOOTER IS NOT RANGE-SCOPED, AND SAYS SO. "In progress right now" is a
 * count of live work, not money earned in a window; it would be a lie under a
 * "This Week" heading, so it is stated in its own row with an explicit "right
 * now".
 */
interface EarningsSummaryCardProps {
  loading: boolean;
  range: EarningsRange;
  onRangeChange: (r: EarningsRange) => void;
  /** Take-home for the selected range, in dollars. */
  earnedDollars: number;
  /** Completed jobs inside the selected range. */
  jobCount: number;
  /** A3-56: Declutter sales whose payout was sent inside the range (counted in earnedDollars too). */
  saleCount?: number;
  /** DEC-293: the member has Declutter sale payouts (sent or not). With no jobs and no tips in the range, the card
   *  drops "· 0 jobs" and the empty tips column, so a seller does not read "$0.00 · 0 jobs" and "$0.00 in tips". */
  hasSales?: boolean;
  /** JOB-336: cancellation fees, crew block fees and delivery pay inside earnedDollars, in cents. 0 draws no line. */
  otherCents?: number;
  /** Tips inside the selected range: the whole tip, which is what the Helpr receives (ME-006). */
  tipsDollars: number;
  tipCount: number;
  /** Jobs in flight. Deliberately NOT range-scoped — see the note above. */
  inProgressCount: number;
  /** FTU-0702: the week projection card is drawn below, so Week says where it is. False when that card draws nothing. */
  weekProjectionShown?: boolean;
}

export function EarningsSummaryCard({
  loading,
  range,
  onRangeChange,
  earnedDollars,
  jobCount,
  saleCount = 0,
  hasSales = false,
  otherCents = 0,
  tipsDollars,
  tipCount,
  inProgressCount,
  weekProjectionShown = false,
}: EarningsSummaryCardProps) {
  const { t } = useLanguage();
  // Audit 11-30 High #8: the range caption and counts in the member's language (earnedRangeLabel's English, en.ts).
  const rangeLabel = t(range === "lifetime" ? "mny.e.lifetime" : range === "week" ? "mny.e.week" : range === "month" ? "mny.e.month" : "mny.e.year");
  const jobs = (n: number) => (n === 1 ? t("mny.jobsOne") : t("mny.jobsN", { n }));
  const sellerOnly = hasSales && jobCount === 0 && tipCount === 0;
  const earned = formatCents(Math.round(earnedDollars * 100));
  const tips = formatCents(Math.round(tipsDollars * 100));
  // PRO-20 (audit 12-27): from "$1,000.00" (9 characters) a figure can outgrow half a phone and run over the divider
  // into the tips, so on a phone the tips take their own row.
  const long = Math.max(earned.length, tips.length) >= 9;
  return (
    <div className="rounded-2xl liquid-glass p-card">
      {/* Design audit r3 #29: the Earned | Spent tab right above already says "Earned", so the card's own icon +
          "Earned" heading said it twice. The heading stays for screen readers only. */}
      <h2 className="sr-only">{t("mny.earned")}</h2>

      {/* Own row rather than sharing the header line: four options plus a
          title do not fit at 320px, and a toggle that wraps mid-control is
          worse than one that owns its own line at every width. */}
      <div className="mb-4">
        <EarningsRangeToggle value={range} onChange={onRangeChange} />
        {/* Fix queue 12-3 FTU-0702: Week and Month each add a card below (the
            projection, the monthly goal); say so, so the extra card isn't a surprise.
            Week says it only when the projection card actually draws (it draws nothing
            with no pay lined up this week), and in words that can't read as part of
            the earned figure. */}
        {range === "week" && weekProjectionShown && <p data-range-caption="week" className="mt-2 text-ds-12 text-muted-foreground">{t("mny.r.weekProjectionBelow")}</p>}
        {range === "month" && <p data-range-caption="month" className="mt-2 text-ds-12 text-muted-foreground">{t("mny.r.monthCaption")}</p>}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-4">
          {[0, 1].map((i) => (
            <div key={i} className={i === 1 ? "border-l border-border/40 pl-4 space-y-2" : "space-y-2"}>
              <Skeleton className="h-3 w-20 rounded" />
              <Skeleton className="h-7 w-24 rounded" />
              <Skeleton className="h-3 w-16 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className={sellerOnly ? "grid grid-cols-1 gap-4" : long ? "grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4" : "grid grid-cols-2 gap-4"} data-earned-seller-only={sellerOnly ? "" : undefined}>
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              {/* Sighted readers get the label from the caption under the
                  figure; the eyebrow pattern was removed app-wide. */}
              <span className="sr-only">{rangeLabel}</span>
            </div>
            {/* `formatCents`, the SAME formatter <WalletCard /> uses 8px below
                this card — never `formatPriceExact`. Both are exact to the cent
                (the tile this replaces once said "$229" against a "$228.80"
                ledger row, which is why exactness is non-negotiable), but
                formatPriceExact drops a whole-dollar ".00" and formatCents does
                not. Side by side that rendered "$357" directly above "$180.00":
                two money figures, one screen, two shapes. The whole Earnings
                page is 2dp — the wallet, and PaymentTab's spend counter — so
                this is too. */}
            <p
              className="font-sans font-bold tabular-nums leading-none text-ds-28"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
            >
              {earned}
            </p>
            <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {/* Area 06b M8 (design audit 11-18): "· 0 sales" told every non-seller about Declutter; the count shows once there is one. */}
              {rangeLabel}{sellerOnly ? null : <> · {jobs(jobCount)}</>}{saleCount > 0 ? <> · {saleCount === 1 ? t("mny.salesOne") : t("mny.salesN", { n: saleCount })}</> : null}
            </p>
            {otherCents > 0 && (
              <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {t("mny.otherEarned", { amount: formatCents(otherCents) })}
              </p>
            )}
          </div>
          {!sellerOnly && <div className={long ? "border-border/40 max-sm:border-t max-sm:pt-3 sm:border-l sm:pl-4" : "border-l border-border/40 pl-4"} data-earned-tips="">
            {/* Design audit r3 #30: no lone gift icon here (the left column has none, so the two amounts sat at
                different heights). Same empty eyebrow row as the left column. */}
            <div className="flex items-center gap-1.5 mb-1">
              <span className="sr-only">{t("mny.tips")}</span>
            </div>
            <p
              className="font-sans font-bold tabular-nums leading-none text-ds-28"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
            >
              {tips}
            </p>
            <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {tipCount === 0 ? t("mny.noTips") : tipCount === 1 ? t("mny.inTipsOne") : t("mny.inTipsN", { n: tipCount })}
            </p>
          </div>}
        </div>
      )}

      {/* APPROVED, ON ITS WAY lives in board 51's "Coming to you" tile at the top of this page
          (HomeMoneyTiles over useHomeMoney: the same comingToYou rule, one caption), not here;
          two copies of the same cents told two stories when a row was overdue (2026-10-20). */}

      {!loading && inProgressCount > 0 && (
        <div
          className="mt-3 rounded-ds-sm px-3 py-2 flex items-baseline justify-between gap-3"
          style={{ background: "hsl(var(--bark) / 0.07)" }}
        >
          <span className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
            {t("mny.inProgress")}
          </span>
          <span
            className="font-sans font-bold tabular-nums text-ds-15 shrink-0"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            {jobs(inProgressCount)}
          </span>
        </div>
      )}
    </div>
  );
}

import { formatPriceExact } from "@/lib/format";
import { allocateCents } from "../../../supabase/functions/_shared/crewShares";
import { seriesLaterVisitsCharged, seriesVisitsSuffix } from "@/lib/seriesMoneyCopy";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";

/**
 * The review step's secondary line under the Total: the budget, and what sits on top of it.
 * F18 (audit 2026-10-28): only when it says something the total does not. A plain $40 job read
 * "$40.00" over "$40.00 budget", the same number twice.
 *
 * A2-C36 (audit 2026-10-29): a Repeats job's total is its FIRST visit only, so the line says "$40 a visit ·
 * 4 visits" and when the rest is charged (charge-recurring-visits, FUND_LEAD_DAYS = 3). Not "charged now": under
 * card_hold_at_post (on for everyone) a card is only held until the hire.
 * A2-C33: a crew job says how its budget splits, at the smallest frozen share (allocateCents, the server's
 * largest-remainder split), as the form's "~$30/Helpr" hint does.
 */
export function CheckoutBudgetLine({
  budgetNum, totalWithTax, hasGift, giftAppliedAmount, isUrgent, urgentFeeNum, onboardingFeeAmount, visitCount = 1, crewSize = 1,
  taxable = false, visitTotal, crewBonus = 0,
}: {
  /** JPO-27: the urgent bonus in dollars, which a crew shares like the price (0 when off). */
  crewBonus?: number;
  budgetNum: number;
  totalWithTax: number;
  hasGift: boolean;
  giftAppliedAmount: number;
  isUrgent: boolean;
  urgentFeeNum: number;
  onboardingFeeAmount: number;
  /** Visits in a Repeats series (1 for a one-off job). */
  visitCount?: number;
  /** Helprs on a crew job (1 for a one-Helpr job). */
  crewSize?: number;
  /** The category's labor carries Louisiana sales tax (hasTaxableLine): later visits are charged it too. */
  taxable?: boolean;
  /** JOB-506: one visit's total in dollars (budget, fee and tax). $300 and up is paid by hand, visit by visit. */
  visitTotal?: number;
}) {
  const { t: tr } = useLanguage();
  const series = visitCount > 1;
  const crew = crewSize > 1;
  // JPO-27: each Helpr's share is of the price AND the urgent bonus, split the way process-scheduled-payouts splits them
  // (each its own largest remainder). "$26.66 each" of an $80 job left out the $15 they also share.
  const shareOf = (dollars: number) => allocateCents(Math.round(dollars * 100), crewSize, crewSize - 1);
  const crewShare = crew ? (shareOf(budgetNum) + shareOf(crewBonus)) / 100 : 0;
  const crewLine = crew && budgetNum > 0 ? (
    <p className="text-ds-12 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
      {tr("postJob.co.crewEach", { n: crewSize, amount: formatPriceExact(crewShare) })}
    </p>
  ) : null;
  if (series && budgetNum > 0) {
    return (
      <>
        <p className="text-ds-12 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          <span className="font-semibold text-foreground">${formatPriceExact(budgetNum)}</span>
          {seriesVisitsSuffix(visitCount)}
          {/* JOB-107: the repeating job's lines in the reader's language too. */}
          {hasGift ? ` ${tr("postJob.co.seriesGift", { gift: formatPriceExact(giftAppliedAmount) })}` : ""}
        </p>
        <p className="text-ds-12 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {tr("postJob.co.seriesFirstVisit", { later: seriesLaterVisitsCharged(taxable, visitTotal ?? budgetNum) })}
        </p>
        {crewLine}
      </>
    );
  }
  if (!(budgetNum > 0 && (hasGift || Math.round(totalWithTax * 100) !== Math.round(budgetNum * 100)))) return crewLine;
  return (
    <>
    <p className="text-ds-12 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
      <span className="font-semibold text-foreground">${formatPriceExact(budgetNum)}</span>
      {/* Names what the total holds. F3 (owner 2026-10-14/15): there
          is no service fee or card-cost line, so "budget + fees"
          would name fees that are not there; only the urgent
          bonus and the one-time setup fee can sit on top. On a
          gift-funded post the number above is what's left after
          the gift, so name the gift instead. */}
      {/* JOB-107: in the reader's language. */}
      {hasGift
        ? ` ${tr("postJob.co.lineGift", { gift: formatPriceExact(giftAppliedAmount) })}`
        : ` ${tr("postJob.co.lineBudget")}${isUrgent && urgentFeeNum > 0 ? ` ${tr("postJob.co.plusUrgent")}` : ""}${onboardingFeeAmount > 0 ? ` ${tr("postJob.co.plusSetup")}` : ""}`}
    </p>
    {crewLine}
    </>
  );
}

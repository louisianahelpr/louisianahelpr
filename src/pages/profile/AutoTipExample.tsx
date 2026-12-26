import { centsLabel, tipQuoteForDollars } from "@/components/TipCostBreakdown";
import { formatPrice, formatPriceExact } from "@/lib/format";
import { wordInLang } from "@/lib/i18n/inLang";

/** What the picked auto-tip comes to on a $150 job, and what the tipper pays in total. */
export function AutoTipExample({ example, isPercent, cappedByMax, numericValue, uncapped, numericCap }: {
  example: number;
  isPercent: boolean;
  /** The member's own maximum held the percent tip down. */
  cappedByMax: boolean;
  numericValue: number;
  uncapped: number | null;
  numericCap: number | null;
}) {
  return (
    <div className="liquid-glass rounded-ds-md p-card">
      <p className="text-ds-13 font-sans text-foreground">
        {wordInLang("aut.ex.onA", "On a")} <span className="font-semibold">$150</span> {wordInLang("aut.ex.youTip", "job you'd tip")}{" "}
        <span className="font-semibold">${formatPrice(example)}</span>
        {/* JOB-402: resolve_auto_tip rounds a percent tip to whole dollars; say so (15% of $150 is $22.50). */}
        {isPercent && !cappedByMax ? ` ${wordInLang("aut.ex.rounded", "(rounded to the nearest dollar)")}` : ""}
        {cappedByMax ? (
          <>{wordInLang("aut.ex.held", ", {percent}% would be {full}, held to your {max} maximum.", { percent: numericValue, full: `$${formatPriceExact(uncapped!)}`, max: `$${formatPrice(numericCap!)}` })}</>
        ) : (
          "."
        )}
        {example > 0 && (
          <>
            {" "}{wordInLang("aut.ex.all", "Your Helpr receives all {amount}; you pay", { amount: `$${formatPriceExact(example)}` })}{" "}
            <span className="font-semibold">{centsLabel(tipQuoteForDollars(example).chargeCents)}</span> {wordInLang("aut.ex.total", "in total.")}
          </>
        )}
      </p>
    </div>
  );
}

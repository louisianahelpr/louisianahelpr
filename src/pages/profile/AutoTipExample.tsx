import { centsLabel, tipQuoteForDollars } from "@/components/TipCostBreakdown";
import { formatPrice, formatPriceExact } from "@/lib/format";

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
        On a <span className="font-semibold">$150</span> job you'd tip{" "}
        <span className="font-semibold">${formatPrice(example)}</span>
        {/* JOB-402: resolve_auto_tip rounds a percent tip to whole dollars; say so (15% of $150 is $22.50). */}
        {isPercent && !cappedByMax ? " (rounded to the nearest dollar)" : ""}
        {cappedByMax ? (
          <>, {numericValue}% would be ${formatPriceExact(uncapped!)}, held to your ${formatPrice(numericCap!)} maximum.</>
        ) : (
          "."
        )}
        {example > 0 && (
          <>
            {" "}Your Helpr receives all ${formatPriceExact(example)}; you pay{" "}
            <span className="font-semibold">{centsLabel(tipQuoteForDollars(example).chargeCents)}</span> in total.
          </>
        )}
      </p>
    </div>
  );
}

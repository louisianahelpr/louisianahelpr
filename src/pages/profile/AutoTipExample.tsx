import { centsLabel, tipQuoteForDollars } from "@/components/TipCostBreakdown";
import { formatPriceExact } from "@/lib/format";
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
        {/* PRO-15 (audit 12-27): the exact amount everywhere; "you'd tip $13 ... receives all $12.50" was one sentence. */}
        <span className="font-semibold">${formatPriceExact(example)}</span>
        {/* JOB-402: resolve_auto_tip rounds a percent tip to whole dollars; say so (15% of $150 is $22.50). */}
        {isPercent && !cappedByMax ? ` ${wordInLang("aut.ex.rounded", "(rounded to the nearest dollar)")}` : ""}
        {cappedByMax ? (
          <>{wordInLang("aut.ex.held", ", {percent}% would be {full}, held to your {max} maximum.", { percent: numericValue, full: `$${formatPriceExact(uncapped!)}`, max: `$${formatPriceExact(numericCap!)}` })}</>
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
      {/* PRO-16: auto-tip-charge gives up under TIP_MIN_CENTS ($3): 10% of any job under $25. A fixed tip is never under it. */}
      {isPercent && (
        <p className="mt-1.5 text-ds-13 font-sans text-muted-foreground" data-autotip-minimum="">
          {wordInLang("aut.ex.minimum", "Tips start at $3, so small jobs may not tip on their own.")}
        </p>
      )}
    </div>
  );
}

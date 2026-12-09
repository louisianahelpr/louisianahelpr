import { Info } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/**
 * How-reviews-work disclosure: a small popover with the one overall rating and
 * when reviews show (JOB-381: both sides review, and a review stays private
 * until both have, or for 14 days). No external page, no extra route.
 * FTU-0418: it shows in the empty state AND under the rating summary once a
 * member has reviews, so the explanation does not vanish after the first one.
 */
export function HowReviewsWork() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-0 gap-1.5 text-ds-11 font-sans font-semibold tracking-normal active:opacity-70 [&_svg]:size-3.5"
          style={{ color: "hsl(var(--bark))" }}
        >
          <Info /> {wordInLang("jh.r.how", "How reviews work")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        // Radix gives PopoverContent role="dialog", so without a name a
        // screen reader announces this disclosure as bare "dialog".
        aria-label={wordInLang("jh.r.how", "How reviews work")}
        className="w-[min(92vw,320px)] rounded-2xl border border-border/40 shadow-2xl bg-card p-4"
        align="center"
      >
        <p className="font-display font-bold leading-tight mb-2 text-ds-16" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}>
          {wordInLang("jh.r.howTitle", "After every job, both sides can leave one overall rating.")}
        </p>
        <ul className="space-y-1.5 font-sans text-ds-11 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          <li><span className="font-sans not-italic font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("jh.r.overall", "Overall")}</span> · {wordInLang("jh.r.overallHint", "a 1–5 star summary of the whole job")}</li>
        </ul>
        <p className="font-sans text-ds-11 mt-3 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wordInLang("jh.r.written", "Reviews stay private until you've both reviewed, or for 14 days. Then they show here and on your profile.")}
        </p>
      </PopoverContent>
    </Popover>
  );
}

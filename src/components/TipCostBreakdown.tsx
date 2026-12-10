// What a tip costs the poster, quoted from the SAME function the server charges
// with (`tipChargeBreakdown`, supabase/functions/_shared/tipFees.ts). The Helpr
// receives 100% of the tip; Stripe's card-processing fee is added on top.
// Every tip prompt (TipDialog, CompletionPrompts) shows this before the poster
// (through TipPicker + TipCostBreakdown below)
// is sent to pay. Stripe Checkout shows ONE line, the total ("Your tip for <name> (total)"), with the tip itself
// in its description (JOB-386; owner 2026-10-25: no fee line on Stripe's page).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { CurrencyInput } from "@/components/ui/currency-input";
import { wordInLang } from "@/lib/i18n/inLang";
import { formatPriceExact } from "@/lib/format";
import { tipChargeBreakdown, TIP_MAX_CENTS, TIP_MIN_CENTS, type TipChargeBreakdown } from "../../supabase/functions/_shared/tipFees";

/** The server's breakdown for a tip entered in dollars (rounded to whole cents, as create-payment does). */
export function tipQuoteForDollars(tipDollars: number): TipChargeBreakdown {
  return tipChargeBreakdown(Number.isFinite(tipDollars) ? Math.round(tipDollars * 100) : 0);
}

/** Cents as "$12.34" (always two decimals: this is a receipt line). */
export function centsLabel(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const MONEY = "hsl(var(--burnt-sienna))";

/**
 * A3-41 (audit 11-01): the tip button names what the poster is CHARGED ("Pay $18.85"), the "You pay" figure above it,
 * never the tip alone ("Tip $18.00"), which differed from Stripe's charge. The tip itself is in "<name> receives".
 */
export function tipPayLabel(tipDollars: number | undefined): string {
  if (tipDollars === undefined || !(tipDollars > 0)) return wordInLang("jdn.tipBtn", "Tip");
  const amount = centsLabel(tipQuoteForDollars(tipDollars).chargeCents);
  return wordInLang("jdn.tipPay", `Pay ${amount}`, { amount });
}

/**
 * Tip / card processing / you pay / <name> receives, for one amount (boards
 * 180 and 182: one card, rust amounts, "You pay" the big line).
 */
export function TipCostBreakdown({ tipDollars, receiverName, feeSplit = false }: {
  tipDollars: number;
  receiverName?: string;
  /**
   * F277 (owner 2026-11-11 morning pop-up): the job page's tip sheet (TipDialog) ONLY shows "Tip $14.25" and
   * "Service fee $0.73" above its "Pay $14.98" button. A scoped exception to rule #20 (membersSeeNoFeeWords
   * OWNER_1111_TIP_SHEET_FEE). Both numbers are this same `tipChargeBreakdown` the server charges with, so
   * tip + fee is the button's figure to the cent.
   */
  feeSplit?: boolean;
}) {
  const q = tipQuoteForDollars(tipDollars);
  if (q.tipCents <= 0) return null;
  const row = (label: string, cents: number, big = false) => (
    // A3-42: no divider over "You pay": since 10-25 it is the card's only row, so the hairline sat over nothing.
    <div className="flex items-baseline justify-between gap-4">
      <dt className={`font-sans ${big ? "font-bold text-ds-16" : "text-ds-14"}`} style={{ color: "hsl(var(--ink-deep))" }}>{label}</dt>
      <dd className={`tabular-nums font-sans font-bold ${big ? "text-ds-22" : "text-ds-14"}`} style={{ color: MONEY }}>{centsLabel(cents)}</dd>
    </div>
  );
  if (feeSplit) {
    return (
      <div className="rounded-ds-lg p-4" style={{ background: "hsl(var(--card))", boxShadow: "0 4px 18px rgba(32,30,26,0.06)" }}>
        <dl className="space-y-1" aria-label="Tip cost breakdown" data-tip-fee-split="">
          {row("Tip", q.tipCents)}
          {row("Service fee", q.feeCents)}
        </dl>
        <p className="font-sans text-ds-12 mt-2" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {receiverName ? receiverName.trim().split(/\s+/)[0] : "Your Helpr"} receives the whole tip.
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-ds-lg p-4" style={{ background: "hsl(var(--card))", boxShadow: "0 4px 18px rgba(32,30,26,0.06)" }}>
      <dl className="space-y-1" aria-label="Tip cost breakdown">
        {/* Owner 2026-10-25: the tipper sees only the total they pay, no card-fee line. */}
        {row("You pay", q.chargeCents, true)}
      </dl>
      <p className="font-sans text-ds-12 mt-2" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {receiverName ? receiverName.trim().split(/\s+/)[0] : "Your Helpr"} receives the whole {centsLabel(q.helperCents)} tip.
      </p>
      {/* F30 (audit 2026-10-28): "You pay $4.43" for a $4.00 tip left the 43¢ unexplained. Owner rule #20
          (2026-10-28, "Words only"): say a service fee is included, never its name of a rate or a number. */}
      {q.chargeCents > q.tipCents && (
        <p className="font-sans text-ds-12 mt-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-service-fee-words="">
          Includes a small Louisiana Helpr service fee.
        </p>
      )}
    </div>
  );
}

/** A typed amount outside create-payment's bounds (nothing typed yet is not "out"). */
function tipOutOfRange(cents: number | undefined): boolean {
  return cents !== undefined && cents > 0 && (cents < TIP_MIN_CENTS || cents > TIP_MAX_CENTS);
}
const TIP_MIN_LABEL = "$" + String(TIP_MIN_CENTS / 100);
const TIP_MAX_LABEL = "$" + (TIP_MAX_CENTS / 100).toLocaleString("en-US");

/**
 * The tip amount picker (board 180): 10 / 15 / 20% of the job price, or Other.
 * Percent presets need a price they can be a percent OF, and every one of them
 * inside create-payment's bounds; otherwise (no price yet, a small job whose
 * 10% is under the minimum) the row falls back to whole-dollar presets, so no
 * button ever offers an amount the server would refuse. Amounts are whole
 * cents (the server's own `Math.round(amount * 100)`).
 */
export function TipPicker({ jobPriceDollars, valueDollars, onChange }: {
  /** The price this Helpr's share of the job was (budget, or budget / crew size). */
  jobPriceDollars: number | null;
  valueDollars: number | undefined;
  onChange: (dollars: number | undefined) => void;
}) {
  const inBounds = (cents: number) => cents >= TIP_MIN_CENTS && cents <= TIP_MAX_CENTS;
  const pct = jobPriceDollars && jobPriceDollars > 0
    ? [10, 15, 20].map((p) => ({ label: `${p}%`, cents: Math.round(jobPriceDollars * p) }))
    : [];
  // FTU-0436: a small job (price known, under $30) gets $3 / $5 / $10, never a preset bigger than the job;
  // $5 / $10 / $20 only when there is no price to go by (delivery tips).
  const dollarPresets = jobPriceDollars && jobPriceDollars > 0 && jobPriceDollars < 30 ? [3, 5, 10] : [5, 10, 20];
  const presets = pct.length > 0 && pct.every((x) => inBounds(x.cents))
    ? pct
    : dollarPresets.map((d) => ({ label: `$${d}`, cents: d * 100 }));
  const valueCents = valueDollars === undefined ? undefined : Math.round(valueDollars * 100);
  const presetHit = presets.find((x) => x.cents === valueCents);
  const [other, setOther] = useState(valueCents !== undefined && !presetHit);
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Tip amount" className="grid grid-cols-4 gap-2">
        {presets.map((x) => {
          const on = !other && valueCents === x.cents;
          return (
            <button
              key={x.label}
              type="button"
              aria-pressed={on}
              onClick={() => { setOther(false); onChange(x.cents / 100); }}
              className={`min-h-14 rounded-full px-1 py-2 font-sans transition-all active:scale-[0.97] ${on ? "btn-grad-primary" : ""}`}
              style={on ? { color: "hsl(var(--parchment))" } : { background: "hsl(var(--card))", color: "hsl(var(--ink-deep))", border: "1px solid hsl(var(--olivewood) / 0.22)" }}
            >
              <span className="block font-bold text-ds-15">{x.label}</span>
              {x.label.endsWith("%") && <span className="block text-ds-11 tabular-nums">{centsLabel(x.cents)}</span>}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={other}
          onClick={() => { setOther(true); onChange(undefined); }}
          className={`min-h-14 rounded-full px-1 py-2 font-sans font-bold text-ds-15 transition-all active:scale-[0.97] ${other ? "btn-grad-primary" : ""}`}
          style={other ? { color: "hsl(var(--parchment))" } : { background: "hsl(var(--card))", color: "hsl(var(--ink-deep))", border: "1px solid hsl(var(--olivewood) / 0.22)" }}
        >
          Other
        </button>
      </div>
      {other && (
        // JOB-387: validate, never clamp. A `min` here made CurrencyInput turn a typed $2 into $3.00 on blur, so
        // "Pay $2.34" charged $3.40. The Pay button stays off until the amount is in range, and the line under the
        // field says the limit (sienna once a typed amount is outside it).
        <div className="space-y-1.5">
          <label htmlFor="tip-other-amount" className="block font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
            {wordInLang("jdn.yourTip", "Your tip")}
          </label>
          <CurrencyInput
            id="tip-other-amount"
            className="text-ds-17 font-semibold"
            value={valueDollars}
            onChange={onChange}
            aria-describedby="tip-other-limit"
          />
          <p
            id="tip-other-limit"
            data-tip-limit={tipOutOfRange(valueCents) ? "out" : "ok"}
            className="font-sans text-ds-12"
            style={{ color: tipOutOfRange(valueCents) ? "hsl(var(--sienna))" : "hsl(var(--olivewood) / 0.8)" }}
          >
            {valueCents !== undefined && valueCents > TIP_MAX_CENTS
              ? wordInLang("jdn.tipMax", `Tips go up to ${TIP_MAX_LABEL}.`, { max: TIP_MAX_LABEL })
              : wordInLang("jdn.tipMin", `Tips start at ${TIP_MIN_LABEL}.`, { min: TIP_MIN_LABEL })}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The job a tip is for: its title and the price ONE Helpr's share was (the
 * budget, or budget / crew size on a crew job, where a tip goes to one member).
 * The base the percent presets are a percent of; null while loading.
 */
export function useTipJob(jobId: string): { title: string; shareDollars: number; helperId: string | null } | null {
  const { data } = useQuery({
    queryKey: ["tip-job", jobId],
    queryFn: async () =>
      unwrap(
        await supabase.from("jobs").select("title, budget, is_group_job, helpers_needed, helper_id").eq("id", jobId).maybeSingle(),
      ) as { title: string; budget: number | null; is_group_job: boolean | null; helpers_needed: number | null; helper_id: string | null } | null,
    staleTime: 60_000,
  });
  if (!data || data.budget == null) return null;
  const crew = data.is_group_job && (data.helpers_needed ?? 0) > 1 ? data.helpers_needed! : 1;
  return { title: data.title, shareDollars: Number(data.budget) / crew, helperId: data.helper_id ?? null };
}

/**
 * JOB-388: the line above the tip pills. It used to read "Optional. Lawn mowing · $80", and the job price sat right
 * over the amounts like a suggested tip. Now it names the job price as the job's, and says tips are final (Q781,
 * owner 2026-09-27: nothing refunds a tip, even a later dispute). Both tip sheets (TipDialog, CompletionPrompts) use it.
 */
export function tipForJobLine(tipJob: { title: string; shareDollars: number } | null): string {
  if (!tipJob) return wordInLang("jp.tipOptionalFinal", "Tips are optional and final.");
  const price = formatPriceExact(tipJob.shareDollars);
  return wordInLang("jp.tipForJob", `For "${tipJob.title}" ($${price} job). Tips are optional and final.`, { title: tipJob.title, price });
}

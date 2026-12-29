import { wordInLang } from "@/lib/i18n/inLang";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ReactNode } from "react";
import { DollarSign, Zap, Gift, Minus, Plus } from "lucide-react";
import { SectionCard } from "@/components/postjob/SectionCard";
import { BudgetUnitLine } from "@/components/postjob/BudgetUnitLine";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { formatPriceExact } from "@/lib/format";
import "@/lib/i18n/enPostJob";
import "@/lib/i18n/enPostJobMore";
import { useLanguage } from "@/lib/i18n/language";
import { MIN_JOB_BUDGET_DOLLARS, MAX_JOB_BUDGET_DOLLARS, MAX_URGENT_FEE_DOLLARS, URGENT_FEE_FLOOR_DOLLARS, formatDollarsWhole } from "@/lib/moneyLimits";

const URGENT_FEE_AMOUNTS = ["5", "10", "15", "20"] as const;
const URGENT_FEE_OPTIONS: readonly SegmentedOption<string>[] = URGENT_FEE_AMOUNTS.map((amt) => ({ value: amt, label: `$${amt}` }));

/**
 * PRICING_MODE_REMOVED — 2026-08-19.
 *
 * There is only one way to price a job now: the poster sets the budget.
 *
 * "Accept bids" is gone. In production it had been used exactly ZERO times —
 * no application ever carried a `proposed_price`, no counter-offer was ever
 * sent, no negotiation ever left the 'open' state, and the only four jobs
 * with `pricing_mode = 'accept_bids'` were seeded demo rows. It also carried
 * a live money bug: a bid job still went straight to escrow at post time and
 * charged the hidden fixed-price `budget`, which had nothing to do with the
 * bid ceiling on screen (ceiling $200, charge $95). Fixing that meant
 * choosing a payment model for a feature nobody had used. Deleting it was
 * cheaper and made escrow coherent: one price, agreed up front, held safely.
 *
 * "Smart price" was retired earlier and folded into the suggestion chip.
 *
 * The bid columns (`applications.proposed_price` / `counter_price` /
 * `negotiation_status` / `proposed_rate` and `jobs.bid_ceiling` /
 * `bid_deadline` / `bids_sealed`), the counter-offer RPCs and the
 * `trg_enforce_bid_price_lock` trigger were all dropped on 2026-08-27.
 * `jobs.pricing_mode` survives — its CHECK now allows only 'set_price', and
 * the `open_jobs_browse` view still projects it.
 */

/** The − / + step on the price screen (board 3). */
const BUDGET_STEP = 5;

interface BudgetSectionProps {
  /** 1-based chapter number for the section header. */
  stepNumber: number;
  budget: string;
  setBudget: (v: string) => void;
  isUrgent: boolean;
  setIsUrgent: (v: boolean) => void;
  urgentFee: string;
  setUrgentFee: (v: string) => void;
  customUrgentFee: boolean;
  setCustomUrgentFee: (v: boolean) => void;
  budgetComplete: boolean;
  /**
   * Value of the gift card funding this post, in dollars, or 0.
   *
   * Shown as a note beside the budget field — NOT prefilled into it. The gift
   * is money off a job the poster prices themselves ("deducted off the amount
   * they choose to spend"), so seeding the field with the gift's value would
   * quietly argue a poster who wants a $120 job down to exactly $75. The note
   * carries the reassurance the gift survived the trip; the field stays
   * theirs.
   */
  giftAmount?: number;
  /** JOB-066: the fair-price hint (FormStep's PriceGuidanceCard / SellForMePriceSuggestion), right under the price it helps set. */
  guidance?: ReactNode;
  /** JOB-060: a Repeats job's price is per visit; visitCount is the schedule's visits (recurringVisitDates). */
  isRecurring?: boolean;
  visitCount?: number;
  /** JOB-060: a crew job's price is for the whole crew, split helpersNeeded ways. */
  isGroupJob?: boolean;
  helpersNeeded?: number;
  /** FTU-0283 / FTU-1712: the job is for today ("Need it today"), so the bonus row says why it helps. */
  sameDay?: boolean;
  /** The work carries sales tax, so a repeating job's total says so (MOQ-13). */
  taxed?: boolean;
}


export function BudgetSection({
  stepNumber,
  budget,
  setBudget,
  isUrgent,
  setIsUrgent,
  urgentFee,
  setUrgentFee,
  customUrgentFee,
  setCustomUrgentFee,
  budgetComplete,
  giftAmount = 0,
  guidance,
  isRecurring = false,
  visitCount = 0,
  isGroupJob = false,
  helpersNeeded = 0,
  sameDay = false,
  taxed = false,
}: BudgetSectionProps) {
  // Design audit r2 #32: the price step's lines in the member's language (CARD_HOLD_COPY, the money promise shared with
  // the edge functions, stays as written).
  const { t: tr } = useLanguage();
  const budgetNum = parseFloat(budget) || 0;

  // Below the posting minimum. Owner, 2026-10-01: typed $5.00 and the button
  // stayed "Set a budget to continue" with nothing saying why — budgetComplete
  // needs MIN_JOB_BUDGET_DOLLARS and no line on the form named it. Said here,
  // in place of the lowball hint (a budget that cannot be posted at all is the
  // stronger message, and two amber boxes would say the same thing twice).
  // F302 (audit 11-10): a typed 0 (or anything under the minimum) says so too; it only greyed the button.
  const underBudgetMin = budget.trim() !== "" && budgetNum < MIN_JOB_BUDGET_DOLLARS;

  // Urgent bonus has a hard floor. Surface it inline (same pattern as the
  // lowball warning) the moment a user types a sub-floor amount, so the rule
  // isn't a silent submit-time rejection.
  //
  // The number comes from moneyLimits, not from here. That module's own header
  // says every screen naming one of these figures MUST import it — "that is how
  // the '$5 min' vs '$10 min' drift happened". useJobSubmit obeyed it; this
  // file, the FORM the poster actually reads, hand-typed the floor. If the form
  // and the validator ever disagree, the user is shown a minimum the submit
  // path then rejects.
  const overBudgetCap = (parseFloat(budget) || 0) > MAX_JOB_BUDGET_DOLLARS;
  const urgentFeeNum = parseFloat(urgentFee) || 0;
  // JPO-06: an amount that is not one of the four (a draft, a repost: $37) IS "Other", with the number in its box. It
  // showed the bonus switched on with nothing picked and no amount anywhere but the button at the bottom.
  const presetFee = (URGENT_FEE_AMOUNTS as readonly string[]).includes(urgentFee);
  const otherUrgentFee = isUrgent && (customUrgentFee || (urgentFee.trim() !== "" && !presetFee));
  const showUrgentMinWarning =
    isUrgent && urgentFee.trim() !== "" && urgentFeeNum < URGENT_FEE_FLOOR_DOLLARS;
  // The bonus cap ($250, Q210(c)) is the shared constant create-payment and the
  // jobs_urgent_fee_ceiling CHECK use; said here before submit refuses it.
  const showUrgentMaxWarning = isUrgent && urgentFeeNum > MAX_URGENT_FEE_DOLLARS;

  return (
    <SectionCard
      stepNumber={stepNumber}
      title={wordInLang("postJob.sec.budget", "Budget")}
      icon={DollarSign}
      complete={budgetComplete}
    >
      {/* No pricing-mode picker. There used to be two cards here, "Set my
          price" and "Accept bids"; bidding is gone (see the note on
          `PRICING_MODE_REMOVED` below) and "Smart price" was folded into the
          suggestion chip before that. A picker offering one option is not a
          choice — it is a step. The poster names a price, which is what all
          but a handful of seeded rows ever did anyway. */}
      {(
        <div className="space-y-3">
          {/* Board 3: the price as the screen's big number (rust = money),
              with − / + in $5 steps inside the real limits. The field below
              stays the exact input (cents, typing); both are one value. */}
          <div className="flex items-center justify-center gap-5 py-2">
            <Button
              variant="outline"
              size="iconMd"
              type="button"
              aria-label={tr("postJob.f.budgetLower")}
              disabled={budgetNum <= MIN_JOB_BUDGET_DOLLARS}
              onClick={() => setBudget(String(Math.max(MIN_JOB_BUDGET_DOLLARS, Math.min(MAX_JOB_BUDGET_DOLLARS, Math.ceil(budgetNum / BUDGET_STEP) * BUDGET_STEP - BUDGET_STEP))))}
            >
              <Minus className="h-5 w-5" aria-hidden />
            </Button>
            {/* ONE budget control (audit 11-01 JA-43): the big number IS the field. It used to be a read-out
                here plus a "Budget * $0.00" field under it for the same value. CurrencyInput stores a number;
                the form keeps `budget` as a string (drafts, validation), converted at this boundary only. */}
            <CurrencyInput
              id="budget"
              hero
              value={budget === "" ? undefined : Number.parseFloat(budget) || undefined}
              // F302: a minus sign is dropped as it is typed (a price is never negative).
              onChange={(next) => setBudget(next === undefined ? "" : Math.abs(next).toString())}
              required
              aria-label={tr("postJob.f.budgetAria")}
              enterKeyHint="done"
            />
            <Button
              variant="outline"
              size="iconMd"
              type="button"
              aria-label={tr("postJob.f.budgetRaise")}
              disabled={budgetNum >= MAX_JOB_BUDGET_DOLLARS}
              onClick={() => setBudget(String(budgetNum < MIN_JOB_BUDGET_DOLLARS ? MIN_JOB_BUDGET_DOLLARS : Math.min(MAX_JOB_BUDGET_DOLLARS, Math.floor(budgetNum / BUDGET_STEP) * BUDGET_STEP + BUDGET_STEP)))}
            >
              <Plus className="h-5 w-5" aria-hidden />
            </Button>
          </div>
          {/* JOB-060: what the number buys, right under it (per visit, the whole crew, or the whole job). */}
          <BudgetUnitLine budget={budgetNum} isRecurring={isRecurring} visitCount={visitCount} isGroupJob={isGroupJob} helpersNeeded={helpersNeeded} taxed={taxed} />
          {/* Gift note — the answer to "where did my gift card go?".
              Deliberately phrased as a DEDUCTION off whatever they choose,
              not as a budget suggestion: the field above stays the poster's
              number, and the subtraction is shown for real at checkout. */}
          {giftAmount > 0 && (
            <p
              className="flex items-start gap-1.5 text-ds-12 leading-snug"
              style={{ color: "hsl(var(--success-ink))" }}
            >
              <Gift className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden />
              <span>
                {tr("postJob.f.giftPre")}{" "}
                <span className="font-semibold">${formatPriceExact(giftAmount)}</span>
                {tr("postJob.f.giftPost")}
              </span>
            </p>
          )}

          {/* The category comps line used to live here — "Most Yard Work jobs
              in Louisiana go for $30–$100" — directly above a "Suggested:
              $30–$100 for Yard Work jobs" callout further down. Two sentences,
              same numbers, same category, ~80px apart. Kept the callout (it
              has the lightbulb affordance and sits with the preset pills) and
              removed this one. */}

          {underBudgetMin && (
            <div
              className="flex items-center gap-2 rounded-ds-md px-3 py-2 border"
              style={{
                background: "hsl(var(--amber-tint) / 0.10)",
                borderColor: "hsl(var(--amber-tint) / 0.30)",
              }}
              role="status"
            >
              <p className="text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
                {tr("postJob.f.budgetMin", { min: formatDollarsWhole(MIN_JOB_BUDGET_DOLLARS) })}
              </p>
              {/* Board 171: offer the fix, not only the rule. */}
              <button
                type="button"
                onClick={() => setBudget(String(MIN_JOB_BUDGET_DOLLARS))}
                className="ml-auto shrink-0 rounded-full border border-input bg-transparent px-3 py-1.5 text-ds-12 font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tr("postJob.f.budgetSetTo", { min: formatDollarsWhole(MIN_JOB_BUDGET_DOLLARS) })}
              </button>
            </div>
          )}


          {/* No lowball warning, suggested range or preset prices (owner,
              2026-10-08: "remove the suggested prices from post a job ... also
              remove jobs under rarely get applications"). The poster sets the
              price; the minimum and the cap below are the only rules. */}
          {/* Price cap (Q202, $1,000 since 2026-09-23). Said the moment the
              typed budget passes it, not only as a submit-time toast. The
              number is the shared constant the server and the DB CHECK use. */}
          {overBudgetCap && (
            <div
              className="flex items-center gap-2 rounded-ds-md px-3 py-2 border"
              style={{
                background: "hsl(var(--amber-tint) / 0.10)",
                borderColor: "hsl(var(--amber-tint) / 0.30)",
              }}
              role="status"
            >
              <p className="text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
                {tr("postJob.f.budgetCap", { max: formatDollarsWhole(MAX_JOB_BUDGET_DOLLARS) })}
              </p>
            </div>
          )}

          {/* JOB-066: the hint sits with the number, before the paid urgent add-on. */}
          {guidance}

        </div>
      )}


      {/* Urgent Job — shown for all modes */}
      {/* Same surface as every other block on this form when it is OFF, and
          an accent wash when it is ON — the toggle's state is the only thing
          that should change its appearance. It used to sit in a bare
          hairline-bordered box that matched nothing else on the page (owner:
          "polish and fill space better"). */}
      <div
        className="rounded-ds-lg p-4 space-y-3 transition-colors"
        style={
          isUrgent
            ? {
                background: "hsl(var(--accent) / 0.07)",
                border: "1px solid hsl(var(--accent) / 0.45)",
              }
            : {
                background: "hsl(var(--parchment) / 0.5)",
                border: "1px solid hsl(var(--olivewood) / 0.12)",
              }
        }
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-accent" />
            {/* mb-0: <Label> bakes in `mb-2 block` for stacked form fields, which
                in a centred row makes the label box 8px taller at the bottom and
                pushes the text 4px ABOVE the switch's centre line. The W-9 row in
                pages/post-job/FormStep.tsx sidesteps this by using a plain <p>; we
                keep the real <Label> for the htmlFor association and drop the margin. */}
            <Label htmlFor="urgent" className="mb-0 cursor-pointer">{tr("postJob.f.urgentToggle")}</Label>
          </div>
          <Switch id="urgent" checked={isUrgent} onCheckedChange={setIsUrgent} />
        </div>
        {/* FTU-0283 / FTU-1712 (audit 12-03): "Mark as urgent" read like a second "Need it today". It is a bonus, so it
            says so, and on a same-day job it says why it helps (never switched on for them: it is money). */}
        {sameDay && !isUrgent && (
          <p className="text-ds-11 text-muted-foreground" data-testid="urgent-same-day-hint">{tr("postJob.f.urgentSameDay")}</p>
        )}
        {isUrgent && (
          <div className="space-y-3">
            <p className="text-ds-11 text-muted-foreground">
              {/* JPO-27: a crew's bonus is split between its Helprs (process-scheduled-payouts), so no one gets it whole. */}
              {isGroupJob ? tr("pjm.urgent.crewHelp") : tr("postJob.f.urgentHelp")}
            </p>
            <Label className="text-ds-11">{tr("postJob.f.urgentBonusRange", { min: formatDollarsWhole(URGENT_FEE_FLOOR_DOLLARS), max: formatDollarsWhole(MAX_URGENT_FEE_DOLLARS) })}</Label>
            {/* Q2709: the four amounts + Custom are one pick-one set, so they are the shared switch. Audit 11-21 (L25): in the
                solid olive tone, like "Set a price" and "One-time" on the same screen (it was the white "quiet" pill). */}
            <SegmentedControl
              ariaLabel={tr("postJob.f.urgentBonus")}
              options={[...URGENT_FEE_OPTIONS, { value: "custom", label: tr("pjm.urgent.other") }]}
              value={otherUrgentFee ? "custom" : presetFee ? urgentFee : null}
              onChange={(v) => {
                if (v === "custom") { setCustomUrgentFee(true); setUrgentFee(""); }
                else { setUrgentFee(v); setCustomUrgentFee(false); }
              }}
            />
            {otherUrgentFee && (
              <div className="flex items-center gap-2 mt-1">
                <Label htmlFor="custom-urgent-fee" className="text-ds-11 font-sans text-muted-foreground shrink-0">
                  {tr("postJob.f.customBonus")}
                </Label>
                <Input
                  id="custom-urgent-fee"
                  type="number"
                  inputMode="decimal"
                  min="5"
                  max={MAX_URGENT_FEE_DOLLARS}
                  step="1"
                  value={urgentFee}
                  onChange={(e) => { setCustomUrgentFee(true); setUrgentFee(e.target.value); }}
                  className="w-32"
                  aria-label={tr("postJob.f.customBonusAria")}
                />
              </div>
            )}
            {showUrgentMinWarning && (
              <div
                className="flex items-center gap-2 rounded-ds-md px-3 py-2 border"
                style={{
                  background: "hsl(var(--amber-tint) / 0.10)",
                  borderColor: "hsl(var(--amber-tint) / 0.30)",
                }}
              >
                <p className="text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
                  {tr("postJob.f.urgentMinWarn")}
                </p>
              </div>
            )}
            {showUrgentMaxWarning && (
              <div
                className="flex items-center gap-2 rounded-ds-md px-3 py-2 border"
                style={{
                  background: "hsl(var(--amber-tint) / 0.10)",
                  borderColor: "hsl(var(--amber-tint) / 0.30)",
                }}
                role="status"
              >
                <p className="text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
                  {tr("pjm.urgent.max", { max: formatDollarsWhole(MAX_URGENT_FEE_DOLLARS) })}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );
}

import { Button } from "@/components/ui/button";
import { payNextInLang } from "@/lib/walletsLive";
import { useAgeGate } from "@/hooks/useAgeGate";
import { AgeGateNote } from "@/components/AgeGateNote";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Zap, CreditCard, CheckCircle2, ShieldCheck, Loader2, Gift } from "lucide-react";
import type { HelprActivity } from "@/hooks/useHelprActivity";
// formatPriceExact, not formatPrice: this card SHOWS THE ARITHMETIC, which
// is exactly the case format.ts documents the exact variant for. With
// whole-dollar rounding a $50 + $6.50 + $6.50 breakdown rendered as
// 50 + 7 + 7 against a printed total of 63 — the poster can see it not add
// up, on the screen where they decide whether to trust us with a card.
import { formatPriceExact } from "@/lib/format";
import { CheckoutPlainYouPay } from "@/components/postjob/CheckoutPlainYouPay";
import { CheckoutSummaryRow } from "./CheckoutSummaryRow";
import { CheckoutBudgetLine } from "./CheckoutBudgetLine";
import { recurringVisitDates } from "@/lib/recurringSchedule";
import { hasTaxableLine } from "@/lib/salesTax";
import { taxedWork } from "./taxedWorkLabel";
import { wordInLang } from "@/lib/i18n/inLang";
import { useStripeSalesTax } from "@/hooks/useStripeSalesTax";
import { CheckoutGlanceCard } from "./CheckoutGlanceCard";
import { HelprActivityNote } from "./HelprActivityNote";
import { QuoteAskButton } from "@/components/quotes/QuoteAskButton";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";

interface CheckoutStepProps {
  title: string;
  description: string;
  categoryLabel: string;
  /** Raw category KEY (e.g. "assembly") — drives LA sales-tax classification.
   *  `categoryLabel` is the display string and can't be matched against the
   *  taxable-category list. */
  category: string;
  /** The poster's taxed-kind answer (jobs.tax_kind, Q2083, owner Option 1); null = neither. */
  taxKind?: string | null;
  imagePreviews: string[];
  /** The picked scope video's blob: preview (A2-B6), or null. */
  scopeVideoUrl?: string | null;
  streetAddress: string;
  city: string;
  addrState: string;
  zipCode: string;
  dateNeeded: string;
  /** Q2408 "Any time this week": the window's last day (null for one day). The When row prints the window as every card does ("Any day Nov 5-11"); a Repeats job keeps its first visit. */
  dateWindowEnd?: string | null;
  startTime: string;
  estimatedHours: string;
  isFlexibleSchedule: boolean;
  specialRequirements: string;
  isRecurring: boolean;
  /** A crew job and its size (A2-C33: the Total row says how the budget splits). */
  isGroupJob?: boolean;
  helpersNeeded?: number;
  recurrenceInterval: string;
  recurrenceEndDate: string;
  recurrenceDays: number[];
  recurrenceWeeks: number;
  isUrgent: boolean;
  urgentFeeNum: number;
  budgetNum: number;
  /** Parish-scoped helpr-activity signal, or null when not meaningful. */
  helprActivity: HelprActivity | null;
  customerFeeAmount: number;
  /** Q362: card fee on the urgent bonus, paid on top so the Helpr gets all of it (dollars). */
  urgentCardFeeAmount?: number;
  /** One-time account-setup fee, in dollars — 0 once the poster has paid it. */
  onboardingFeeAmount: number;
  totalCharge: number;
  /* ── gift card ───────────────────────────────────────────────
     A gift-funded post is priced by `redeem_gift_card` + create-payment's
     gift card branch, NOT by the tier/fee/tax path the rest of this card assumes:
     the gift covers `budget + urgent_fee`, the service fee and the one-time
     setup fee are waived, and no sales tax is charged. `totalCharge` already
     arrives correct for that path (useJobDerived); these props let the
     breakdown SHOW the arithmetic behind it instead of printing a total the
     lines above don't add up to. */
  /** True when a usable gift is being applied to this post. */
  hasGift?: boolean;
  /** Dollars of the gift actually consumed by this job. */
  giftAppliedAmount?: number;
  /** Face value of the gift — larger than applied when it outruns the job. */
  giftCreditAmount?: number;
  /** A gift id is in the URL but hasn't resolved yet. */
  giftLoading?: boolean;
  /** A gift id was supplied that the server would refuse. */
  giftUnavailable?: boolean;
  confirmed: boolean;
  setConfirmed: (v: boolean) => void;
  /** Opt-in to saving the card for off-session future use (Stripe `setup_future_usage`). */
  saveCardForFuture?: boolean;
  setSaveCardForFuture?: (v: boolean) => void;
  /** card_hold_at_post is on (Q2399): the hold checkout keeps the card off-session anyway (cardHoldPlan.ts), so the
   *  save row says that and offers only "next time" (fix queue 12-03 JOB-100). */
  cardHoldOn?: boolean;
  saving: boolean;
  uploading: boolean;
  uploadProgress?: { done: number; total: number } | null;
  onSubmit: () => void;
  /** A2-C32: Review opened from Get quotes: the glance rows only (no price yet), then "Ask for quotes". */
  quoteAsk?: { sending: boolean; onAsk: () => void };
  /** Preferred helper stub — shown as a "Send to [name] first?" shortcut
   *  when the poster has a trusted repeat helper set on their profile. */
  /** Whether the "send to preferred helper first" checkbox is checked. */
  /** Callback when the checkbox changes. */
}

export function CheckoutStep({
  title,
  description,
  categoryLabel,
  category,
  taxKind = null,
  imagePreviews,
  scopeVideoUrl,
  streetAddress,
  city,
  addrState,
  zipCode,
  dateNeeded,
  dateWindowEnd = null,
  startTime,
  estimatedHours,
  isFlexibleSchedule,
  specialRequirements,
  isRecurring,
  isGroupJob = false,
  helpersNeeded = 1,
  recurrenceEndDate,
  recurrenceDays,
  recurrenceWeeks,
  isUrgent,
  urgentFeeNum,
  budgetNum,
  helprActivity,
  customerFeeAmount,
  urgentCardFeeAmount = 0,
  onboardingFeeAmount,
  totalCharge,
  hasGift = false,
  giftAppliedAmount = 0,
  giftCreditAmount = 0,
  giftLoading = false,
  giftUnavailable = false,
  confirmed,
  setConfirmed,
  saveCardForFuture,
  setSaveCardForFuture,
  cardHoldOn = false,
  saving,
  uploading,
  uploadProgress,
  onSubmit,
  quoteAsk,
}: CheckoutStepProps) {
  const { t: tr } = useLanguage();
  const holdSave = cardHoldOn && !isRecurring;
  // Q1586(c): a saved birthday under 18 greys the post button out (the server
  // refuses the jobs insert too).
  const { underAge } = useAgeGate();
  // The tax STRIPE WILL CHARGE, asked of Stripe rather than recomputed here.
  //
  // This used to read a rate out of our own `parish_tax_rates` and multiply it
  // locally — a second implementation of a number create-payment already gets
  // from `automatic_tax`. They diverged: two parishes were spelled "De Soto"
  // and "La Salle" in that table against "DeSoto" and "LaSalle" in the ZIP
  // table, the exact-match lookup missed, and the miss read as a rate of ZERO —
  // so seven ZIP codes were quoted $0 on a charge Stripe taxed at 10%.
  // (owner: "show Stripe's number, delete the table")
  // The poster's service fee on a taxable job is taxed with it (tax memo,
  // owner 2026-10-18); 0 on the flat model, so nothing changes there.
  const taxableLine = hasTaxableLine(category, taxKind);
  const taxed = taxedWork(category, categoryLabel, taxKind);
  // JOB-094 (audit 12-03): create-payment's figureJobSiteTax taxes the urgent bonus as its own line with the
  // labor's code (Q1843), so the quote asks for it too (its own line, so Stripe rounds it the same way).
  const taxedUrgent = isUrgent && urgentFeeNum > 0 ? urgentFeeNum : 0;
  const taxedFee = taxableLine ? customerFeeAmount : 0;
  const taxedAmount = budgetNum + taxedUrgent + taxedFee;
  const { salesTax, loading: taxLoading, jurisdiction } = useStripeSalesTax(budgetNum, category, zipCode, taxKind, taxedUrgent, taxedFee);
  // J3: the tax note names what is taxed, from the SAME taxedAmount the quote is asked for.
  // JOB-094: the note and what it names are dictionary words, so a Spanish reader gets them in Spanish.
  const taxedWhat = tr(taxedUrgent > 0
    ? (taxedFee > 0 ? "postJob.tax.whatUrgentFee" : "postJob.tax.whatUrgent")
    : (taxableLine && customerFeeAmount > 0 ? "postJob.tax.whatFee" : "postJob.tax.whatBudget"), { amount: formatPriceExact(taxedAmount) });
  const taxedSubject = tr(taxed.byCategory ? "postJob.tax.subjectCategory" : "postJob.tax.subjectJob");
  const taxedWorkWords = wordInLang(taxed.kind === null ? `jc.${category}` : `postJob.tax.kind.${taxed.kind}`, taxed.work);
  // Sales tax, resolved ONCE. Both the summary card at the top of the screen
  // and the payment breakdown at the bottom read this — the two used to be
  // computed independently (summary showed `totalCharge`, breakdown added an
  // invented 9-11%), which is exactly why the screen showed two different
  // answers to "what will you charge me".
  //   0    → exempt category: tax is a known zero, the total is exact.
  //   null → taxable category whose parish rate isn't resolved yet.
  const seriesDates = isRecurring ? recurringVisitDates(dateNeeded, recurrenceDays, recurrenceWeeks) : [];
  // What the post saves (jobSubmitHelpers): a series starts on its FIRST VISIT
  // (not the typed start) and ends on its last, so "When"/"Repeats" show those.
  const whenDate = seriesDates[0] ?? dateNeeded;
  const seriesEndDate = seriesDates[seriesDates.length - 1] ?? recurrenceEndDate;
  // JOB-093 (audit 12-03): a gift-funded TAXABLE job is taxed on its full price (Q1728, owner 11-03 "charge the
  // tax on the card"): create-payment figures the job-site tax and puts it on the card, as a tax-only checkout when
  // the gift covers the job (redeem_gift_card 'tax_due') or as a "Sales tax" line on the shortfall. So the tax is
  // added on the gift path too; an untaxed gift job still pays exactly the shortfall (its salesTax is a known 0).
  const totalWithTax = totalCharge + (salesTax ?? 0);
  // JA-45: a plain job (nothing added or taken off) shows its Total alone; any fee, bonus, gift or tax line brings the budget row back.
  const budgetRowShown = hasGift || Math.round(totalWithTax * 100) !== Math.round(budgetNum * 100) || (taxableLine && salesTax === null);
  // `giftCoversEverything` is the $0 case: nothing left to collect. The CTA
  // and the total both change wording for it, because "Continue to payment"
  // in front of a $0.00 total is the screen contradicting itself.
  // JOB-093: a taxable job's tax still goes on a card, so the gift covers everything only when no tax is due
  // (an untaxed job, or a known $0). An unknown tax on a taxable job is not "nothing to pay".
  const giftCoversEverything = hasGift && totalCharge <= 0 && !(taxableLine && salesTax !== 0);
  // redeem_gift_card refuses a tax-only card payment under Stripe's $0.50 minimum (P0001), so say it here and hold
  // the button, rather than after the tap.
  const giftTaxTooSmall = hasGift && totalCharge <= 0 && taxableLine && salesTax !== null && salesTax > 0 && salesTax < 0.5;
  const giftTaxOnly = hasGift && totalCharge <= 0 && taxableLine && !giftCoversEverything;
  // F304 (owner 2026-11-11): a plain job's card is "You pay" + the hold line (CheckoutPlainYouPay), no heading.
  const plainYouPay = !hasGift && !taxableLine && !budgetRowShown;
  return (
    <>
      {/* No "Review your job before paying" line or step rail (owner): the
          screen is already titled "Order summary". */}

      <CheckoutGlanceCard {...{ title, category, categoryLabel, description, streetAddress, city, addrState, zipCode, dateNeeded, dateWindowEnd,
        startTime, isFlexibleSchedule, estimatedHours, isRecurring, whenDate, recurrenceDays, seriesEndDate, imagePreviews,
        scopeVideoUrl, specialRequirements }} visitCount={seriesDates.length} />

      <HelprActivityNote activity={helprActivity} />

      {quoteAsk ? <QuoteAskButton {...quoteAsk} underAge={underAge} /> : <>
      <div className="rounded-2xl liquid-glass overflow-hidden">
        {!plainYouPay && (
        <div className="px-5 py-4 border-b border-border">
          <h3 className="font-display font-semibold text-foreground flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-primary" /> Payment breakdown
          </h3>
        </div>
        )}
        <div className="p-5 space-y-3">
          {/* What the customer pays. A3-96: only over lines to break down; a plain job's Total stands alone. */}
          {budgetRowShown && <p className="text-ds-12 font-semibold text-muted-foreground uppercase tracking-wide">Your charges</p>}
          {/* A gift id came through the URL and we could not confirm it —
              missing, not this account's, unfunded, expired, or already
              spent. The numbers below are therefore FULL PRICE, and the
              poster has to be told that before they read them. Silently
              quoting full price is how "I clicked to use my gift card and
              the money doesn't transfer" happens; silently quoting $0 would
              be worse, because the charge would not match. */}
          {giftUnavailable && (
            <div
              className="rounded-ds-md px-3 py-2 text-ds-12 leading-snug"
              style={{
                background: "hsl(var(--destructive) / 0.08)",
                color: "hsl(var(--destructive-ink))",
              }}
            >
              We couldn't apply your gift card to this job — it may already be
              used, expired, or sent to a different account. The total below is
              the full price. Check it on your{" "}
              <a href="/profile?tab=gift_card" className="underline font-semibold">
                gift cards
              </a>{" "}
              before you pay.
            </div>
          )}
          {giftLoading && (
            <div className="flex items-center gap-2 text-ds-12 text-muted-foreground">
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
              Checking your gift card…
            </div>
          )}
          {budgetRowShown && (
            <CheckoutSummaryRow label="Job budget" amount={formatPriceExact(budgetNum)} />
          )}
          {/* Roadmap F3 (owner 2026-10-14/15): the poster pays exactly the job
              price. No service fee and no card-cost line; the row shows only
              if a fee is ever passed in (never for a post made today, since
              useJobDerived prices it at 0 like create-payment). */}
          {customerFeeAmount > 0 && (
            <CheckoutSummaryRow label="Service fee" amount={formatPriceExact(customerFeeAmount)} />
          )}
          {isUrgent && urgentFeeNum > 0 && (
            <CheckoutSummaryRow labelClassName="flex items-center gap-1" label={<><Zap className="w-3 h-3 text-accent" /> Urgent bonus</>} amount={formatPriceExact(urgentFeeNum)} />
          )}
          {/* F3: the urgent bonus is part of the job price, with no card-fee
              line of its own (owner 2026-10-15); shown only if one is passed. */}
          {isUrgent && urgentCardFeeAmount > 0 && (
            <CheckoutSummaryRow label="Urgent bonus card fee" amount={formatPriceExact(urgentCardFeeAmount)} />
          )}
          {onboardingFeeAmount > 0 && (
            <CheckoutSummaryRow label={<>One-time account setup <span className="text-ds-12">(first job only)</span></>} amount={formatPriceExact(onboardingFeeAmount)} />
          )}
          {/* ── Gift applied ────────────────────────────────────────────────
              The line this screen was missing. `redeem_gift_card` applies the
              gift against budget + urgent_fee, so this credit sits directly
              under those two rows and above the total, exactly where the
              poster reads the subtraction. */}
          {hasGift && (
            <div className="flex justify-between text-ds-13">
              <span
                className="flex items-center gap-1"
                style={{ color: "hsl(var(--success-ink))" }}
              >
                <Gift className="w-3 h-3" aria-hidden /> Gift applied
              </span>
              <span className="font-semibold" style={{ color: "hsl(var(--success-ink))" }}>
                −${formatPriceExact(giftAppliedAmount)}
              </span>
            </div>
          )}
          {/* Sales tax — the REAL figure, not a guess.
          
              This row has been wrong twice. It first read "Calculated at
              checkout" with the total below it labelled "excl. tax", so the
              biggest number on the screen excluded part of the charge. The fix
              for that replaced it with a flat "about 9-11% of everything"
              range — which was wrong in the other direction and much worse: it
              taxed lines Stripe never taxes.
          
              create-payment marks the service fee, the urgent tip and the
              one-time setup fee `txcd_00000000` (non-taxable), and marks the
              labor line taxable ONLY for `assembly` (La. R.S. 47:301.3 — see
              `_shared/salesTax.ts`). So for every other category Stripe charges
              exactly $0 sales tax, while this screen was quoting an estimated
              total ~10% above the real charge. That is the "both totals don't
              match" the owner hit: $108.40 charged against $118.16-$120.32
              shown.
          
              The rate itself is no longer invented either. `parish_tax_rates`
              has held all 64 parishes at real rates since 2026-04 and is
              world-readable; the form already resolves the parish from the zip.
              We just never read it. Now we do — and when the parish isn't known
              yet we say so instead of quoting a number we don't have. */}
          {(() => {
            // A gift-funded post: an untaxed job's total is exact and final in
            // BOTH directions, $0.00 when the gift covers the job and the
            // precise shortfall when it doesn't. A TAXABLE job (JOB-093, Q1728)
            // also pays the job-site sales tax on its full price by card, so it
            // shows a tax row and says the card pays the tax.
            if (hasGift) {
              const leftover = Math.max(0, giftCreditAmount - giftAppliedAmount);
              const giftTax = taxableLine ? salesTax : 0;
              return (
                <>
                  {taxableLine && (
                    <div className="flex justify-between text-ds-13" data-testid="gift-sales-tax">
                      <span className="text-muted-foreground">
                        {tr("postJob.gift.taxRow")}{jurisdiction ? ` (${jurisdiction})` : ""}
                      </span>
                      <span className="font-medium text-foreground">
                        {giftTax === null ? (taxLoading ? tr("postJob.gift.taxChecking") : tr("postJob.gift.taxAtPayment")) : `$${formatPriceExact(giftTax)}`}
                      </span>
                    </div>
                  )}
                  <div className="h-px bg-border" />
                  <div className="flex justify-between items-baseline">
                    <span className="font-semibold text-foreground">
                      {giftCoversEverything ? "You pay" : "Total"}
                    </span>
                    <span className="text-ds-20 font-bold text-foreground">
                      ${formatPriceExact(giftTax === null ? totalCharge : totalWithTax)}
                    </span>
                  </div>
                  <p className="text-ds-11 text-muted-foreground leading-snug">
                    {taxableLine && !giftCoversEverything ? (
                      <>
                        {giftTaxTooSmall
                          ? tr("postJob.gift.taxTooSmall")
                          : giftTaxOnly
                            ? tr("postJob.gift.taxOnly", { amount: formatPriceExact(taxedAmount) })
                            : tr("postJob.gift.taxPartial2", { gift: formatPriceExact(giftAppliedAmount), due: formatPriceExact(totalCharge), amount: formatPriceExact(taxedAmount) })}
                        {leftover > 0 && !giftTaxTooSmall && (
                          <>{" "}{tr("postJob.gift.leftover", { amount: formatPriceExact(leftover) })}</>
                        )}
                      </>
                    ) : giftCoversEverything ? (
                      <>
                        {tr("postJob.gift.coversAll")}
                        {leftover > 0 && (
                          <>{" "}{tr("postJob.gift.leftover", { amount: formatPriceExact(leftover) })}</>
                        )}
                      </>
                    ) : (
                      tr("postJob.gift.partial", { gift: formatPriceExact(giftAppliedAmount), due: formatPriceExact(totalCharge) })
                    )}
                  </p>
                </>
              );
            }
            const tax = salesTax;
            // Exempt category (the common case): tax is a known $0, so the
            // total is exact, not an estimate. No $0.00 tax row and no
            // "No Louisiana sales tax applies…" note under the total (owner,
            // 2026-10-09: remove it); the Total line says it all.
            if (plainYouPay) return <CheckoutPlainYouPay total={totalWithTax} />;
            if (!taxableLine) {
              return (
                <>
                  {/* Owner 11-10: a plain job's Total stands alone, so no rule above it (the rule left an empty band). */}
                  {budgetRowShown && <div className="h-px bg-border" data-total-rule="" />}
                  <div className="flex justify-between items-baseline">
                    <span className="font-semibold text-foreground">Total</span>
                    <span className="text-ds-20 font-bold text-foreground">
                      ${formatPriceExact(totalWithTax)}
                    </span>
                  </div>
                </>
              );
            }
            // Taxable category, parish not resolved yet — say what's missing
            // rather than quoting a rate we don't have.
            if (tax === null) {
              return (
                <>
                  <div className="flex justify-between text-ds-13">
                    <span className="text-muted-foreground">State &amp; Parish Sales Tax</span>
                    <span className="font-medium text-muted-foreground">
                      {taxLoading ? "checking…" : "calculated at payment"}
                    </span>
                  </div>
                  <div className="h-px bg-border" />
                  <div className="flex justify-between items-baseline">
                    <span className="font-semibold text-foreground">Total Before Tax</span>
                    <span className="text-ds-20 font-bold text-foreground">
                      ${formatPriceExact(totalCharge)}
                    </span>
                  </div>
                  <p className="text-ds-11 text-muted-foreground leading-snug">
                    {/* `null` covers two different situations and they need
                        different copy: the parish is still being looked up, or
                        there is no parish to look up yet. Telling someone who
                        already typed their ZIP to "add your ZIP" reads as a
                        failure of their input. */}
                    {tr(taxLoading ? "postJob.tax.noteChecking" : "postJob.tax.noteNoZip", { subject: taxedSubject, what: taxedWhat })}
                  </p>
                </>
              );
            }
            // Taxable category with a known parish rate. This IS an estimate,
            // and the word is load-bearing: we compute from the JOB's parish,
            // but Stripe Tax computes from the billing address the poster
            // enters at checkout (`customer_update: {address: "auto"}`). Those
            // usually agree — you post a job where you live — but a poster
            // billing from another parish gets a different rate, and calling
            // this figure "Total" would be the same overclaim in miniature that
            // the invented 9-11% range was. Only the assembly path can differ:
            // the exempt branch above is an exact, address-independent $0.
            return (
              <>
                <div className="flex justify-between text-ds-13">
                  <span className="text-muted-foreground">
                    {/* "Sales tax", not "Est." — it is Stripe's own figure for
                        this address now, the same calculation that charges. The
                        jurisdiction comes back from Stripe too, so the label can
                        no longer name a parish the rate did not come from. */}
                    Sales tax{jurisdiction ? ` (${jurisdiction})` : ""}
                  </span>
                  <span className="font-medium text-foreground">${formatPriceExact(tax)}</span>
                </div>
                <div className="h-px bg-border" />
                <div className="flex justify-between items-baseline">
                  <span className="font-semibold text-foreground">Estimated Total</span>
                  <span className="text-ds-20 font-bold text-foreground">
                    ${formatPriceExact(totalWithTax)}
                  </span>
                </div>
                <p className="text-ds-11 text-muted-foreground leading-snug">
                  {tr("postJob.tax.noteLabor", { work: taxedWorkWords, what: taxedWhat })}
                </p>
              </>
            );
          })()}
          {/* What the one total covers (the lines the summary's Total row used to carry, JA-45): a Repeats
              series ("$40 a visit · 4 visits", when later visits are charged) and a crew's split. The urgent
              bonus and gift are itemised rows above, so they are not repeated here. */}
          {!quoteAsk && (
            <div data-testid="checkout-total-notes">
              <CheckoutBudgetLine budgetNum={budgetNum} totalWithTax={budgetNum} hasGift={false} giftAppliedAmount={0}
                isUrgent={false} urgentFeeNum={0} onboardingFeeAmount={0}
                visitCount={isRecurring ? seriesDates.length : 1} crewSize={isGroupJob ? helpersNeeded : 1} taxable={taxableLine} />
            </div>
          )}
          {/* Escrow was explained FIVE times on this one screen: this pill and
              its auto-opening popover, the sentence below it, the three-step
              EscrowFlowExplainer panel, the confirmation checkbox, and the
              microline under the pay button. Each was presumably added because
              the previous one wasn't landing — but repeated reassurance stops
              reading as confidence and starts reading as protesting too much.
              The screen sounded nervous about its own payment flow.

              ONE survives (owner decision): the microline under the CTA —
              "Held safely until the job's done." It is the best writing on the
              screen and says the whole thing in six words.

              The three-step EscrowFlowExplainer panel went with the rest. The
              tradeoff is real and was accepted knowingly: a first-time poster
              no longer gets a walkthrough of hold → verify → release before
              paying. If that turns out to cost conversions, the panel is one
              git revert away — the unrendered component was deleted on
              2026-08-25 — but five explanations of one mechanism read as a
              screen nervous about its own payment flow, and that costs more.

              The confirmation checkbox keeps its escrow wording deliberately:
              that is a consent record, not reassurance, and trimming it would
              weaken what the poster actually agreed to. */}
        </div>
      </div>

      {/* MaterialsPanel ("You might need: …") used to sit right here, between
          the total and the pay button. It has moved to PaymentSuccess.

          It is an AFFILIATE panel — it carries "Helpr may earn a small
          commission on purchases via these links." Putting it between the
          price and the pay button meant the app was selling the poster
          something else at the exact moment they were deciding whether to
          commit to the job. It also pushed the actual payment controls
          further down a screen that already had too much on it.

          After payment it does the same job honestly: the poster has
          committed, and "here's what this kind of job usually needs" is
          genuinely useful prep rather than a distraction from checkout. */}


      {/* "Save card for next time": opt-in to create-payment, sticky in localStorage. Q2143: it is the ONE wallet card
          (owner 2026-10-18), also used by automatic charges; a repeating job forces the save (useJobSubmit), so on+locked. */}
      {/* JOB-100: under a card hold the card is kept for the hire whatever the switch says, so "It's charged only
          when you pay" was false; the row says so and offers next time. A repeating job keeps its own line. */}
      {setSaveCardForFuture && (
        <label
          htmlFor="save-card"
          className="flex items-center justify-between gap-3 rounded-ds-md liquid-glass p-card cursor-pointer"
        >
          <span className="text-ds-13 text-foreground leading-snug">
            <span className="font-semibold block">{tr(holdSave ? "postJob.m.saveCardHoldLabel" : "postJob.m.saveCard")}</span>
            <span className="text-ds-11 text-muted-foreground">
              {holdSave
                ? tr("postJob.m.saveCardHold")
                : isRecurring
                ? tr("postJob.m.saveCardRepeat")
                : tr("postJob.m.saveCardStripe")}
            </span>
          </span>
          <Switch
            id="save-card"
            checked={!!saveCardForFuture || isRecurring}
            disabled={isRecurring}
            onCheckedChange={(checked) => setSaveCardForFuture(!!checked)}
          />
        </label>
      )}


      {/* Preferred helper shortcut — shown when the poster has a trusted
          repeat helper. Lets them route this job to that helper first
          before broadcasting to all. Preference stored in job metadata. */}
      {/* A label + the shared Checkbox (was a raw 20 px checkbox: one more control type, no tap target; WCAG 2.5.5).
          Switch is for a sticky account PREFERENCE (save card), Checkbox for a per-job CHOICE or consent. */}

      {/* Confirmation Checkbox — the full card is a <label> so tapping
          anywhere on it toggles the checkbox. This makes the tap target
          the full card height (well above 44px) instead of the ~20px
          Checkbox element alone, satisfying WCAG 2.5.5 on SE screens. */}
      <label
        htmlFor="confirm-details"
        className="flex items-start gap-3 rounded-ds-md liquid-glass p-card cursor-pointer min-h-[44px]"
      >
        <Checkbox
          id="confirm-details"
          checked={confirmed}
          onCheckedChange={(checked) => setConfirmed(checked === true)}
          className="mt-0.5 shrink-0"
        />
        <span className="text-ds-13 text-foreground leading-snug">
          {/* JA-45 (audit 11-01): only what is true. The old words promised payout "after both parties confirm job completion", which is not the rule when the poster does not answer. */}I've checked the details above, and they're right.
        </span>
      </label>

      {/* Action Buttons.
          `giftLoading` gates the CTA: a gift id is in the URL and hasn't
          resolved yet, so the total on screen is provisional. Holding the
          button for that beat is the difference between quoting a price and
          guessing one. */}
      <div className="space-y-3">
        <Button
          variant="primary"
          className="w-full"
          size="lg"
          onClick={onSubmit}
          disabled={saving || uploading || !confirmed || giftLoading || underAge || giftTaxTooSmall}
        >
          {saving || uploading ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden />
          ) : giftCoversEverything && confirmed ? (
            <Gift className="w-4 h-4 mr-2" />
          ) : confirmed ? (
            <CreditCard className="w-4 h-4 mr-2" />
          ) : (
            <CheckCircle2 className="w-4 h-4 mr-2" />
          )}
          {uploadProgress
            ? `Uploading photo ${uploadProgress.done + 1} of ${uploadProgress.total}…`
            : uploading
              ? "Uploading photos…"
              : saving
                ? "Processing…"
                : giftLoading
                  ? "Checking your gift…"
                  // A3-96: the checkbox above is the one ask; the button never repeats it ("Confirm details to continue").
                  // "Continue to payment" before a $0.00 total argues with itself: a covered job has no payment
                    // step (create-payment returns straight to /payment-success).
                    : giftCoversEverything
                      ? "Post job, covered by your gift"
                      : tr("postJob.f.continuePay")}
        </Button>
        {underAge && <AgeGateNote kind="post" className="text-center" />}
        {/* Escrow-trust microline — sits right under the pay CTA so the
            reassurance lands at the moment of commitment, in the poster's
            voice. This is now the ONLY escrow explanation on the screen (L4);
            it no longer echoes a fuller panel above, because there isn't one. */}
        <p className="flex items-center justify-center gap-1.5 text-ds-11 text-muted-foreground">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: "hsl(var(--bark))" }} />
          {/* F304: a plain job's card already says the money is held, so this line does not say it twice. */}
          {giftCoversEverything ? tr("postJob.m.heldDone") : plainYouPay ? payNextInLang() : `${payNextInLang()} ${tr("postJob.m.heldDone")}`}
        </p>
        {/* A second "Back to edit" ghost button used to sit under the CTA. Removed on owner instruction: the
            page-header arrow already goes back, and a back control under the pay button competes with it. */}
      </div>
      </>}
    </>
  );
}

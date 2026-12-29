import { Button } from "@/components/ui/button";
import { payNextInLang, payNextSavedInLang } from "@/lib/walletsLive";
import { bankPayAllowed, bankPayShown, holdPlanFor, offSessionAllowed } from "../../../supabase/functions/_shared/cardHoldPlan";
import { useAgeGate } from "@/hooks/useAgeGate";
import { AgeGateNote } from "@/components/AgeGateNote";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Zap, CreditCard, CheckCircle2, ShieldCheck, Loader2, Gift } from "lucide-react";
// formatPriceExact, not formatPrice: this card SHOWS THE ARITHMETIC, which
// is exactly the case format.ts documents the exact variant for. With
// whole-dollar rounding a $50 + $6.50 + $6.50 breakdown rendered as
// 50 + 7 + 7 against a printed total of 63 — the poster can see it not add
// up, on the screen where they decide whether to trust us with a card.
import { formatPriceExact } from "@/lib/format";
import { CheckoutPlainYouPay } from "@/components/postjob/CheckoutPlainYouPay";
import { CheckoutSummaryRow } from "./CheckoutSummaryRow";
import { CheckoutBudgetLine } from "./CheckoutBudgetLine";
import { seriesVisitPaidByHand } from "@/lib/seriesMoneyCopy";
import "@/lib/i18n/enPostJobMore";
import { CheckoutGiftNotices } from "./CheckoutGiftNotices";
import { recurringVisitDates } from "@/lib/recurringSchedule";
import { asksTaxKind, hasTaxableLine } from "@/lib/salesTax";
import { taxedWork, taxNoteWords } from "./taxedWorkLabel";
import { useStripeSalesTax } from "@/hooks/useStripeSalesTax";
import { CheckoutGlanceCard } from "./CheckoutGlanceCard";
import type { CheckoutStepProps } from "./checkoutStepProps";
import { HelprActivityNote } from "./HelprActivityNote";
import { TaxKindQuestion, type JobTaxKind } from "@/components/postjob/detailsSection/TaxKindQuestion";
import { QuoteAskButton } from "@/components/quotes/QuoteAskButton";
import "@/lib/i18n/enPostJob";
import { useRef, useState } from "react";
import { FieldError } from "@/components/ui/FieldError";
import { useLanguage } from "@/lib/i18n/language";

export function CheckoutStep({
  title,
  description,
  categoryLabel,
  category,
  taxKind = null,
  setTaxKind,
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
  materials = null,
  isRecurring,
  isGroupJob = false,
  helpersNeeded = 1,
  credentialTier = 0,
  requirePhotoProof = false,
  petCount = 0,
  petNames,
  onEditRow,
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
  quoteAsk, beforeConfirm, offerToHelperName = null, offerResponseHours,
}: CheckoutStepProps) {
  const { t: tr } = useLanguage();
  // FTU-0280 / FTU-1708: Continue stays tappable; a tap with the box unticked says so under the box and brings it into view.
  const [confirmNeeded, setConfirmNeeded] = useState(false);
  const confirmRef = useRef<HTMLLabelElement>(null);
  const onContinue = () => {
    if (confirmed) { onSubmit(); return; }
    setConfirmNeeded(true);
    confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  };
  // JOB-099: a gift-shortfall checkout holds the rest but keeps the card on file only when asked, so the "Stripe keeps
  // this card for this job" words never show over a gift.
  const holdSave = cardHoldOn && !isRecurring && !hasGift;
  // JOB-118 (audit 12-03): create-payment's own rule for a far-out hold (a setup page with card and Link, no bank):
  // the "schedule" plan, unless the job must be confirmed on a Checkout page ($300 or more, or taxed).
  const savedForLater = holdSave && holdPlanFor(dateNeeded, startTime).kind === "schedule" &&
    offSessionAllowed(Math.round(totalCharge * 100), category, taxKind).ok;
  // JOB-112 (owner 12-22): bank is on the payment page only for a job 7 or more days out.
  // A gift's rest is always held on a payment page (never the save-a-card page), so the 7 days alone decide there.
  const bankShown = hasGift ? bankPayAllowed(dateNeeded, startTime) : bankPayShown({ cardHoldOn, dateNeeded, startTime, amountCents: Math.round(totalCharge * 100), category, taxKind });
  const payNext = savedForLater ? payNextSavedInLang() : payNextInLang(bankShown);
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
  // J3 + JOB-094: the tax note's words (taxNoteWords), from the SAME taxedAmount the quote is asked for.
  const { taxedWhat, taxedSubject, taxedWorkWords } = taxNoteWords(taxed, category, taxedUrgent, taxedFee, taxableLine && customerFeeAmount > 0, formatPriceExact(taxedAmount));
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
  // JPO-12: one visit's price, fee and tax. At $300 and up it is paid by hand, and every line on this screen says so.
  const visitTotal = budgetNum + customerFeeAmount + (salesTax ?? 0);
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
        scopeVideoUrl, specialRequirements, materials, credentialTier, requirePhotoProof, petCount, petNames, isUrgent }} visitCount={seriesDates.length}
        crewSize={isGroupJob ? helpersNeeded : 1} onEdit={onEditRow} offerToHelperName={offerToHelperName} offerResponseHours={offerResponseHours} />

      <HelprActivityNote activity={helprActivity} />

      {/* Q2083 (owner Option 1): the poster says whether the job fixes a movable item, cleans carpet, rugs, furniture or
          clothes, or alters clothes, the work Louisiana taxes (La. R.S. 47:301.3 items 5 and 7; jobs.tax_kind). Asked only
          where that can be true (owner 2026-11-06, asksTaxKind). FTU-1723: here, above the total it changes. */}
      {setTaxKind && asksTaxKind(category) && (
        <TaxKindQuestion category={category} taxKind={(taxKind ?? null) as JobTaxKind | null}
          setTaxKind={(next) => { setTaxKind(next); if (confirmed) setConfirmed(false); }} />
      )}

      {quoteAsk ? <QuoteAskButton {...quoteAsk} underAge={underAge} /> : <>
      <div className="rounded-2xl liquid-glass overflow-hidden">
        {!plainYouPay && (
        <div className="px-5 py-4 border-b border-border">
          <h3 className="font-display font-semibold text-foreground flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-primary" /> {tr("postJob.co.breakdown")}
          </h3>
        </div>
        )}
        <div className="p-5 space-y-3">
          {/* What the customer pays. A3-96: only over lines to break down; a plain job's Total stands alone. */}
          {/* JOB-123 (audit 12-03): the "Your charges" eyebrow sat right under the "Payment breakdown" heading. */}
          <CheckoutGiftNotices unavailable={giftUnavailable} loading={giftLoading} />
          {budgetRowShown && (
            <CheckoutSummaryRow label={tr("postJob.co.jobBudget")} amount={formatPriceExact(budgetNum)} />
          )}
          {/* Roadmap F3 (owner 2026-10-14/15): the poster pays exactly the job
              price. No service fee and no card-cost line; the row shows only
              if a fee is ever passed in (never for a post made today, since
              useJobDerived prices it at 0 like create-payment). */}
          {customerFeeAmount > 0 && (
            <CheckoutSummaryRow label={tr("postJob.co.serviceFee")} amount={formatPriceExact(customerFeeAmount)} />
          )}
          {isUrgent && urgentFeeNum > 0 && (
            <CheckoutSummaryRow labelClassName="flex items-center gap-1" label={<><Zap className="w-3 h-3 text-accent" /> {tr("postJob.co.urgentBonus")}</>} amount={formatPriceExact(urgentFeeNum)} />
          )}
          {/* F3: the urgent bonus is part of the job price, with no card-fee
              line of its own (owner 2026-10-15); shown only if one is passed. */}
          {isUrgent && urgentCardFeeAmount > 0 && (
            <CheckoutSummaryRow label={tr("postJob.co.urgentCardFee")} amount={formatPriceExact(urgentCardFeeAmount)} />
          )}
          {onboardingFeeAmount > 0 && (
            <CheckoutSummaryRow label={<span className="flex flex-col">{tr("postJob.co.setupFee")} <span className="text-ds-11 text-muted-foreground font-normal">{tr("postJob.co.firstJobOnly")}</span></span>} amount={formatPriceExact(onboardingFeeAmount)} />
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
                <Gift className="w-3 h-3" aria-hidden /> {tr("postJob.co.giftApplied")}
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
                      {giftCoversEverything ? tr("postJob.f.youPay") : tr("postJob.co.total")}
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
                    <span className="font-semibold text-foreground">{tr("postJob.co.total")}</span>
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
                    <span className="text-muted-foreground">{tr("postJob.gift.taxRow")}</span>
                    <span className="font-medium text-muted-foreground">
                      {tr(taxLoading ? "postJob.gift.taxChecking" : "postJob.gift.taxAtPayment")}
                    </span>
                  </div>
                  <div className="h-px bg-border" />
                  <div className="flex justify-between items-baseline">
                    <span className="font-semibold text-foreground">{tr("postJob.co.totalBeforeTax")}</span>
                    <span className="text-ds-20 font-bold text-foreground">
                      ${formatPriceExact(totalCharge)}
                    </span>
                  </div>
                  <p className="text-ds-11 text-muted-foreground leading-snug">
                    {/* `null` covers two different situations and they need
                        different copy: the parish is still being looked up, or
                        there is no parish to look up yet. Telling someone who
                        already typed their ZIP to "add your ZIP" reads as a
                        failure of their input. FTU-0297 / JOB-105: a failed or refused lookup with the ZIP there says so. */}
                    {tr(taxLoading ? "postJob.tax.noteChecking" : zipCode.trim() ? "postJob.tax.noteFailed" : "postJob.tax.noteNoZip", { subject: taxedSubject, what: taxedWhat })}
                  </p>
                </>
              );
            }
            // Taxable category with a known rate. FTU-0274 / JOB-105: since Q2083(b) create-payment taxes at the JOB's
            // address with automatic_tax off, the same call calculate-tax quotes, so this figure is the charge: "Total".
            return (
              <>
                <div className="flex justify-between text-ds-13">
                  <span className="text-muted-foreground">
                    {/* "Sales tax", not "Est." — it is Stripe's own figure for
                        this address now, the same calculation that charges. The
                        jurisdiction comes back from Stripe too, so the label can
                        no longer name a parish the rate did not come from. */}
                    {tr("postJob.gift.taxRow")}{jurisdiction ? ` (${jurisdiction})` : ""}
                  </span>
                  <span className="font-medium text-foreground">${formatPriceExact(tax)}</span>
                </div>
                <div className="h-px bg-border" />
                <div className="flex justify-between items-baseline">
                  <span className="font-semibold text-foreground">{tr("postJob.co.total")}</span>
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
                visitCount={isRecurring ? seriesDates.length : 1} crewSize={isGroupJob ? helpersNeeded : 1} taxable={taxableLine}
                crewBonus={taxedUrgent} visitTotal={visitTotal} />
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
              "Held safely until you approve the work." (FTU-0286 / JOB-114: the
              plain job's card says it instead, F304, so the CTA line skips it there.)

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
      {/* W-SAVECARD: a gift card that covers all of it uses no card, so there is none to save (a repeating job still needs one). */}
      {setSaveCardForFuture && (!giftCoversEverything || isRecurring) && (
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
                ? tr(seriesVisitPaidByHand(visitTotal) ? "pjm.saveCardByHand" : "postJob.m.saveCardRepeatPay")
                : tr("postJob.m.saveCardStripePay")}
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

      {/* Confirmation Checkbox — the full card is a <label> so tapping anywhere on it toggles the checkbox. This makes the
          tap target the full card height (well above 44px) instead of the ~20px Checkbox element alone (WCAG 2.5.5, SE). */}
      {beforeConfirm}
      <label
        ref={confirmRef}
        htmlFor="confirm-details"
        className="flex items-start gap-3 rounded-ds-md liquid-glass p-card cursor-pointer min-h-[44px]"
      >
        <Checkbox
          id="confirm-details"
          checked={confirmed}
          onCheckedChange={(checked) => { setConfirmed(checked === true); if (checked === true) setConfirmNeeded(false); }}
          aria-invalid={confirmNeeded && !confirmed ? true : undefined}
          aria-describedby={confirmNeeded && !confirmed ? "confirm-details-error" : undefined}
          className="mt-0.5 shrink-0"
        />
        <span className="text-ds-13 text-foreground leading-snug">
          {/* JA-45 (audit 11-01): only what is true. The old words promised payout "after both parties confirm job completion", which is not the rule when the poster does not answer. */}{tr("postJob.co.confirm")}
        </span>
      </label>
      {confirmNeeded && !confirmed && <FieldError id="confirm-details-error">{tr("postJob.co.confirmNeeded")}</FieldError>}

      {/* Action Buttons.
          `giftLoading` gates the CTA: a gift id is in the URL and hasn't
          resolved yet, so the total on screen is provisional. Holding the
          button for that beat is the difference between quoting a price and
          guessing one. */}
      <div className="space-y-3">
        <Button
          variant="primary"
          // At 320 the words ran to both edges of the button ("Continue to secure checkout" is 276px of 280).
          className="w-full max-[374px]:gap-0 max-[374px]:px-4 max-[374px]:text-ds-14"
          size="lg"
          onClick={onContinue}
          disabled={saving || uploading || giftLoading || underAge || giftTaxTooSmall}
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
            ? tr("postJob.co.uploadingN", { n: uploadProgress.done + 1, total: uploadProgress.total })
            : uploading
              ? tr("postJob.co.uploading")
              : saving
                ? giftCoversEverything ? tr("postJob.co.processing") : tr("postJob.co.opening")
                : giftLoading
                  ? tr("postJob.co.checkingGift")
                  // A3-96: the checkbox above is the one ask; the button never repeats it ("Confirm details to continue").
                  // "Continue to payment" before a $0.00 total argues with itself: a covered job has no payment
                    // step (create-payment returns straight to /payment-success).
                    : giftCoversEverything
                      ? tr("postJob.co.giftPost")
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
          {giftCoversEverything ? tr("postJob.m.heldDone") : plainYouPay ? payNext : `${payNext} ${tr("postJob.m.heldDone")}`}
        </p>
        {/* A second "Back to edit" ghost button used to sit under the CTA. Removed on owner instruction: the
            page-header arrow already goes back, and a back control under the pay button competes with it. */}
      </div>
      </>}
    </>
  );
}

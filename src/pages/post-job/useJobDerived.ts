import { useEffect, useState } from "react";
import { categories } from "@/components/postjob/DetailsSection";
import { MAX_JOB_BUDGET_DOLLARS, MIN_JOB_BUDGET_DOLLARS } from "@/lib/moneyLimits";
import { useHelprActivity } from "@/hooks/useHelprActivity";
import { isScheduleTooSoon } from "@/lib/jobExpiry";
import { jobStartDateTime } from "@/lib/dateUtils";
import { detailsBlocker } from "./detailsBlocker";
import { buildFeeQuote } from "@/lib/jobCheckout";

/**
 * useJobDerived — derived values for the Post-a-Task form: checkout
 * money math (budget, fees, onboarding, total), per-chapter
 * completion flags for the progress bar, live pricing stats, two-sided
 * liquidity signal, and the budget preset pills. Structural extraction
 * from usePostJobForm; every money calculation is unchanged.
 *
 * One value is NOT pure: `scheduleInPast` reads the clock, because the
 * question "has this start time already gone by?" has no answer that survives
 * being computed once. See useScheduleInPast below for why it moved here from
 * the submit handler.
 */
export interface UseJobDerivedParams {
  /** JOB-050: the ZIP is short, or one Louisiana doesn't have (zipCheck.ts zipBlocks). */
  zipBlocked?: boolean;
  /** JOB-072: the materials or access notes carry contact details (contactLeakField notesContactLeak). */
  notesBlocked?: boolean;
  /** JOBS-06: Repeats is on and no weekday is picked, which Post refuses; step 2 says so instead of sending them back to it. */
  repeatNeedsDay?: boolean;
  budget: string;
  isUrgent: boolean;
  urgentFee: string;
  onboardingFeePaid: boolean;
  onboardingFeeCents: number;
  category: string;
  title: string;
  description: string;
  streetAddress: string;
  city: string;
  addrState: string;
  zipCode: string;
  dateNeeded: string;
  startTime: string;
  /** Q2408: the window's last day ("Any time this week"); the 2-hour notice is measured from it, like the trigger. */
  dateWindowEnd?: string | null;
  /**
   * "Flexible Schedule" — the poster is NOT naming a start time at all; any
   * time on the chosen day is fine. It is a SUBSTITUTE for `startTime`, not a
   * modifier on one (owner, 2026-09-19: "they also need times unless they were
   * checked off as flexible"), which is why `logisticsComplete` below accepts
   * either. Leaving it out of this hook is what made the checkbox a no-op: the
   * submit handler already treated it as a substitute, this file did not, and
   * the stricter of the two won — 0 of 260 prod jobs ever carried the flag.
   */
  isFlexibleSchedule: boolean;
  parish: string | null;
  /**
   * Value of the gift card riding on this post, in dollars, or
   * `null` when there is no gift (or one that `redeem_gift_card` would
   * refuse — see usePostJobGiftCard). Drives the gift math below.
   */
  giftCardAmount?: number | null;
  /** jobs_poster_fee is on for this poster (usePostJobForm reads it once); absent = off. */
  posterFeeOn?: boolean;
}

/**
 * Is the chosen date + start time already in the past?
 *
 * WHY THIS IS DERIVED STATE AND NOT A SUBMIT-TIME CHECK
 *
 * It used to exist ONLY inside `handleReview`, as a toast. So the moment a
 * poster picked today with a time that had gone by, the form entered a state
 * where the only feedback was a transient message at the top of a long page:
 * the CTA stayed enabled, stayed priced ("Review & pay · $72"), and gave no
 * sign that anything about it had changed. From the bottom of the form — which
 * is where the button is — the button simply looked dead, and nothing that
 * happened afterwards (including fixing the date) visibly changed the screen.
 *
 * Computing it here makes the refusal a first-class piece of form state that
 * every consumer re-reads on every render, so picking a later date or time
 * clears it the instant the value changes rather than on the next submit.
 *
 * The timer covers the one case a render cannot: a poster sitting on the form
 * while the start time they picked actually arrives. It fires once, at that
 * moment, instead of polling — and is only armed when the start is close
 * enough to be reached in a plausible sitting.
 */
function useScheduleInPast(dateNeeded: string, startTime: string): boolean {
  const [, tick] = useState(0);
  const start = jobStartDateTime(dateNeeded, startTime)?.getTime() ?? null;

  useEffect(() => {
    if (start === null) return;
    const delay = start - Date.now();
    // Already gone (nothing to wait for), or hours out (the poster will have
    // left and come back, and a fresh render re-reads the clock anyway).
    if (delay <= 0 || delay > 6 * 60 * 60 * 1000) return;
    const id = setTimeout(() => tick((n) => n + 1), delay + 1_000);
    return () => clearTimeout(id);
  }, [start]);

  // Read the clock at RENDER, not from the state above — the state exists only
  // to schedule a re-render, so a value read here is never stale.
  // Past, or under the 2-hour notice a new job needs (owner, 2026-10-08).
  return isScheduleTooSoon(dateNeeded, startTime);
}

export function useJobDerived(params: UseJobDerivedParams) {
  const {
    budget,
    isUrgent,
    urgentFee,
    category,
    title,
    description,
    streetAddress,
    city,
    addrState,
    zipCode,
    dateNeeded,
    startTime,
    dateWindowEnd = null,
    isFlexibleSchedule,
    parish,
    giftCardAmount = null,
  } = params;

  const budgetNum = parseFloat(budget) || 0;
  const urgentFeeNum = isUrgent ? (parseFloat(urgentFee) || 0) : 0;

  /* ── gift card — THE SERVER IS THE AUTHORITY ON PRICE ─────────
     Everything below mirrors two server files exactly; it does not invent a
     second formula, because two formulas drift and the drift lands on the
     poster's card.

     1. `redeem_gift_card` (migration 20260831233515) computes the cost the
        gift is applied against as

            v_cost_cents := round((budget + coalesce(urgent_fee, 0)) * 100)

        — sum first, THEN round, which is why `giftCostCents` below rounds the
        sum rather than each line (they differ by a cent on halves). The urgent
        fee is INSIDE the covered amount on purpose: release-payout pays the
        helper `budget + netUrgentFeeDollars(urgent_fee)`, so a gift that
        stopped at the budget left the platform funding the bonus (F-GIFT-2).
     2. `create-payment` (action=escrow) short-circuits into the gift card branch
        BEFORE the tier/fee pricing, so a gift-funded post carries NO one-time
        account-setup fee. Sales tax is NOT skipped any more (Q1728, owner
        11-03 "charge the tax on the card"; JOB-093): on a taxable job
        create-payment figures the job-site tax on the full taxable price and
        puts it on a card, as a tax-only checkout when the gift covers the job
        (redeem_gift_card 'tax_due') or as its own "Sales tax" line beside the
        shortfall ('needs_payment'). An untaxed job's tax is a known 0, so its
        gift checkout still settles with no card when the gift covers it.

     So `totalCharge` below is `budget + urgent fee (+ poster fee) − gift`,
     floored at zero, and CheckoutStep adds the sales tax on top for a
     taxable job. `jobs.urgent_fee` is written as
     `isUrgent ? parseFloat(urgentFee) || 0 : 0` (jobSubmitHelpers), which is
     `urgentFeeNum` — the same number, so the two sides cannot disagree. */
  // Jobs poster fee (owner 2026-10-18, behind the jobs_poster_fee switch): the
  // poster pays 5% of budget + bonus + $0.70, shown as the "Service Fee" line.
  // The SAME decision create-payment makes (src/lib/jobCheckout.ts), and the
  // same quote useJobSubmit sends, so a stale screen is refused, never charged.
  // Off (or still loading) = the flat model: no fee. Gift first: on the
  // poster-fee model the gift pays the fee too (redeem_gift_card
  // 20261018031451 adds the stamped fee to its cost), so it joins the cost.
  const posterFeeOn = params.posterFeeOn === true;
  const customerFeeAmount = (buildFeeQuote({
    switchOn: posterFeeOn,
    jobPriceCents: Math.round((budgetNum + urgentFeeNum) * 100),
  }).serviceFeeCents ?? 0) / 100;
  const giftCreditCents = Math.max(0, Math.round((giftCardAmount ?? 0) * 100));
  const hasGift = giftCreditCents > 0;
  const giftCostCents = Math.round((budgetNum + urgentFeeNum) * 100) + Math.round(customerFeeAmount * 100);
  const giftAppliedCents = Math.min(giftCostCents, giftCreditCents);
  const giftDueCents = giftCostCents - giftAppliedCents;
  /** Dollars the gift actually covers — the "Gift applied −$X" line. */
  const giftAppliedAmount = giftAppliedCents / 100;
  /** Full face value of the gift; > applied when the gift outruns the job. */
  const giftCreditAmount = giftCreditCents / 100;

  // Charged once per account on the first funded job — mirror the edge
  // function so the shown total equals the Stripe charge (see state above).
  // Waived on a gift-funded post: create-payment returns before this line
  // item exists, so quoting it would overstate the charge.
  // Owner 2026-12-09 ~4:20 PM: "Posters don't pay a fee... the fee would come out of the helpr's payout."
  // create-payment no longer adds the setup line to a poster's checkout, so neither does the shown total.
  // (Kept as a named 0 so the checkout rows stay wired.)
  const onboardingFeeAmount = 0;
  // Roadmap F3 (owner 2026-10-14/15): the poster pays exactly the job price.
  // No service fee, no card-cost line, and the urgent bonus is part of the
  // price with no card fee of its own (owner 2026-10-15). Stripe's card cost
  // comes out of the Helpr's flat 5% + $0.70 (src/lib/helprFlatFee.ts). Same
  // as create-payment, so the shown total equals the Stripe charge.
  const urgentCardFeeAmount = 0;
  // Every charged line EXCEPT sales tax. Tax is added by CheckoutStep, which
  // is where the parish rate resolves — and for the great majority of
  // categories it is $0, because create-payment marks every line but assembly
  // labor `txcd_00000000`. See `src/lib/salesTax.ts`.
  //
  // On the gift path this is the shortfall (which includes any poster fee the
  // gift did not cover); no other fee follows it. A taxable gift job still pays
  // the job-site sales tax by card (Q1728, JOB-093), and CheckoutStep adds it
  // (see `totalWithTax` and `giftCoversEverything` there).
  const totalCharge = hasGift
    ? giftDueCents / 100
    : budgetNum + customerFeeAmount + urgentFeeNum + urgentCardFeeAmount + onboardingFeeAmount;
  const categoryLabel = categories.find((c) => c.value === category)?.label || category;

  // Section completion for the 3-step progress bar. Photos are optional
  // (strongly nudged, never required), so the Details chapter is "done"
  // once title, description, and category are set.
  // `title.length <= TITLE_MAX` (in detailsBlocker) is part of COMPLETE. A
  // Repost prefill can hand this form a title longer than the field allows
  // (prod holds titles up to 45 chars from before TITLE_MAX existed), and
  // without this the Details header showed a green tick and the word DONE
  // above a counter reading "45/32" in red — the section asserting finished
  // while the field it contains says otherwise. Same for a title or
  // description carrying contact details: the database rejects the row
  // (20260913020635), the field says so inline, so the section is not DONE.
  const detailsComplete = detailsBlocker({ title, description, category }) === null;
  // A schedule that has already gone by is INCOMPLETE, not merely invalid —
  // same doctrine as the over-length title above. The alternative is a
  // Logistics header showing a green tick and the word DONE over a start time
  // the form is about to refuse, and a "Review & pay · $72" button that does
  // nothing when tapped. Folding it in here is what makes the CTA disable
  // itself, drop its price, and name the field that is blocking it, all
  // through the machinery that already existed for the other required fields.
  // Q2408: a window job is too soon only when its LAST day's start is (refuse_short_notice_job reads the same).
  const scheduleInPast = useScheduleInPast(dateWindowEnd && dateNeeded && dateWindowEnd > dateNeeded ? dateWindowEnd : dateNeeded, startTime);
  // `startTime || isFlexibleSchedule`, not `startTime`. A flexible job has no
  // start time BY DEFINITION, so requiring one here made the checkbox
  // unreachable: it left the CTA disabled and reading "Pick a Start Time to
  // Continue" for exactly the poster who had just said they did not have one.
  // `isScheduleInThePast` returns false on an empty time, so the past-schedule
  // conjunct below stays correct without a second branch.
  const logisticsComplete = !!(streetAddress.trim() && city.trim() && addrState.trim() && zipCode.trim() && !params.zipBlocked && dateNeeded && (startTime || isFlexibleSchedule) && !scheduleInPast && !params.repeatNeedsDay && !params.notesBlocked);
  // The budget is always required now. It used to be optional in "Accept bids"
  // mode, where helpers named the price — that mode is gone
  // (PRICING_MODE_REMOVED in BudgetSection).
  // Within BOTH limits (Q202): a budget over the cap is not a finished step,
  // since submit (and the server, and the DB CHECK) will refuse it.
  const budgetComplete = !!(budget && parseFloat(budget) >= MIN_JOB_BUDGET_DOLLARS && parseFloat(budget) <= MAX_JOB_BUDGET_DOLLARS);

  // Two-sided liquidity signal — a conservative count of helprs who've
  // worked in the poster's parish, shown at checkout so they know the
  // other side of the marketplace is active before they pay. Null when
  // the parish is unknown or the count is too thin to be honest.
  const { activity: helprActivity } = useHelprActivity(parish);

  return {
    budgetNum,
    urgentFeeNum,
    customerFeeAmount,
    urgentCardFeeAmount,
    onboardingFeeAmount,
    totalCharge,
    hasGift,
    giftAppliedAmount,
    giftCreditAmount,
    categoryLabel,
    detailsComplete,
    logisticsComplete,
    /** Surfaced separately from `logisticsComplete` so the form can say WHY
     *  the schedule is not done — "pick a date" and "that time has passed"
     *  are different instructions. */
    scheduleInPast,
    budgetComplete,
    helprActivity,
  };
}

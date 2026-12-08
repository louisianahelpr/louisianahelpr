import { formatPrice, formatPriceFloor } from "@/lib/format";
import { netUrgentFeeDollars } from "@/lib/stripeFees";
import { netAfterFirstPayoutFee } from "@/lib/firstPayoutFee";
import { type FlatFeeStamp, helprFlatFeeCents, isFlatFeeJob, isGiveawayFixedPayJob } from "@/lib/helprFlatFee";
import { useJobTakeHomeFeeDollars } from "@/hooks/useFirstPayoutFee";
import { MoneyAmount, MONEY_CHIP_SURFACE, MONEY_CHIP_SURFACE_LG } from "@/components/job/MoneyChip";
import { wordInLang } from "@/lib/i18n/inLang";

export interface JobPriceProps {
  /** Gross posted budget (the customer's total). */
  budget: number;
  /** Platform commission percent applied to the per-helper share. */
  effectiveFee: number;
  /** Customer-paid urgent bonus, added on top of the net take-home. */
  urgentFee?: number;
  /** Helpers splitting the budget (group jobs). Defaults to 1. */
  helpersNeeded?: number;
  /**
   * The job's fee-model stamp (roadmap F3). A job funded on the flat model
   * (helper_fee_flat_cents set) is priced 5% + 70c on budget + urgent bonus,
   * whatever `effectiveFee` says; absent or null = the tier rate as before.
   */
  feeStamp?: FlatFeeStamp | null;
  /** `jobs.status`. A disputed job is settled by the split or Quick Release, which never take the setup fee (Q1272 (3)). */
  jobStatus?: string | null;
  /**
   * Render style:
   * - `chip` — the small price tile that lives in a feed/Browse card's
   *   right column. Collapsed "You earn $72" with a tap-to-reveal
   *   "Budget $80 − 10% fee" line.
   * - `detail` — the large featured payout pill for the job-detail view,
   *   with a tap-to-expand line-by-line breakdown.
   */
  variant?: "chip" | "detail";
  /**
   * When true, show the gross posted budget + neutral framing instead of
   * the helper-side net "You earn" figure. Used by guest/poster surfaces
   * where the viewer has no fee tier and a one-sided "You earn" misreads.
   */
  showBudget?: boolean;
  /**
   * `detail` only — render a "Helper Pro reduces your fee to 10%" upsell
   * line. Show for free-tier helpers, not already-subscribed users.
   */
  className?: string;
  /**
   * `chip` only — `lg` bumps the type size for contexts with room to spare
   * (JobDetailDialog's title row, where the chip is the one money element on
   * the whole screen). Feed cards and the map popup stay at the default
   * `sm` so nothing there changes size.
   */
  size?: "sm" | "lg";
  /** `chip` only. JOB-518: a repeating job's price is for each visit, so the chip says "/visit" under the figure. */
  perVisit?: boolean;
}

/**
 * JobPrice — THE single money element for the browsing experience.
 *
 * Every place a job price appears (Browse card, compact row, job detail)
 * renders this, so a number never means two things: the default shows the
 * helper's net take-home ("You earn $72") and reveals the gross breakdown
 * ("Budget $80 − 10% fee") on tap.
 *
 * The net math is the project's canonical formula, identical to JobCard /
 * JobDetailDialog: per-helper share, minus the platform commission, plus
 * the urgent bonus AFTER it covers its own bundled Stripe processing cost
 * (`netUrgentFeeDollars`) — so the "You earn" figure equals what the edge
 * actually transfers. (The 10% sales tax on the commission is paid by the
 * platform, not the helpr — so it is NOT deducted here.)
 */
export function computeNet(
  budget: number,
  effectiveFee: number,
  urgentFee: number,
  helpersNeeded: number,
  /** The one-time setup fee still due from the viewer's first payout (Q753). */
  firstPayoutFeeDollars = 0,
  /** The job's fee-model stamp (F3): a flat-model job ignores effectiveFee. */
  feeStamp: FlatFeeStamp | null = null,
) {
  const helpers = helpersNeeded > 0 ? helpersNeeded : 1;
  const perHelperBudget = budget / helpers;
  // Roadmap F3: a flat-model job pays 5% + 70c on its budget share PLUS its
  // urgent bonus share (owner 2026-10-15: the bonus is part of the price),
  // exactly as the payout paths price it (jobHelprCommissionDollars).
  const commission = isFlatFeeJob(feeStamp)
    ? helprFlatFeeCents(
        Math.round(perHelperBudget * 100) + Math.round((netUrgentFeeDollars(urgentFee) / helpers) * 100),
        feeStamp,
      ) / 100
    : perHelperBudget * (effectiveFee / 100);
  // The urgent bonus is charged to the poster bundled into escrow ONCE and
  // passes to the helper WHOLE (Q362: the poster pays its card fee on top).
  // On a group job it is split across the roster like the budget is —
  // otherwise N helpers would each be paid the full urgent fee against a
  // single urgent fee the poster paid, over-paying the platform N×.
  const netUrgent = netUrgentFeeDollars(urgentFee) / helpers;
  const netEarnings = netAfterFirstPayoutFee(
    perHelperBudget - commission + netUrgent,
    // Owner 2026-10-30: the giveaway pays exactly its amount, no setup fee.
    isGiveawayFixedPayJob(feeStamp) ? 0 : firstPayoutFeeDollars,
  );
  return { helpers, perHelperBudget, commission, netEarnings, netUrgent };
}

export function JobPrice({
  budget,
  effectiveFee,
  urgentFee = 0,
  helpersNeeded = 1,
  jobStatus = null,
  feeStamp = null,
  variant = "chip",
  showBudget = false,
  className,
  size = "sm",
  perVisit = false,
}: JobPriceProps) {
  // Q753: a viewer who has not paid the one-time setup fee loses it from their
  // first payout, so the chip and the detail pill must not read higher.
  const owedFee = useJobTakeHomeFeeDollars();
  const firstPayoutFee = jobStatus === "disputed" || isGiveawayFixedPayJob(feeStamp) ? 0 : owedFee;
  const { netEarnings } = computeNet(budget, effectiveFee, urgentFee, helpersNeeded, firstPayoutFee, feeStamp);

  // Bidding was removed (zero production usage), so a job's price is always the
  // poster's set budget: gross on guest/poster surfaces, net take-home otherwise.
  const amount = showBudget ? budget : netEarnings;
  // TAKE-HOME IS FLOORED TO WHOLE DOLLARS (owner, 2026-08-19); the gross
  // budget keeps ordinary rounding. See formatPriceFloor: rounding $83.60 to
  // "$84" would promise 40c the helpr never receives, and a payout figure may
  // never read higher than the payout. A gross budget is a number the poster
  // typed, not money owed to anyone, so it rounds. Every headline take-home
  // surface (this component, CompactJobCard, AppliedJobCard's title amount,
  // the apply sheet's Take-home) uses the same floor; only breakdown LINE
  // ITEMS keep exact cents, because those must visibly add up.
  const earnings = showBudget ? formatPrice(amount) : formatPriceFloor(amount);

  // ──────────────────────────────────────────────────────────────────────
  // chip — the small feed/Browse card price tile.
  // ──────────────────────────────────────────────────────────────────────
  if (variant === "chip") {
    // The figure and the pill around it both come from MoneyChip now — the
    // same two exports JobCardTitleBar renders, so the My Posts / My Jobs
    // header bar and this feed chip cannot drift apart again (they had been
    // hand-resynced twice: once for the palette, once for size and weight).
    const amountNode = <MoneyAmount amount={earnings} size={size} />;

    const chipClass = `money-chip inline-flex flex-col items-center justify-center rounded-ds-md text-center ${size === "lg" ? "px-3.5 py-2" : "px-2.5 py-1"} ${className ?? ""}`;
    // `lg` gets a raised shadow + a stronger border so it visually leads the
    // row it sits in (owner: "add some sort of effect to where this stands
    // out more, above the rest") — the default `sm` chip stays flat, since
    // that's the feed card's dense list context where a shadow per card
    // would be visual noise, not emphasis.
    const chipSurface = size === "lg" ? MONEY_CHIP_SURFACE_LG : MONEY_CHIP_SURFACE;

    // Plain <div>, not a <button> — these surfaces wrap the whole card in an
    // outer <button> (guest Browse), and a <button> may not nest inside a
    // <button> (validateDOMNesting). A non-interactive element keeps the
    // markup valid while the outer card stays the single tap target.
    //
    // No tap-to-reveal breakdown any more (owner, 2026-08-30: "money should
    // not be tappable like this") — the chip is a single static net figure,
    // same treatment as the showBudget branch above it. The fee math still
    // lives one tap away, in the job-detail view.
    return (
      <div className={chipClass} style={chipSurface}>
        {amountNode}
        {perVisit && (
          <span data-per-visit="" className="font-sans text-ds-11 font-medium leading-none">{wordInLang("jh.offer.perVisitShort", "/visit")}</span>
        )}
        {/* Owner 2026-11-27 (signed-out Jobs list at 390): "Remove after fees from the money part." The figure stands
            alone on the list row and in the job pop-up, replacing 11-22's small "after fees" label here.
            Guard: src/test/jobRowsPriceAlone1127.test.tsx. */}
        {/* Q1272 (2): a screen reader hears WHY the figure is lower while the
            one-time setup fee is still owed. Not shown on screen (owner,
            2026-08-30: no fee math on the card). */}
        {!showBudget && firstPayoutFee > 0 && (
          <span className="sr-only">
            {` take-home after the one-time $${formatPrice(firstPayoutFee)} setup fee taken from your first payout`}
          </span>
        )}
      </div>
    );
  }

  // ──────────────────────────────────────────────────────────────────────
  // detail — the large featured payout pill in the job-detail view.
  // Non-interactive: just the headline take-home figure. The fee-math
  // breakdown line was REMOVED here (owner, 2026-08-30: "i dont think i
  // should show the math bc people will see i am collecting from both
  // sides") — showing "budget ÷ helpers − fee" spells out that the
  // platform commission comes out of the helper's side on top of whatever
  // the poster's own fee is, which the owner does not want visible.
  // Rendered as a plain <div>.
  // ──────────────────────────────────────────────────────────────────────
  return (
    // Flattened (owner, via the job-dialog mockup: "basically identical to
    // this") — the heavy gradient/inset-shadow "surface-premium" treatment
    // read as a different design language than the mockup's plain tinted
    // panel. This variant renders ONLY here (JobDetailDialog), so simplifying
    // it doesn't touch the feed card or map popup, which use `chip`.
    <div
      // Deeper tint + border than the metacells/Details boxes around it
      // (owner: "it just feels off" — everything had gone the same flat
      // gray, so nothing but the Apply button pulled the eye). The payout
      // is the one number that matters most; it should visually lead the
      // stack, not blend into it.
      className={`w-full rounded-ds-md p-3 relative overflow-hidden ${className ?? ""}`}
      style={{
        backgroundColor: "hsl(var(--bark) / 0.11)",
        border: "0.5px solid hsl(var(--bark) / 0.26)",
      }}
    >
      {/* Big italic display serif, matching the mockup's `.money-big` — the
          number IS the label now that "You earn" is gone (owner: "remove
          you earn"), so it earns the size and weight to read as the
          headline of the whole card. */}
      <p
        className="font-sans font-bold tabular-nums leading-none text-ds-32"
        style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.03em" }}
      >
        ${earnings}
      </p>
      {/* Guest/poster surfaces still see the plain gross budget label — that
          number is what the poster typed, not a helper-side calculation, so
          it doesn't carry the same disclosure concern. */}
      {showBudget && (
        <p
          className="font-sans tabular-nums text-ds-12 mt-1"
          style={{ color: "hsl(var(--muted-foreground))" }}
        >
          Budget
        </p>
      )}
      {/* The "Helpr Pro reduces your fee to 10% · Learn more" line was REMOVED
          here (owner, 2026-08-19: "Remove the info about helpr pro here").

          It pitched a paid upgrade inside the job-detail sheet — the moment a
          helpr is deciding whether to take THIS job — and its "Learn more"
          navigated to /subscription, the long-form marketing page the owner
          has separately said should not appear inside the app at all. */}
    </div>
  );
}

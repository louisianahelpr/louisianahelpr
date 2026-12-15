/**
 * The presentational notices of the poster's cancel dialog (CancellationDialog),
 * moved here unchanged so the dialog stays under the component size limit
 * (src/test/componentSizeRatchet.test.ts). They compute nothing: every figure
 * is passed in by the dialog, which owns the quote, the fee and the cancel.
 */
import type { PosterCancelQuote } from "@/lib/posterCancelQuote";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
// formatPriceExact, not formatPrice: these show the fee arithmetic, and
// whole-dollar rounding made the lines stop adding up.
import { formatPriceExact as formatPrice } from "@/lib/format";

/**
 * Q2677 (audit 1102e row 15): what "Cancel job" reaches on a recurring job, read from poster_cancel_job
 * itself. It cancels ONLY the row it is given (UPDATE ... WHERE id = p_job_id; it never touches
 * parent_job_id or any other visit):
 *  - "visit": a booked visit (a jobs row with parent_job_id). Only that visit is cancelled. The series
 *    goes on: charge-recurring-visits counts a visit row of ANY status on a date as booked, so the date
 *    is never booked again, and every other date books as usual.
 *  - "series": the series itself (no parent_job_id, recurrence_days set). The parent is cancelled, and
 *    charge-recurring-visits never scans a cancelled parent (status not in (cancelled, disputed)), so no
 *    more visits are booked; a visit that is already booked is its own row and still goes ahead.
 */
export type CancelSeriesScope = "series" | "visit" | null;

export function cancelSeriesScope(row: { parent_job_id?: string | null; recurrence_days?: number[] | null } | null | undefined): CancelSeriesScope {
  if (!row) return null;
  if (row.parent_job_id) return "visit";
  return (row.recurrence_days?.length ?? 0) > 0 ? "series" : null;
}

/** "Thu, Nov 5" from a date_needed (YYYY-MM-DD, read as a local calendar day). */
export function visitDayLabel(dateNeeded: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateNeeded ?? "");
  if (!m) return "";
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    .toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Series scope — stated HERE, at the decision, instead of living permanently on the card (owner, 2026-08-24). */
export function CancelSeriesNotice({ scope, jobDate }: { scope: Exclude<CancelSeriesScope, null>; jobDate: string }) {
  const day = visitDayLabel(jobDate);
  return (
    <div
      className="rounded-ds-md p-3"
      data-testid="cancel-series-scope"
      style={{
        background: "hsl(var(--bark) / 0.06)",
        border: "0.5px solid hsl(var(--bark) / 0.22)",
      }}
    >
      <p className="text-ds-12 font-sans" style={{ color: "hsl(var(--ink-deep))" }}>
        {scope === "visit" ? (
          <><strong>This cancels only the visit on {day || "this day"}.</strong> The rest of the series goes on as planned.</>
        ) : (
          <><strong>This cancels the whole series.</strong> No more visits are booked. A visit that is already booked still goes ahead.</>
        )}
      </p>
    </div>
  );
}

/**
 * Fee summary callout — surfaces the exact dollar amount before the user taps
 * confirm so there's no ambiguity. The dialog shows it only when a non-zero
 * fee applies (hasHelper + late).
 */
export function CancelFeeCallout({ fee, crew, feeTier, helperName, strike }: { fee: number; crew: boolean; feeTier: string; helperName?: string; strike: boolean }) {
  // Design audit A CS1 (owner approved 11-08): a plain money ROW (label left, amount right, one meta line), not a
  // coloured box. The words are unchanged (owner 2026-10-25: no fee names, percentages or maths to members).
  return (
    <div data-cancel-money-row="helpr-time" className="border-b border-border py-3">
      <p className="font-sans font-semibold text-ds-13 text-foreground">
        <span className="font-bold text-ds-15 tabular-nums">${formatPrice(fee)}</span> for {crew ? "your hired Helprs'" : `${helperName || "your Helpr"}'s`} time
      </p>
      {/* Q2674 (audit 1102e row 7): the ONE row that says the amount for the Helpr's time and the strike; what comes
          back is Back to you, said once. */}
      <p className="text-ds-12 text-muted-foreground mt-0.5">
        {feeTier}{strike ? " · counts as a strike" : ""}
      </p>
    </div>
  );
}

/**
 * Boards 66/172 slice 2: "Back to you" is the SERVER's number (create-payment
 * cancel_quote -> _shared/posterCancelSplit.ts, the function
 * void-cancelled-payments refunds with). This screen never works it out: the
 * exact refund needs the charge's Stripe fee, its tax, any gift and a first
 * job's setup fee. No quote, no number: the refund notice carries the real one.
 */
/**
 * Audit 11-10 F268: the sheet said only "Your refund notice will show the exact amount." under a policy promising
 * "you see the exact amount here before you confirm", so the poster pressed the red button blind. With no number,
 * the line now says WHY there is none, by the server's reason; it still invents no amount.
 */
function unquotedBackToYou(reason: string | null): string {
  switch (reason) {
    case "not_in_escrow":
    case "no_payment":
      return "This job's payment isn't held in escrow, so there's nothing to refund from it. If your card is on hold for it, the hold is released.";
    case "earlier_refund":
      return "Part of this job was refunded earlier, so your refund notice will show the exact amount that comes back this time.";
    default:
      return "We couldn't work out your exact refund right now. Your refund notice will show it, within the hour of cancelling.";
  }
}

/**
 * FTU-1702: on a charged card, a refund is what was paid less the part of the card payment the card network keeps
 * (refundToPayerCents in void-cancelled-payments), so "Back to you" is a little less than the poster paid. Said in
 * words, never as a fee name or number (owner 2026-10-25: members see only what comes back).
 */
export const CARD_PART_NOT_RETURNED = "A small part of a card payment can't be returned to your card.";

export function CancelBackToYou({ quote, quoteLoading, backToYouCents, quoteFailed = false, onRetry, cardPartKept = false }: { quote: PosterCancelQuote | null; quoteLoading: boolean; backToYouCents: number | null; quoteFailed?: boolean; onRetry?: () => void; cardPartKept?: boolean }) {
  // Audit 11-21 (G4): the quote did not load. Say so with a way to try again (Confirm waits for it).
  if (quoteFailed) {
    return (
      <div className="border-b border-border py-3" data-testid="cancel-quote-failed" data-cancel-money-row="back-to-you" role="alert">
        <p className="font-sans font-semibold text-ds-13 text-foreground">We couldn&rsquo;t load what you&rsquo;d get back</p>
        <p className="text-ds-12 text-muted-foreground mt-0.5">Check your connection, then try again. You can cancel once it loads.</p>
        {onRetry && (
          <Button type="button" variant="outline" size="default" className="mt-2 rounded-full" onClick={onRetry}>Try again</Button>
        )}
      </div>
    );
  }
  return (
    <div
      className="border-b border-border py-3"
      data-testid="cancel-back-to-you"
      data-cancel-money-row="back-to-you"
      aria-live="polite"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-sans font-semibold text-ds-13 text-foreground">Back to you</p>
        {backToYouCents !== null && !quoteLoading ? (
          <p className="font-sans font-bold text-ds-15 tabular-nums text-foreground">${formatPrice(backToYouCents / 100)}</p>
        ) : null}
      </div>
      <p className="text-ds-12 text-muted-foreground mt-0.5">
        {quoteLoading
          ? "Working out your refund…"
          : backToYouCents !== null
            ? quote?.charge_state === "hold"
              // void-cancelled-payments runs hourly: it releases the hold / sends the refund.
              ? "Released from the hold on your card within the hour."
              : `Refunded to your card within the hour. Your bank may take a few days to show it.${cardPartKept ? ` ${CARD_PART_NOT_RETURNED}` : ""}`
            : quote?.unquoted_reason === "gift"
              ? "A gift card paid toward this job, so your refund notice will show what goes back to your card and to your gift balance."
              : unquotedBackToYou(quote?.unquoted_reason ?? null)}
      </p>
    </div>
  );
}

/** JOB-425 (Q4-60): a card only held at posting was never charged; say so up front, in the "Back to you" row style. */
export function CancelCardHeldRow() {
  return (
    <div className="border-b border-border py-3" data-testid="cancel-card-held" data-cancel-money-row="card-held">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-sans font-semibold text-ds-13 text-foreground">{wordInLang("jw.cx.yourCard", "Your card")}</p>
        <p className="font-sans font-bold text-ds-15 text-foreground">{wordInLang("jw.cx.notCharged", "Not charged")}</p>
      </div>
      <p className="text-ds-12 text-muted-foreground mt-0.5">{wordInLang("jw.cx.holdLetGo", "The hold on it is let go within about 10 minutes.")}</p>
    </div>
  );
}

/**
 * What the Helpr actually gets — the two things nothing else in the dialog
 * says, both traceable to code that runs.
 *
 * It used to promise "a $10 Helpr credit within 24 hours". No such credit
 * exists: `worker_protection_credits` was a never-built ledger, dropped on
 * 2026-08-30 (20260830072801_drop_unused_scaffold_tables), and
 * `poster_cancel_job` (20260830010000) issues nothing of the kind. What it DOES
 * do, in the same transaction as the cancellation, is INSERT the Helpr's
 * notification ("Job cancelled — you'll be compensated"); the hourly
 * `void-cancelled-payments` cron (:10, 20260829010000) then transfers their
 * share of the fee via payHelperCancellationFee. So this states those two, and
 * nothing else.
 *
 * The dialog gates it on the FEE, not on `hoursUntilJob < 24 && >= 0` as
 * before: the ladder charges 50% at negative hours too (a job cancelled after
 * its start time), and the old window excluded exactly that case — the one
 * where the Helpr has already given up their day.
 */
export function CancelHelprToldAndPaid({ helperName }: { helperName?: string }) {
  // Design audit A CS1 (owner approved 11-08): one quiet line under the money rows, not a green box. Words unchanged.
  return (
    <p data-cancel-helpr-told="" className="font-sans text-ds-12 text-muted-foreground">
      <span className="font-semibold text-foreground">Your Helpr is told, and paid.</span>{" "}
      {helperName || "Your Helpr"} is notified the moment you confirm, and their pay for their time comes out of that amount and is sent to them automatically within the hour.
    </p>
  );
}

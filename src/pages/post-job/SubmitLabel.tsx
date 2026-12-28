// formatPriceExact, not formatPrice: this button quotes the typed price, cents included.
import { formatPriceExact } from "@/lib/format";
import "@/lib/i18n/enPostJob";
import { t } from "@/lib/i18n/language";

/**
 * The words on the price step's button: what it does, then the price the poster typed (moved out of FormStep, size limit).
 *
 * JPO-14 (audit 12-27): the label was truncated and the price never shrank, so at 320 a repeating job with a bonus read
 * only "· $120 a visit + $20 urgent", its word 0 px wide. Now the price goes on a second line under the word on a small
 * phone (and at any phone width when it carries "a visit" or a bonus); the button is 60px tall, so two lines fit.
 *
 * The number is the budget the poster typed, the same as the field (owner 2026-10-01: "It all needs to be the same
 * number"); the fee breakdown and the exact charge are on Review, before any payment.
 */
export function SubmitLabel({ label, price, isRecurring = false, urgentFee = 0 }: {
  label: string;
  /** The typed budget, or 0 to show the words alone (Get quotes, a form not ready yet). */
  price: number;
  isRecurring?: boolean;
  urgentFee?: number;
}) {
  const long = isRecurring || urgentFee > 0;
  return (
    <span
      data-submit-label=""
      className={`inline-flex max-w-full min-w-0 items-center justify-center gap-x-1 leading-tight max-[374px]:flex-col ${price > 0 && long ? "max-sm:flex-col" : ""}`}
    >
      <span className="min-w-0 whitespace-normal text-center">{label}</span>
      {price > 0 && (
        <span className="font-sans font-bold tabular-nums shrink-0 text-ds-16" style={{ letterSpacing: "-0.01em" }}>
          <span aria-hidden className={`max-[374px]:hidden ${long ? "max-sm:hidden" : ""}`}>· </span>
          ${formatPriceExact(price)}{isRecurring ? ` ${t("postJob.ctaPerVisit")}` : ""}
          {/* Audit 11-21 (G2): the bonus is named beside the typed price, so the sum is Review's total. */}
          {urgentFee > 0 && <span data-testid="post-job-cta-urgent">{` ${t("postJob.ctaUrgent", { amount: formatPriceExact(urgentFee) })}`}</span>}
        </span>
      )}
    </span>
  );
}

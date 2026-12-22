import { Link } from "react-router-dom";
import { MoneyNote } from "@/components/money/MoneyNote";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMoneyPages";
import { CHARGEBACK_HELPER_MONEY, CHARGEBACK_POSTER_BODY, PAYMENT_PROBLEM_COPY, cardPaymentProblem } from "@/lib/jobPaymentCardState";

/**
 * The expanded card's word on a money problem the job status cannot show
 * (Q360): a card's bank took the payment back, or the card was declined.
 *
 * ONE component on BOTH tabs, with the same title. JOB-477: on a chargeback the
 * poster reads what they can do and the Helpr reads whether the money is held
 * or was taken back, and what happens next. Renders nothing when `cardPaymentProblem` finds none.
 */
export function PaymentProblemNotice({ job, posterJobId }: {
  job: { payment_status?: string | null; status?: string | null };
  /** FTU-0414: the poster's own job: a declined payment offers "Pay again" (the job page's Pay to post checkout), a
   *  chargeback Helpr support. The Helpr's card passes none (the words stay the same on both sides). */
  posterJobId?: string;
}) {
  const { t } = useLanguage();
  const problem = cardPaymentProblem(job);
  if (!problem) return null;
  const copy = PAYMENT_PROBLEM_COPY[problem];
  // Board 145: a plain card (title + one line), then the money state in the
  // one money note. Rust only on the money note; no warning icon in rust.
  return (
    <div role="status" data-payment-problem={problem} className="space-y-2">
      <div
        className="rounded-2xl px-4 py-3"
        // Inline, not `bg-card`: the T2 card rule makes every .bg-card border
        // transparent (!important).
        style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
      >
        <p className="font-sans font-bold text-ds-15 leading-snug text-foreground">{copy.title}</p>
        <p className="mt-0.5 text-ds-13 text-muted-foreground leading-snug">
          {problem === "chargeback" && posterJobId ? wordInLang("mny.pp.chargebackPosterBody", CHARGEBACK_POSTER_BODY)
            : problem === "chargeback" ? wordInLang("mny.pp.chargebackHelperBody", copy.body) : copy.body}
        </p>
      </div>
      {problem === "chargeback" && !posterJobId ? <MoneyNote>{wordInLang("mny.pp.chargebackHelperMoney", CHARGEBACK_HELPER_MONEY)}</MoneyNote>
        : copy.money ? <MoneyNote>{copy.money}</MoneyNote> : null}
      {/* FTU-0414: one next step. A declined payment: the poster pays again (the same /post-job?rebook= checkout the
          job page's "Pay to post" opens). A bank taking the payment back: Helpr support. */}
      {problem === "failed" && posterJobId ? (
        <Link
          to={`/post-job?rebook=${encodeURIComponent(posterJobId)}`}
          className="inline-flex items-center min-h-11 text-ds-14 font-semibold underline underline-offset-2"
          style={{ color: "hsl(var(--primary))" }}
          data-payment-problem-action="pay-again"
        >
          {t("mny.pp.payAgain")}
        </Link>
      ) : problem === "chargeback" && posterJobId ? (
        <Link
          to="/support"
          className="inline-flex items-center min-h-11 text-ds-14 font-semibold underline underline-offset-2"
          style={{ color: "hsl(var(--primary))" }}
          data-payment-problem-action="support"
        >
          {t("mny.pp.support")}
        </Link>
      ) : null}
    </div>
  );
}

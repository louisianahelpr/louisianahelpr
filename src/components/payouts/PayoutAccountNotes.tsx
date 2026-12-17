import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Clock, Loader2 } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang, t } from "@/lib/i18n/language";
import { formatUsd } from "@/components/money/MoneyNote";
import { payoutFailureWords } from "@/components/money/payoutProblems";
import type { PayoutAccountState } from "@/components/payouts/payoutAccountState";
import "@/lib/i18n/enMoneyTiles";

type OpenFailure = { amount_cents: number; failure_code: string | null };

/** One state line of the payout card: icon, bold title, plain body (the same look as PayoutSetupForm's own states). */
function Note({ icon, iconColor, title, children, state }: { icon: typeof AlertCircle; iconColor: string; title: string; children: ReactNode; state: string }) {
  const Icon = icon;
  return (
    <div data-payout-state={state} className="flex items-start gap-3">
      <Icon className="w-5 h-5 shrink-0 mt-0.5" style={{ color: iconColor }} aria-hidden />
      <div>
        <p className="font-display font-bold leading-tight text-ds-16" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
          {title}
        </p>
        {children}
      </div>
    </div>
  );
}

const body = "font-sans mt-1 text-ds-13";
const quiet = { color: "hsl(var(--olivewood) / 0.8)" };

/**
 * The payout card's states that PayoutSetupForm had no words for (fix queue 12-3, Q1-21):
 *  - JOB-324: Stripe closed (rejected) the account, or is reviewing it. Before, both read "Checking your bank" forever.
 *  - JOB-328: payouts on, but Stripe wants one more thing before its deadline. Before, "Payouts are on" sat next to
 *    "That bank didn't connect" with no button.
 *  - JOB-326: an open payout failure. Before, the card kept saying "Payouts are on" for the bank that sent it back.
 *    Shown with payouts off too (Stripe often turns them off after a failure), so the card matches the red card on top.
 * The buttons stay in PayoutSetupForm (each opens live Stripe, and the press sweep's never-press list names them).
 */
export function PayoutAccountNotes({ acct, setupPaused, failures, bankLast4, deadline }: {
  acct: PayoutAccountState;
  setupPaused: boolean;
  failures: OpenFailure[];
  bankLast4: string | null;
  deadline: number | null | undefined;
}) {
  const latest = failures[0] as OpenFailure | undefined; // JOB-326 review: also with payouts off since the failure
  const words = latest ? payoutFailureWords(latest.failure_code) : null;
  const dueDate = deadline
    ? new Date(deadline * 1000).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" })
    : null;
  return (
    <>
      {/* Board 87 CHECKING: everything is in and Stripe has not turned payouts on yet (nothing to do but wait). */}
      {acct.checking && !acct.underReview && (
        <div data-payout-checking className="flex items-start gap-3">
          <Loader2 className="w-5 h-5 shrink-0 mt-0.5 motion-safe:animate-spin" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden />
          <div>
            <p className="font-display font-bold leading-tight text-ds-16" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
              {wordInLang("mny.ps.checkingTitle", "Checking your bank")}
            </p>
            <p className={body} style={quiet}>
              {wordInLang("mny.ps.checkingBody", "This usually takes a few minutes, sometimes a day. Money you earn meanwhile is kept for you.")}
            </p>
          </div>
        </div>
      )}

      {latest && (
        <Note state="payout-failed" icon={AlertCircle} iconColor="hsl(var(--destructive-ink))" title={t("mt.pf.title")}>
          <p className={body} style={quiet}>
            {bankLast4
              ? wordInLang("mny.ps.pfBody", `${formatUsd(latest.amount_cents)} came back from bank ending ${bankLast4}.`, { amount: formatUsd(latest.amount_cents), last4: bankLast4 })
              : wordInLang("mny.ps.pfBodyNoBank", `${formatUsd(latest.amount_cents)} came back from your bank.`, { amount: formatUsd(latest.amount_cents) })}
            {words ? ` ${words}` : ""} {wordInLang("mny.ps.pfFix", "Fix your bank on Stripe so it can be sent again.")}
          </p>
        </Note>
      )}

      {!setupPaused && acct.closedByStripe && (
        <Note state="closed-by-stripe" icon={AlertCircle} iconColor="hsl(var(--amber-solid))" title={wordInLang("mny.ps.closedTitle", "Stripe closed this payout account")}>
          <p className={body} style={quiet}>
            {wordInLang("mny.ps.closedBody", "Set up a new one so your pay can reach you. Money you earn meanwhile is kept for you.")}
          </p>
        </Note>
      )}

      {acct.underReview && (
        <Note state="under-review" icon={Clock} iconColor="hsl(var(--olivewood) / 0.7)" title={wordInLang("mny.ps.reviewTitle", "Stripe is reviewing your account")}>
          <p className={body} style={quiet}>
            {wordInLang("mny.ps.reviewBody", "This can take a few days. Money you earn meanwhile is kept for you.")}
          </p>
          <Link to="/help" className="link-standard tap-44 inline-block mt-1 text-ds-12 font-semibold">
            {wordInLang("mny.ps.reviewHelp", "Questions? Talk to a real person")}
          </Link>
        </Note>
      )}

      {!setupPaused && acct.stripeWantsMore && (
        <Note state="stripe-wants-more" icon={AlertCircle} iconColor="hsl(var(--amber-solid))" title={wordInLang("mny.ps.graceTitle", "Stripe needs one more thing")}>
          <p className={body} style={quiet}>
            {wordInLang("mny.ps.graceBody", "Your payouts are on for now. Finish this before Stripe pauses them.")}
            {dueDate ? ` ${wordInLang("mny.ps.graceDue", `Due by ${dueDate}.`, { date: dueDate })}` : ""}
          </p>
        </Note>
      )}
    </>
  );
}

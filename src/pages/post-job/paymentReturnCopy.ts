// The words the checkout-return screen (PaymentSuccess) is allowed to say for
// each confirmation state. Pure functions of the state, split out of the page
// so the page stays under its size baseline; the claim logic that decides the
// state stays in PaymentSuccess.tsx.
import "@/lib/i18n/enPostJob";
import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { CARD_HOLD_COPY } from "../../../supabase/functions/_shared/cardHoldCopy";

// bank_pending (fix queue 12-03 JOB-097, FTU-0267): a bank (ACH) Checkout finished and the job holds its
// PaymentIntent, but the bank has not settled (jobAwaitsBankPayment). Not an error, so not "unknown".
export type ConfirmState = "checking" | "held" | "not_held" | "unknown" | "not_yours" | "bank_pending";

/** Why we ended up in `unknown` — changes only the explanatory sentence. */
// ME-041 (lh-money-escrow, 2026-09-04): "moved" was declared here but nothing
// in the page ever assigned it — dead since whenever it was added.
export type UnknownReason = "no-reference" | "unreachable" | "not-found" | "pending";

/**
 * Board 56's "Your job is live" says two things: the payment is held AND
 * Helprs can find the job. `live` carries the second half: the job is still
 * open (Posted stage), not already paid out, and not a direct offer to one
 * Helpr (lh-money-escrow review 2026-10-21). A held payment on a job past
 * that point says only what is true about the money.
 */
/**
 * JOB-102 / JOB-104 (audit 12-03): two held-or-not cases say something else.
 *   offer     a held direct offer: sent to one Helpr, not live for everyone, and not just "Payment confirmed".
 *   released  a card hold released because nobody was hired: nothing failed and nothing was charged.
 */
export type PaymentVariant = "offer" | "released" | null;

export function paymentPageTitle(state: ConfirmState, live: boolean, variant: PaymentVariant = null): string {
  if (state === "held" && variant === "offer") return "Offer sent — Helpr";
  if (state === "not_held" && variant === "released") return "Card not charged — Helpr";
  return state === "held"
    ? live ? "Your job is live — Helpr" : "Payment confirmed — Helpr"
    : state === "not_held"
      ? "Payment not completed — Helpr"
      : state === "checking"
        ? "Confirming payment — Helpr"
        : state === "not_yours"
          ? "Different account — Helpr"
          : state === "bank_pending"
            ? t("postJob.ret.bankTabTitle")
            : "Payment status unconfirmed — Helpr";
}

// JOB-123: headings carry no trailing period ("Your job is live" never did).
export function paymentHeading(state: ConfirmState, live: boolean, variant: PaymentVariant = null): string {
  if (state === "held" && variant === "offer") return wordInLang("pd.h.offer", "Your offer is sent");
  if (state === "not_held" && variant === "released") return wordInLang("pd.h.released", CARD_HOLD_COPY.releasedTitle);
  return state === "held"
    ? live ? wordInLang("pd.h.live", "Your job is live") : wordInLang("pd.h.confirmed", "Payment confirmed")
    : state === "checking"
      ? wordInLang("pd.h.checking", "Confirming your payment…")
      : state === "not_held"
        ? wordInLang("pd.h.notHeld", "Your payment didn't go through")
        : state === "not_yours"
          ? wordInLang("pd.h.notYours", "This payment belongs to a different account")
        : state === "bank_pending" ? t("postJob.ret.bankHeading")
          // V-292 (fix queue 12-03 Q3-20): not knowing is not a failure, so the heading is calm.
          : t("postJob.ret.unknownHeading");
}

// FTU-0268 (fix queue 12-03): these used to say "open your posted jobs to check the job's payment status", but
// Posts never shows a job that isn't paid yet (neverPaidStatuses.ts), so a poster looked and found nothing. A paid
// job does show there, so that is what they say now.
export function unknownPaymentBody(reason: UnknownReason): string {
  // V-292 / V-293: no "reference" jargon; says the payment may have gone through and what to check.
  return reason === "no-reference"
    ? t("postJob.ret.unknownNoRefCalm")
    : reason === "not-found"
      ? t("postJob.ret.unknownNotFound")
    : reason === "pending"
      ? t("postJob.ret.unknownPending")
      : t("postJob.ret.unknownUnreachable");
}

/** JOB-097: the body under "Your bank payment is on its way". */
export function bankPendingBody(): string {
  return t("postJob.ret.bankBody");
}

/** FTU-0268: the body under "Your payment didn't go through". The retry is Post a job's draft card, not Posts. */
export function notHeldBody(): string {
  return t("postJob.ret.notHeldBody");
}

/**
 * V-296 (visual audit 12-3): "Please don't pay again." was buried mid-paragraph in small grey text. The page draws it
 * bold on a line of its own above the rest; this splits it out of a body (English or Spanish), or leaves the body whole.
 */
const DONT_PAY_AGAIN = /(Please don't pay again\.|Por favor no pague otra vez\.)\s*/;
export function splitDontPayAgain(body: string): { lead: string | null; rest: string } {
  const m = DONT_PAY_AGAIN.exec(body);
  if (!m) return { lead: null, rest: body };
  return { lead: m[1], rest: (body.slice(0, m.index) + body.slice(m.index + m[0].length)).trim() };
}

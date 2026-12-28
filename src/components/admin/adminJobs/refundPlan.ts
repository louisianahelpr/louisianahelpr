/**
 * ADM-01/02 (audit 2026-12-27): what the amount an admin typed really means. The box used to be read with Number(), and
 * 0, a minus amount or a typo fell through to "no amount", which was the full refund. Now an empty box is the only thing
 * that means everything, and anything that isn't a clear amount is refused with the reason. The server decides again
 * (supabase/functions/_shared/adminRefundRequest.ts); this only says it before the button is pressed.
 */
import { parseDollarsToCents } from "../adminShopsOrdersWords";

export interface RefundQuote {
  chargedCents: number;
  /** The most that can still go back, after the card fee and every earlier refund. */
  refundableCents: number;
  alreadyRefundedCents: number;
  refunds: Array<{ amountCents: number; at: string | null }>;
}

export type RefundPlan =
  | { kind: "none"; why: string | null }
  | { kind: "part"; cents: number; repeats: boolean }
  | { kind: "all"; cents: number };

export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export function refundPlan(text: string, quote: RefundQuote | null, paidOut: boolean): RefundPlan {
  if (!quote) return { kind: "none", why: null };
  const typed = text.trim();
  if (typed === "") return paidOut ? { kind: "none", why: null } : { kind: "all", cents: quote.refundableCents };
  const cents = parseDollarsToCents(typed.replace(/,(?=\d{3}(\D|$))/g, ""));
  if (cents === null) return { kind: "none", why: "Enter an amount above $0.00, like 20 or 20.50." };
  if (cents > quote.refundableCents) return { kind: "none", why: `The most you can send back is ${usd(quote.refundableCents)}.` };
  if (cents === quote.refundableCents) {
    return { kind: "none", why: paidOut
      ? `Enter less than ${usd(quote.refundableCents)}. The Helpr was already paid, so this can only be part of it.`
      : `That is everything that is left. To send it all back, leave the box empty.` };
  }
  return { kind: "part", cents, repeats: quote.refunds.some((r) => r.amountCents === cents) };
}

/** What create-payment is asked for: an amount and what the window showed, or everything at the amount on the button. */
export function refundRequest(plan: RefundPlan, quote: RefundQuote | null, sameAgain: boolean): Record<string, unknown> | null {
  if (!quote || plan.kind === "none") return null;
  if (plan.kind === "all") return { everything: true, expectedCents: plan.cents };
  return { amountCents: plan.cents, alreadyRefundedCents: quote.alreadyRefundedCents, ...(sameAgain ? { sameAgain: true } : {}) };
}

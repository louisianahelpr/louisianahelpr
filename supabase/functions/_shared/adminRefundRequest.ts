// adminRefundRequest: what an admin asked create-payment's admin_refund_general to send back (ADM-01, ADM-02).
//
// The rule used to be "no amount means everything", and the refund window sent no amount for 0, a minus amount or a
// typo, so each of those refunded the whole job and cancelled it. Now the server decides on what was said, never on
// what is missing: a part refund is a whole number of cents above zero, and everything is `everything: true`.
//
// Zero imports on purpose: the edge harness points at the real module.

export type AdminRefundAsk =
  | { ok: true; kind: "part"; cents: number; seenRefundedCents: number | null; sameAgain: boolean }
  | { ok: true; kind: "all"; expectedCents: number | null }
  | { ok: false; error: string };

const wholeCents = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** `helprFault`: a Helpr-at-fault refund is always everything back, and says so itself. */
export function parseAdminRefundAsk(body: Record<string, unknown>, helprFault = false): AdminRefundAsk {
  const { amountCents, everything, expectedCents, alreadyRefundedCents, sameAgain } = body;
  // `undefined` is "not sent". null is a number the sender could not read (JSON turns NaN into null).
  if (amountCents !== undefined) {
    if (everything !== undefined && everything !== false) {
      return { ok: false, error: "Send one amount or everything, not both. No money was moved." };
    }
    if (!wholeCents(amountCents) || amountCents === 0) {
      return { ok: false, error: "That refund amount can't be used. Enter an amount above $0.00. No money was moved." };
    }
    return {
      ok: true, kind: "part", cents: amountCents,
      seenRefundedCents: wholeCents(alreadyRefundedCents) ? alreadyRefundedCents : null,
      sameAgain: sameAgain === true,
    };
  }
  if (everything !== true && !helprFault) {
    return { ok: false, error: "Enter the amount to refund, or choose to refund everything. No money was moved. If you don't see that choice, reload this page." };
  }
  if (expectedCents !== undefined && !wholeCents(expectedCents)) {
    return { ok: false, error: "That refund amount can't be used. Reload this page and try again. No money was moved." };
  }
  return { ok: true, kind: "all", expectedCents: wholeCents(expectedCents) ? expectedCents : null };
}

export interface ListedRefund { amount?: number | null; status?: string | null }

/** Stripe's own list decides: a refund that went through or is on its way. */
const sentCents = (refunds: ListedRefund[]): number[] =>
  refunds.filter((r) => r.status === "succeeded" || r.status === "pending").map((r) => Number(r.amount ?? 0));

/** Why a part refund on top of earlier ones is not sent, or null when it may go. */
export function repeatRefundRefusal(ask: AdminRefundAsk, refunds: ListedRefund[]): { error: string; alreadyRefundedCents: number; repeat: true } | null {
  if (!ask.ok || ask.kind !== "part") return null;
  const sent = sentCents(refunds);
  const total = sent.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const refuse = (error: string) => ({ error, alreadyRefundedCents: total, repeat: true as const });
  if (ask.seenRefundedCents !== total) {
    return refuse(`${usd(total)} was already refunded on this job. Look at the refunds listed here before you send another. No money was moved now.`);
  }
  if (sent.includes(ask.cents) && !ask.sameAgain) {
    return refuse(`A refund of ${usd(ask.cents)} already went out on this job. To send the same amount again, tick the box that says so. No money was moved now.`);
  }
  return null;
}

/** Why a full refund whose button named another amount is not sent, or null when it may go. */
export function amountChangedRefusal(ask: AdminRefundAsk, remainingCents: number): { error: string; refundableCents: number } | null {
  if (!ask.ok || ask.kind !== "all" || ask.expectedCents === null || ask.expectedCents === remainingCents) return null;
  return {
    error: `The amount left to refund changed. It is ${usd(remainingCents)} now. Check it and try again. No money was moved.`,
    refundableCents: remainingCents,
  };
}

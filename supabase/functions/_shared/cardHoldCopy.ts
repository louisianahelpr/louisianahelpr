/**
 * Q2399: every member-facing sentence about a card hold, in one place, shared
 * by the edge functions (_shared/cardHold.ts, the webhook) and the app
 * (PaymentSuccess, the posted-job card). Pure: no Deno, no network.
 * Names no fee but the one-time $2 setup fee (owner 2026-10-25), and that one it
 * explains (owner 2026-10-30: once per account, ever); every amount is the whole hold.
 */
/**
 * Whole dollars when the hold is whole ("$40", audit 2026-10-28 F17: "$40.00" on a $40 job, where every job card
 * says "$40"); cents only when there are some ("$136.40"). Never rounded: the sum is the real hold.
 */
export function holdDollars(cents: number): string {
  const c = Math.max(0, Math.round(Number(cents) || 0));
  const fraction = c % 100 !== 0;
  return `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: fraction ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/**
 * A hold that carries the setup fee says so, and that it is paid once: a new poster with two
 * holds sees $2 inside both, and the second hire is charged $2 less (cardHold.ts). Empty when
 * the hold carries no fee.
 */
// JOB-113 (audit 12-03): the fee's "once" clause used to hang off the main sentence with a colon ("...and you pay the
// $2 once: if it's already paid by then, you're charged $50"), three colons in one Stripe-page sentence. It is its
// own short sentence now.
function setupFeeNote(feeCents: number): { including: string; once: string } {
  if (!(feeCents > 0)) return { including: "", once: "" };
  const fee = holdDollars(feeCents);
  return {
    including: `, including the one-time ${fee} setup fee`,
    once: ` The ${fee} setup fee is charged once per account.`,
  };
}

/** Every member-facing sentence about a hold, in one place. */
export const CARD_HOLD_COPY = {
  /**
   * The post-a-job money promise with the switch on (audit 11-10 F299): the price step, the review step and the
   * Stripe page said three different things ("isn't charged", "a bank payment is charged", "Pay $25"). ONE sentence
   * on both steps; `checkout` is its Stripe-page form, under the Pay button, with the real hold.
   */
  // Audit 11-21 (G3): "held until a Helpr accepts" (here), "isn't charged until a Helpr accepts" (the job page)
  // and "saved; we'll hold it about 4 days before" (payment success) read as three promises. The one true line on
  // every screen: you're only charged when you hire (held now, or saved and held later for a job far out).
  // FTU-0286 / JOB-114 (audit 12-03): every hold line ends the same way, "until you approve the work" (escrowTiming.ts).
  // Review shows `postPromiseCharge` alone, since its card or pay button says the hold once.
  // JOB-112 (owner 12-22): bank is offered only 7 or more days out and its refund is less the processing cost, so the
  // plain lines name no bank, and the `Bank` pair is said only where the payment page shows it (bankPayShown).
  postPromise: "You're only charged when you hire a Helpr. The money is held until you approve the work.",
  postPromiseCharge: "You're only charged when you hire a Helpr.",
  postPromiseBank: "Pay by card and you're only charged when you hire a Helpr. Pay by bank and it's charged when you post, and a refund is less the processing cost. Either way the money is held until you approve the work.",
  postPromiseChargeBank: "Pay by card and you're only charged when you hire a Helpr. Pay by bank and it's charged when you post, and a refund is less the processing cost.",
  /**
   * JOB-099 (audit 12-03): a gift card that covers part of the job. With the hold on, the rest is held on the card and
   * charged at the hire like any other job (`giftRestHeld`); with it off, the rest is charged at posting (`giftRest`).
   */
  giftRestHeld: "Your gift card pays first. You're only charged for the rest when you hire a Helpr. The money is held until you approve the work.",
  giftRestHeldBank: "Your gift card pays first. Pay the rest by card and you're only charged when you hire a Helpr. Pay it by bank and it's charged when you post, and a refund is less the processing cost.",
  giftRest: "Your gift card pays first. Anything left is charged when you post, and held until you approve the work.",
  checkout: (amountCents: number, feeCents = 0, bankShown = false) => {
    const note = setupFeeNote(feeCents);
    const rest = bankShown
      ? "Paying by bank? It's charged now, your job goes live when it arrives, and a refund is less the processing cost. Either way, the money is held until you approve the work."
      : "The money is held until you approve the work.";
    return `Your card is held for ${holdDollars(amountCents)}${note.including}, not charged. You're only charged when you hire a Helpr.${note.once} ${rest}`;
  },
  heldTitle: "Your card is on hold",
  held: (amountCents: number, feeCents = 0) => {
    const note = setupFeeNote(feeCents);
    return `Your card is on hold for ${holdDollars(amountCents)}${note.including}. You're only charged when you hire someone.${note.once}`;
  },
  scheduledTitle: "Your card is saved",
  scheduled: (amountCents: number, feeCents = 0) => {
    const note = setupFeeNote(feeCents);
    return feeCents > 0
      ? `Your card is saved. We'll hold ${holdDollars(amountCents)} about 4 days before the job${note.including}. You're only charged when you hire someone.${note.once}`
      : `Your card is saved. We'll hold ${holdDollars(amountCents)} about 4 days before the job, and you're only charged when you hire someone.`;
  },
  releasedTitle: "Your card was not charged",
  // JOB-127 (audit 12-03): many banks keep showing a cancelled authorization as pending for a few days.
  released: (title: string) =>
    `Nobody was hired for "${title}", so we released the hold on your card. You weren't charged. Your bank may show it as pending for a few days before it drops off.`,
  failedTitle: "Your card hold didn't go through",
  // JOB-095: each one names the button the job's page really has ("Pay to post"); there is no update-card or confirm control.
  failed: (title: string) => `We couldn't hold your card for "${title}", so nobody can be hired yet. Open the job and tap Pay to post to use another card.`,
  /** Stripe refused the capture at the hire: the hold is released, so nothing was charged. */
  captureRefusedTitle: "Your payment didn't go through",
  captureRefused: (title: string) =>
    `We couldn't charge your card for "${title}", so the hire didn't go through. Your card was not charged and the hold is released. Open the job and tap Pay to post to pay again.`,
  confirmTitle: "Confirm your card",
  confirm: (title: string) => `Your bank needs you to confirm your card for "${title}" before you can hire. Open the job and tap Pay to post to pay with your card again.`,
  /** JOB-110: a held card Stripe lets go of soon. The job stays listed; the button is the job page's "Confirm your card". */
  reconfirmTitle: "Confirm your card to keep your job listed",
  reconfirm: (title: string) =>
    `The hold on your card for "${title}" ends in about 2 days. Open the job and tap Confirm your card to hold the same amount again. The old hold is released and you're only charged when you hire someone.`,
  reconfirmCheckout: (amountCents: number) =>
    `This replaces the ${holdDollars(amountCents)} hold on your card, which ends soon. You're not charged now. You're only charged when you hire a Helpr.`,
  reconfirmLine: (title: string) => `Your card hold for ${title}`,
  helprWaitingTitle: "Waiting on payment",
  helprWaiting: (title: string) =>
    `"${title}" is waiting on payment from the person who posted it. We've let them know, and we'll tell you when you can accept.`,
  helprReadyTitle: "You can accept now",
  helprReady: (title: string) => `The payment for "${title}" is ready. You can accept the job now.`,
};


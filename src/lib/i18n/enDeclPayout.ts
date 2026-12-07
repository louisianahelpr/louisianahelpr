/**
 * Declutter's seller payout words in English (audit 11-20 night Low 6): the payout prompt above the sell screens and
 * the Selling tab, the payout line on a handed-over order card, and the payout status words. Its own small catalog
 * because the prompt also draws on the Sell and Move screens, which load neither enDeclutter nor enDeclSell: each
 * file that draws these words imports this one, so they are loaded wherever they show. Spanish: esDeclPayout.ts.
 * These words send nobody to payout setup themselves: SellerPayoutPrompt and FailedPayoutLink draw the links, and
 * both read usePayoutSetupBlock().
 */
import { addEnglish } from "./enRegistry";

export const enDeclPayout = {
  "dpo.promptTitle": "Add your bank to get your {amount}.",
  "dpo.setUp": "Set up payouts",
  "dpo.youSold": "You sold {items}.",
  "dpo.heldSafely": "We hold the money safely until you add your bank with Stripe. It takes about 5 minutes.",
  "dpo.two": "{a} and {b}",
  "dpo.three": "{a}, {b} and {c}",
  "dpo.more": "{a}, {b} and {n} more",
  "dpo.check": "Check your payouts",
  "dpo.gets": "You get {amount}{parts}",
  "dpo.paidOn": "{gets}, paid on {day}.",
  "dpo.heldProblem": "It's held while Louisiana Helpr looks at the problem.",
  "dpo.waitsRefund": "It waits until the refund request is settled.",
  "dpo.onceSetup": "{gets} once you set up payouts.",
  "dpo.onceReady": "{gets} once your payout account is ready.",
  "dpo.refundHold": "It's on hold until the buyer's refund goes through.",
  "dpo.final": "The sale is final, so we send it next.",
  "dpo.after24": "{gets}, paid 24 hours after the handover unless the buyer asks for a refund.",
  "dpo.onUnlessLook": "{gets}, paid on {day} unless the buyer asks Louisiana Helpr to look.",
  "dpo.onUnlessRefund": "{gets}, paid on {day} unless the buyer asks for a refund.",
  "dpo.st.pending": "We send it once the sale is final: 24 hours after the handover, unless the buyer asks for a refund.",
  "dpo.st.failed": "Your payout didn't go through yet. We'll try again on our own. If it still doesn't arrive, message Support.",
  "dpo.st.succeeded": "Sent to your bank through Stripe. A first payout can take 7 to 14 days. After that, it usually shows in about 2 business days.",
  "dpo.st.nothing_due": "Nothing to pay out.",
  "dpo.st.held_for_review": "On hold while Louisiana Helpr checks this payout. If it doesn't arrive soon, message Support.",
  "dpo.st.settled_by_hand": "Paid to you by Louisiana Helpr.",
  "dpo.st.unknown": "If you have a question about this payout, message Support.",
  "dpo.st.gaveUp": "Your payout didn't go through and we've stopped trying. Message Support and we'll look into it.",
  "dpo.st.failedUnknown": "Your payout didn't go through yet. Check that your payout account is set up. If it still doesn't arrive, message Support.",
  "dpo.none.refunded": "Nothing to pay out: the buyer was refunded for this sale.",
  "dpo.none.debt": "Nothing to pay out: this sale covered an amount you owed from an earlier refund.",
  "dpo.none.rest": "Nothing to pay out: the buyer's refund took the rest of this sale.",
  "dpo.br.owed": "{amount} you owed",
  "dpo.br.afterRefund": "after the {refund} refund",
  "dpo.br.afterRefundAnd": "after the {refund} refund and {owed}",
  "dpo.br.delivery": "{items} + {rate} delivery",
  "dpo.br.minus": "{parts} minus {owed}",
  // DEC-210 / FTU-0974 (audit 12-03): the payout prompt after a Helpr takes a delivery. Nobody hired them and it is
  // not a job, and the ID check already ran at accept, so these words name neither.
  "dpo.hiredDelivery.title": "Delivery booked. Add your bank to get paid.",
  "dpo.hiredDelivery.body": "It's yours. Stripe adds your bank in one short step, a few minutes, once. Your pay for this delivery is held safely until then.",
  "dpo.hiredDelivery.pausedTitle": "Delivery booked.",
  "dpo.hiredDelivery.pausedBody": "It's yours. Your pay for this delivery is held safely until your payout account is ready.",
  "dpo.soldTitle": "You sold {items}. Add your bank to get your {amount}.",
  "dpo.whatSetupAsks": "We hold the money safely until you add your bank. Stripe, our payment partner, asks for your name, birthday, address, the last 4 of your Social Security number and your bank. It takes about 5 minutes. We send it once the sale is final.",
  "dpo.addBank": "Add my bank with Stripe",
  "dpo.opening": "Opening Stripe…",
  "dpo.onceChecked": "{gets} as soon as Stripe finishes checking your bank.",
  "dpo.checkingTitle": "Stripe is checking your bank",
  "dpo.checkingBody": "You sold {items}. Your {amount} goes out as soon as Stripe finishes. Nothing to do.",
  "dpo.checkingBodyNoItems": "Your {amount} goes out as soon as Stripe finishes. Nothing to do.",
  "dpo.splitNowLater": "{ready} of it is ready to send. The other {later} comes after the handovers.",
  "dpo.allAfterHandover": "All of it comes after the handovers.",
  "dpo.splitNowLaterOne": "{ready} of it is ready to send. The other {later} comes after the handover.",
  "dpo.allAfterHandoverOne": "All of it comes after the handover.",
  // JOB-176 (+FTU-0317, FTU-1435): the separate ID step after a job hire (payout setup is the bank only).
  "dpo.hiredId.line": "Before you head out, Stripe also checks a photo ID and a selfie. It takes about 2 minutes, once.",
  "dpo.hiredId.verify": "Verify my ID",
  "dpo.hiredId.step": "Verify your ID with Stripe",
  "dpo.hiredId.stepDetail": "A photo ID and a selfie before you head out. About 2 minutes, once.",
} as const;

addEnglish(enDeclPayout);

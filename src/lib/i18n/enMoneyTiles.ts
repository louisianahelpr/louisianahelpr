/**
 * The money tiles' words in English (F260q): HomeMoneyTiles.tsx (Home's strip and the head of You › Money). One panel's
 * words, imported by that panel only, so they are inlined into its chunk (Q178). Money meaning must match es exactly.
 * Importing this file registers them with t() (enRegistry.ts). Spanish: esMoneyTiles.ts.
 */
import { addEnglish } from "./enRegistry";

export const enMoneyTiles = {
  "mt.kept": "Kept for you",
  "mt.addPayout": "Kept for you until you add your bank",
  "mt.payoutsOff": "Kept for you until Stripe turns on your payouts",
  "mt.notSent": "Approved, not sent yet",
  "mt.reaches": "In your Stripe balance {day}, then your bank within 2 business days",
  "mt.firstReaches": "First pay in your Stripe balance {day}, then your bank within 2 business days",
  "mt.sentAfter": "Sent {days} days after the job is approved",
  "mt.heldFor": "Held for {title}",
  "mt.paidToAfter": "Paid to {name} after you confirm it's done",
  "mt.yourHelpr": "your Helpr",
  "mt.heldForJobs": "Held for {n} jobs",
  "mt.heldForOneJob": "Held for 1 job",
  "mt.paidEach": "Paid to each Helpr after you confirm their job is done",
  "mt.onItsWay": "On its way",
  "mt.comingToYou": "Coming to you",
  "mt.nothingYet": "Nothing on its way yet",
  // FTU-1736 (audit 12-16): pay held for a job the Helpr is booked on or working, before they mark it done.
  "mt.inProgress": "Held for jobs in progress",
  "mt.waiting": "Waiting for approval",
  "mt.dispute": "Held in a dispute",
  // Area 11 M13 (11-18): Home's "Your payout didn't go through" card (PayoutFailedCard.tsx) and its bank reasons.
  "mt.pf.needsYou": "Needs you",
  "mt.pf.title": "Your payout didn't go through",
  "mt.pf.cameBack": "came back",
  "mt.pf.moreOne": ", and {n} more payout too",
  "mt.pf.moreMany": ", and {n} more payouts too",
  "mt.pf.back": "It's back in your wallet. Update your bank account so it can be sent again.",
  "mt.pf.update": "Update payout account",
  "mt.pf.account_closed": "The bank account is closed.",
  "mt.pf.account_frozen": "The bank account is frozen.",
  "mt.pf.bank_account_restricted": "The bank account can't take this payout.",
  "mt.pf.bank_ownership_changed": "The bank account changed owners.",
  "mt.pf.could_not_process": "The bank couldn't process it.",
  "mt.pf.debit_not_authorized": "The bank didn't allow it.",
  "mt.pf.incorrect_account_holder_name": "The name on the bank account doesn't match.",
  "mt.pf.invalid_account_number": "The account number isn't right.",
  "mt.pf.invalid_currency": "The bank account can't take US dollars.",
  "mt.pf.no_account": "The bank couldn't find that account.",
  // Fix queue 12-03 Q4-21 (V-083).
  "mt.holdingFor": "We're holding this safely for {title}",
  "mt.getsPaidAfter": "{name} gets paid after you confirm the job is done",
  "mt.salesN": "{n} Declutter sales",
  "mt.saleSoon": "From {items}. It goes out once the sale is final.",
  "mt.saleKept": "From {items}. Kept for you until you add your bank.",
  // Audit 12-27 (MOQ-07): no bank yet, and the handover hasn't happened.
  "mt.fromItems": "From {items}.",
  "mt.bankThenSome": "Add your bank now. {amount} of it goes out after the handover.",
  "mt.bankThenSale": "From {items}. Add your bank now. It goes out after the handover.",
  "mt.bankThenSales": "From {items}. Add your bank now. Each one goes out after its handover.",
  "mt.jobsAndSales": "From your jobs and Declutter sales",
  "mt.salesSoon": "From {items}. It goes out once each sale is final.",
  "mt.saleAfterHandover": "From {items}. It goes out after the handover.",
  "mt.salesAfterHandover": "From {items}. Each one goes out after its handover.",
  // Q4-31 review (DEC-293): one sale with several items, or none named.
  "mt.saleItemsMore": "{item} and {n} more",
  "mt.yourSale": "your Declutter sale",
  // Fix queue 12-03 Q3-24 (V-309): on You > Money the tile says where the money is going.
  "mt.headingToBank": "Heading to your bank",
  "mt.nothingHeading": "Nothing heading to your bank yet",
  // Q3-24 review (V-309): the line under a You > Money tile of job pay.
  "mt.headingNote": "Money from finished jobs, on its way to your bank account.",
} as const;

addEnglish(enMoneyTiles);

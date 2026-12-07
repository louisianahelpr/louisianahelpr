/**
 * FTU-0115 (first-time user audit 12-03): the "Referral code" card's words (EnterReferralCodeCard.tsx) and every
 * answer the server can give, so a Spanish member reads it in Spanish. Loaded with the card. Spanish: esReferral.ts.
 */
import { addEnglish } from "./enRegistry";

export const enReferral = {
  "referral.title": "Referral code",
  "referral.lineOne": "Add it in the next {n} day and you each get $5 once you have both finished a job or a Declutter sale or purchase.",
  "referral.lineMany": "Add it in the next {n} days and you each get $5 once you have both finished a job or a Declutter sale or purchase.",
  "referral.add": "Add",
  "referral.adding": "Adding…",
  "referral.placeholder": "e.g. FUHNW3",
  "referral.recorded": "Done. You each get $5 once you have both finished a job or a Declutter sale or purchase.",
  "referral.no_such_code": "We couldn't find that code. Check it with your friend and try again.",
  "referral.own_code": "That's your own code. Share it with friends instead.",
  "referral.already_referred": "Your account already has a referral code.",
  "referral.too_late": "Codes can be added within {n} days of joining.",
  "referral.invalid": "Enter the code your friend shared.",
  "referral.failed": "That didn't go through. Check your connection and try again.",
  // Fix queue 12-03 Q3-28 (FTU-0685): the $5 rule is said once, in the code card above
  "referral.bodyOne": "Got a code from a friend? Add it in the next {n} day.",
  "referral.bodyMany": "Got a code from a friend? Add it in the next {n} days.",
} as const;

addEnglish(enReferral);

/**
 * The delivery Helpr's one-time setup fee in English (DEC-200 / FTU-0972 / FTU-1261, fix queue Q1-18): the first
 * delivery payout is the take-home less the one-time setup fee. A delivery Helpr keeps the setup fee (owner 2026-11-20:
 * Job posters, Helprs and delivery Helprs keep it; Declutter's sellers, buyers and free claimers do not), so these words
 * live outside the Declutter dictionaries (src/test/declutterNoIdNoSetupFee.test.ts, c2), like enDeliverId.ts. Drawn
 * only by the Deliver tab (DeliverOpenTaskRow, RouteSuggestions, DeclutterDeliveryViews, DeclutterDeliverExplainer)
 * through useDeliverFirstPayFee() (src/lib/helprTasks/deliverFirstPay.ts). Importing this file registers it with t()
 * (enRegistry.ts). Spanish: esDeliverFee.ts.
 */
import { addEnglish } from "./enRegistry";

export const enDeliverFee = {
  "ddv.q118.feeOpen": "After the one-time {fee} account setup fee, taken from your first payout only.",
  "ddv.q118.feeMine": "The one-time {fee} account setup fee comes out of your first payout only.",
  "ddv.q118.feeExample": "Your first delivery pays {fee} less, for the one-time account setup fee.",
} as const;

addEnglish(enDeliverFee);

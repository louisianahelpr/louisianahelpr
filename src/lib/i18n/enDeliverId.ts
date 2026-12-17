/**
 * The delivery Helpr's one ID step in English (FTU-0754, fix queue 12-03): "How deliveries work" says a delivery Helpr
 * shows a photo ID once (Stripe), while the identity_check switch is on. A delivery Helpr keeps the ID check (owner
 * 2026-11-20: Job posters, Helprs and delivery Helprs keep it; Declutter's sellers, buyers and free claimers do not), so
 * these words live outside the Declutter dictionaries (src/test/declutterNoIdNoSetupFee.test.ts, c2). Drawn only by
 * DeclutterDeliverExplainer.tsx through useDeliverHowBodyKey() (src/lib/helprTasks/deliverIdStep.ts), which reads the
 * switch. Importing this file registers it with t() (enRegistry.ts). Spanish: esDeliverId.ts.
 */
import { addEnglish } from "./enRegistry";

export const enDeliverId = {
  "ddv.q4.howBodyId": "When a neighbor buys an item and picks Helpr delivery, a nearby member (we call them Helprs) brings it: that's you. You pick it up at the seller's, take a photo there, and leave it at the buyer's door with a photo. You need a car (a truck for large items) and a photo ID: Stripe checks it once, with a selfie, when you take your first delivery (about 2 minutes), and you add the bank account your pay goes to. Each delivery shows your pay before you take it. Your drive to the pickup isn't paid. Turn on your phone's camera and location: the photos at pickup and drop-off are checked at the address.",
  // DEC-222: said above Accept while the member is not verified yet (only while identity_check is on).
  "ddv.idOnceNote": "Before your first delivery, you verify your ID once with Stripe (about 2 minutes).",
} as const;

addEnglish(enDeliverId);

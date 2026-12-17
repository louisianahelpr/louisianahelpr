/**
 * The ID check sheet (IdentityCheckSheet.tsx) in English (audit 12-1 High #2): every view (start reasons, continue,
 * checking, with our team, stale review, failed, verified) and its buttons. Its own chunk (vite.config.ts
 * I18N_SCREEN_DICTS), registered with t() on import by the sheet, which is fetched only once it has something to show.
 * Spanish: esIdentity.ts.
 */
import { addEnglish } from "./enRegistry";

export const enIdentity = {
  "idv.lead.start": "Before you head out on a job, Stripe checks a photo ID and a selfie.",
  "idv.lead.post": "Your offer hasn't been sent yet. Before your first offer goes out, Stripe checks a photo ID and a selfie.",
  "idv.lead.accept": "Before your first job is booked, Stripe checks a photo ID and a selfie.",
  "idv.lead.shop_buy": "Before your first order from a shop, Stripe checks a photo ID and a selfie.",
  "idv.lead.shop_list": "Before your first shop item goes live, Stripe checks a photo ID and a selfie.",
  "idv.lead.deliver": "Before you take a delivery, Stripe, our payments partner, checks a photo ID and a selfie, so sellers and buyers know who's coming to their door.",
  "idv.lead.general": "Stripe checks a photo ID and a selfie once: before you send an offer, head out on a job, or take your first delivery.",
  "idv.startTitle": "Verify your ID",
  "idv.startTail": "It takes about 2 minutes, and you only do it once.",
  "idv.needAria": "What you'll need",
  "idv.needId": "A photo ID: driver's license, passport or ID card",
  "idv.needSelfie": "A quick selfie, to match it to you",
  "idv.needStripe": "Stripe runs the check.",
  "idv.continue.title": "Finish your ID check",
  "idv.continue.body": "You started an ID check with Stripe. Pick up where you left off; it takes about 2 minutes.",
  "idv.checking.title": "Stripe is checking your ID",
  "idv.checking.body": "This usually takes a few minutes. We'll let you know as soon as it's done.",
  "idv.with_team.title": "Your ID check is with our team",
  "idv.with_team.body": "Stripe couldn't confirm it on its own, so a person on our team is looking at it. We'll let you know when it's done, usually within 24 hours. You can also start a fresh check with Stripe now.",
  "idv.failed.title": "We couldn't verify this ID",
  "idv.failed.body": "Get in touch and we'll help you sort it out.",
  // FTU-1641: the reason our team gave when it couldn't approve the ID.
  "idv.failed.why": "Why: {note}",
  "idv.verified.title": "Your ID is verified",
  "idv.verified.body": "Thanks. You're all set, and you won't be asked again.",
  "idv.stale.title": "Try your ID check again",
  "idv.stale.body": "Your last check has waited on our team longer than it should. Start a fresh one with Stripe now. It takes about 2 minutes.",
  "idv.reviewOnly.title": "Your ID check is with our team",
  "idv.reviewOnly.body": "A person on our team needs to finish this one. We'll let you know as soon as it's done.",
  "idv.btn.verify": "Verify my ID",
  "idv.btn.continue": "Continue with Stripe",
  "idv.btn.support": "Contact support",
  "idv.btn.done": "Done",
  "idv.btn.gotIt": "Got it",
  "idv.btn.notNow": "Not now",
  "idv.btn.retry": "Try again with Stripe",
  "idv.err.start": "We couldn't start the ID check. Try again in a moment.",
  "idv.err.startShort": "We couldn't start the ID check",
  "idv.verified.bodyOffer": "Your ID check is done. Send your offer again.",
  // FTU-0755 (12-7): after our team asks for new photos.
  "idv.retakeTitle": "Retake your ID photos",
  "idv.retakeLead": "Our team couldn't read your last photos{note}. Stripe will ask for a new photo of your ID and a selfie.",
  // FTU-1443 (12-9): what Stripe said went wrong, and what waiting means.
  "idv.with_team.wait": "Until it's done you can't head out on a job or send an offer. A fresh check is usually fastest.",
  "idv.miss.document": "Stripe couldn't read your ID photo.",
  "idv.miss.expired": "Stripe says the ID you used has expired.",
  "idv.miss.docType": "Stripe can't check that kind of ID. Try a different one.",
  "idv.miss.selfieMatch": "Stripe couldn't match your selfie to the ID.",
  "idv.miss.selfie": "Stripe couldn't use your selfie.",
  // FTU-0759: the ID line on a hired Helpr's job card (IdentityPromptCard), and the toast when the sheet can't open.
  "idv.card.startTitle": "Verify your ID with Stripe",
  "idv.card.startBody": "Before your next job, Stripe checks a photo ID and a selfie. It takes about 2 minutes, once.",
  "idv.card.startCta": "Verify my ID",
  "idv.card.continueTitle": "Finish your ID check",
  "idv.card.continueBody": "You started it with Stripe. Pick up where you left off.",
  "idv.card.continueCta": "Continue",
  "idv.card.checkingTitle": "Stripe is checking your ID",
  "idv.card.checkingBody": "This usually takes a few minutes. We'll let you know.",
  "idv.card.teamTitle": "Your ID check is with our team",
  "idv.card.teamBody": "We'll let you know when it's done, usually within 24 hours. You can also start a fresh check.",
  "idv.card.teamCta": "See options",
  "idv.card.failedTitle": "We couldn't verify this ID",
  "idv.card.failedBody": "Get in touch and we'll help you sort it out.",
  "idv.card.failedCta": "See what to do",
  "idv.card.aria": "Verify your ID",
  "idv.err.unavailable": "We couldn't open the ID check. Reload the page and try again.",
} as const;

addEnglish(enIdentity);

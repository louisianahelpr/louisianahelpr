/**
 * The ID check sheet (IdentityCheckSheet.tsx) in English (audit 12-1 High #2): every view (start reasons, continue,
 * checking, with our team, stale review, failed, verified) and its buttons. Its own chunk (vite.config.ts
 * I18N_SCREEN_DICTS), registered with t() on import by the sheet, which is fetched only once it has something to show.
 * Spanish: esIdentity.ts.
 */
import { addEnglish } from "./enRegistry";

export const enIdentity = {
  "idv.lead.start": "Before you head out on a job, Stripe checks a photo ID and a selfie. Do it now, not on the morning of the job: if Stripe can't confirm it right away, our team checks it by hand, usually within 24 hours.",
  "idv.lead.post": "Your offer hasn't been sent yet. Before your first offer goes out, Stripe checks a photo ID and a selfie.",
  "idv.lead.accept": "Before you head out on your first job, Stripe checks a photo ID and a selfie.",
  "idv.lead.deliver": "Before you take a delivery, Stripe, our payments partner, checks a photo ID and a selfie, so sellers and buyers know who's coming to their door.",
  "idv.lead.general": "Stripe checks a photo ID and a selfie once: before you send an offer, head out on a job, or take your first delivery.",
  "idv.startTitle": "Verify your ID",
  "idv.startTail": "It takes about 2 minutes, and you only do it once.",
  "idv.needAria": "What you'll need",
  "idv.needId": "A photo ID: driver's license, passport or ID card",
  "idv.needSelfie": "A quick selfie, to match it to you",
  // FTU-0745: why it is asked, who sees the ID, and that a computer can hand the photo steps to a phone.
  "idv.why.post": "Helprs go to your home, so we confirm who's hiring.",
  "idv.why.start": "You'll be in someone's home, so we confirm who's coming.",
  "idv.why.deliver": "Sellers and buyers hand you their things, so we confirm who's driving.",
  "idv.privacy": "Stripe keeps your ID photos. We only get the result, and other members just see an 'ID verified' badge.",
  "idv.desktopPhone": "On a computer, Stripe can send the photo steps to your phone.",
  // FTU-0744: a job soon and a check with our team.
  "idv.with_team.soon": "Your job is soon? Contact support and we'll look at yours first.",
  "idv.continue.title": "Finish your ID check",
  "idv.continue.body": "You started an ID check with Stripe. Pick up where you left off; it takes about 2 minutes.",
  "idv.checking.title": "Stripe is checking your ID",
  "idv.checking.body": "This usually takes a few minutes. We'll let you know as soon as it's done.",
  "idv.with_team.title": "Your ID check is with our team",
  "idv.with_team.body": "Stripe couldn't confirm it on its own, so a person on our team is looking at it. We'll let you know when it's done, usually within 24 hours. You can also start a fresh check with Stripe now.",
  "idv.failed.title": "We couldn't verify this ID",
  "idv.failed.body": "You can still browse, post jobs and buy and sell on Declutter. Sending offers, working jobs and taking deliveries need a verified ID. Contact support and we'll help you sort it out.",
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
  "idv.card.startCompactWhy": "Do it now: you can't tap I'm on my way without it. About 2 minutes, sometimes up to a day to clear.",
  "idv.card.startTitleDay": "Verify your ID before {day}",
  "idv.card.startBody": "Before your next job, Stripe checks a photo ID and a selfie. It takes about 2 minutes, once. Do it now: if Stripe can't confirm it right away, our team checks it by hand, usually within 24 hours.",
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

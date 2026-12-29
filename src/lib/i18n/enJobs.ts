/**
 * The words of the job page (UX-8 phase 1; Auditor 3 A3-3 part 3, 11-01): its own headings, states and links (the
 * Browse card's chips are enJobCard.ts, so the guest /browse screen carries none of these). Not on the boot path:
 * the page's modules import this file (side effect), which registers the English with t() (enRegistry.ts).
 *
 * Money wording (Job price, Your pay, You take home, the money notes) and the job's next-step sentences stay English
 * until a person translates them, as the chat screens do.
 */
import { addEnglish } from "./enRegistry";

export const enJobs = {
  // The job page
  "jobPage.title": "Job",
  "jobPage.loading": "Loading job",
  "jobPage.loadFailed": "We couldn't load this job.",
  "jobPage.checkConnection": "Check your connection and try again.",
  "jobPage.unavailable": "This job isn't available.",
  "jobPage.unavailableBody": "It may have been filled, expired or taken down.",
  // FTU-1757: posted, waiting on the poster's payment (job_not_open_yet).
  "jobPage.notOpenYet": "This job isn't open for applications yet.",
  "jobPage.notOpenYetBody": "Check back soon, or browse other jobs.",
  "jobPage.browseJobs": "Browse jobs",
  "jobPage.closedBody": "Its details aren't available any more.",
  "jobPage.summary": "Job summary",
  "jobPage.details": "Details",
  "jobPage.showMore": "Show more",
  "jobPage.showLess": "Show less",
  "jobPage.where": "Where the job is",
  "jobPage.seeCase": "See the dispute",
  // F291a (audit 11-10): the hired Helpr's name for the same button while a case is open: the case sheet takes their photos.
  "jobPage.answerReport": "Answer the report",
  "jobPage.addYourSide": "Add photos", // Area 04 #16 (11-18): the case sheet takes photos only, no statement
  "jobPage.photos": "Photos from the job",
  "jobPage.crew": "Your crew",
  "jobPage.side": "Price and actions",
  "jobPage.postedBy": "Posted by",
  // Area 03 H4 (design audit 11-18): the Helpr Guarantee card and the person cards' names on the job page.
  "jobPage.seeHelpr": "See the Helpr",
  "jobPage.seePoster": "See who posted this job",
  "gu.title": "Helpr Guarantee",
  "gu.tellBy": "Not done right? Tell us by {when}.",
  "gu.tellWithin": "Not done right? Tell us within 48 hours of the job being done.",
  "gu.explain": "Your Helpr comes back to fix it, and their pay waits until it's settled. If it can't be fixed, we decide whether you get a refund of the job price.",
  "gu.notDoneRight": "Not done right",
  // JOB-490 (audit 12-03): the Guarantee form and status lines in the reader's language.
  "gu.whatWrong": "What wasn't done right?",
  "gu.notePlaceholder": "For example: two of the shelves are crooked and one bracket is loose.",
  "gu.noteMore": "Add a little more: {n} more characters.",
  "gu.noteMoreOne": "Add a little more: 1 more character.",
  "gu.photosUpTo": "Photos (up to {n})",
  "gu.addPhotos": "Add photos",
  "gu.photo": "Photo {n}",
  "gu.photos": "Photos",
  "gu.removePhoto": "Remove photo {n}",
  "gu.photoTooBig": "\"{name}\" is too large to attach, even after we shrank it. Try a screenshot of the photo instead.",
  "gu.photoNotUploaded": "One photo didn't upload. Tap the X on it and add it again.",
  "gu.cancel": "Cancel",
  "gu.back": "Back",
  "gu.sending": "Sending…",
  "gu.askFix": "Ask for a fix",
  "gu.sentAsk": "Sent. Your Helpr will answer within 48 hours.",
  "gu.sentTeam": "Sent. Our team will decide.",
  "gu.p.awaiting": "You asked for a fix. Your Helpr answers by {when}",
  "gu.p.fixOn": "Your Helpr will fix it on {day}. Message them in the job to set a time.",
  "gu.p.dayPicked": "the day they picked",
  "gu.p.fixedLook": "Your Helpr says it's fixed. Take a look and tell us by {when}",
  "gu.p.fixedDefault": "If we don't hear from you, it counts as fixed.",
  "gu.p.stillWhat": "What's still not right?",
  "gu.p.stillPlaceholder": "For example: the shelf still wobbles.",
  "gu.p.sendTeam": "Send to our team",
  "gu.p.stillNotRight": "Still not right",
  "gu.p.itsFixed": "It's fixed",
  "gu.p.settledToast": "Thanks. It's all settled.",
  "gu.p.deciding": "Our team is deciding this, including whether you get a refund of the job price.",
  "gu.p.settledFixed": "Settled: fixed.",
  "gu.p.backToYou": "{amount} back to you.",
  "gu.p.noRefund": "Our team decided: no refund.",
  "gu.processing": "Our team decided. The payment is processing, and the amounts show here once the money has moved.",
  "gu.closed": "This request is closed.",
  "gu.h.saysNot": "The person who posted this job says it wasn't done right.",
  "gu.h.answerBy": "Answer by {when}",
  "gu.h.pickDay": "Pick the day you'll come back to fix it. Your pay for this job waits until it's settled.",
  "gu.h.dayToFix": "Day to fix it",
  "gu.h.cantFixNote": "Our team will decide, and may refund the job price.",
  "gu.h.yesCant": "Yes, I can't fix it",
  "gu.h.cantFix": "Can't fix",
  "gu.h.acceptFix": "Accept fix",
  "gu.h.acceptToast": "Thanks. They know when you're coming.",
  "gu.h.fixedToast": "Thanks. They'll take a look.",
  "gu.h.fixingOn": "You're fixing it on {day}. When it's done, tap Mark fixed.",
  "gu.h.dayYouPicked": "the day you picked",
  "gu.h.markFixed": "Mark fixed",
  "gu.h.posterLooks": "The person who posted this job takes a look by {when}",
  "gu.h.noAnswerFixed": "If they don't answer, it counts as fixed.",
  "gu.h.deciding": "Our team is deciding this. Your pay for this job waits until then.",
  "gu.h.takeHome": "You take home {amount}.",
  "gu.h.noPay": "Our team decided: no payment for this job.",
  "gu.h.settled": "Settled. Your pay goes out on the usual schedule.",
  "jobPage.yourHelpr": "Your Helpr",
  // Design audit r3 #9: the job page's fact rows, the no-applicants card and the poster's Edit / Cancel buttons.
  "jobPage.whenRow": "When",
  // V-143 (visual audit 12-3): once work has started the row is the PLAN, so an early finish reads as a fact.
  "jobPage.scheduledRow": "Scheduled for",
  "jobPage.whereRow": "Where",
  "jobPage.addressRow": "Address",
  "jobPage.visitsRow": "Visits",
  "jobPage.noApplicants": "No applicants yet",
  "jobPage.sentToOne": "Sent to 1 Helpr so far.",
  "jobPage.sentToN": "Sent to {n} Helprs so far.",
  "jobPage.sentToNear": "Sent to {n} Helprs so far. Within 30 miles: {near}.",
  "jobPage.outNear": "It's out to Helprs near {city}.",
  "jobPage.outNearby": "It's out to Helprs nearby.",
  "jobPage.tellYou": "We'll tell you when someone applies.",
  "jobPage.repliesSooner": "Want replies sooner?",
  "jobPage.addPhoto": "Add a photo",
  "jobPage.addPhotoWhy": "Jobs with photos are easier to say yes to",
  "jobPage.editJob": "Edit job",
  "jobPage.cancelJob": "Cancel job",
  // Fix queue 12-03 Q1-09 (JOB-001): a job alert link (/home?job=<id>) for a job not on the loaded feed page.
  "jobs.linkJobGone": "That job isn’t open anymore.",
  "jobs.linkJobLoadFailed": "Couldn’t open that job. Check your connection and try again.",
  // JOB-209: the Boost row on the no-applicants card (NoApplicantsYet).
  "jobPage.boostWhy": "Put your job at the top of the feed for a while",
  // The Save toast (useSaveJob.ts, Jobs Browse and the Dashboard's cards). Here, not enHome: Home's first screen never
  // saves a job, and these rode its dictionary onto /home (Q178 critical path, 12-03).
  "home.saved": "Saved",
  "home.savedWhere": "Find it in Filters › Saved jobs only.",
  "home.seeSaved": "See saved",
  // FTU-1450 (audit 12-03): an offered Helpr reads the town and when the street comes (owner 11-20: at the accept).
  "jobPage.streetAfterAccept": "Street address after you accept",
} as const;

addEnglish(enJobs);

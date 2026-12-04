/**
 * The job card's expanded parts in English (audit 12-1 High #3 / #10): the More button and its More options sheet,
 * the address row's hidden labels and Maps link, the expanded Applied card's Edit / Withdraw pair, the tracker's
 * confirm note and the card's hidden description head. Its own chunk (vite.config.ts I18N_SCREEN_DICTS), registered
 * on import by the components that draw these words (none is on Home's first screen). Spanish: esJobWorking.ts.
 */
import { addEnglish } from "./enRegistry";

export const enJobWorking = {
  "jw.more": "More",
  "jw.moreAria1": "More — 1 more action for this job",
  "jw.moreAriaN": "More — {n} more actions for this job",
  "jw.moreSheetAria": "More actions for this job",
  "jw.moreTitle": "More options",
  "jw.addrLabel": "Job address:",
  "jw.tapOpen": "{city} — tap to open this job",
  "jw.tapOpenAddr": "Job address: {city} — tap to open this job",
  "jw.holdTitle": "{city} — tap to open, hold for the map",
  "jw.openMaps": "Open {city} in Maps",
  "jw.editApp": "Edit application",
  "jw.editAppAria": "Edit your application",
  "jw.withdraw": "Withdraw",
  "jw.withdrawing": "Withdrawing…",
  "jw.withdrawAria": "Withdraw application",
  "jw.dayPassed": "The day passed without a confirm. Message {name} to sort out what happens next.",
  "jw.dayPassedNobody": "the person who posted this job",
  "jw.confirmBelow": "Confirm the job below to unlock the next step",
  "jw.jobDesc": "Job description",
  "jw.page.apply": "Apply",
  "jw.page.viewApp": "View application",
  "jw.page.browse": "Browse jobs",
  "jw.page.openInJobs": "Open in Jobs",
  "jw.page.addrLater": "You'll get the street address after you accept the job.",
  "jw.page.applyTitle": "Apply for this job",
  "jw.postedBy": "Posted by",
  "jw.directions": "Directions",
  "jw.directionsAria": "Directions — get directions to {location}",
  "jw.cancelJob": "Cancel job",
  "jw.cancelJobAria": "Cancel this job? See what happens if you cancel now",
  "jw.cancelReasonHint": "Write a short reason to cancel.",
  "jw.page.sos": "SOS — call 911 or share where you are",
  "jw.share.copied": "Link copied to clipboard",
  "jw.share.share": "Share this job",
  "jw.share.copy": "Copy a link to this job",
  "jw.message": "Message",
  "jw.messageAria": "Message the person who posted this job",
  "jw.messageThem": "Message them",
  "jw.messageName": "Message {name}",
  "jw.messagePoster": "Message the person who posted it",
  // Fix queue 12-03 Q1-11. JOB-286: an approved job's pay waits on the Helpr's bank.
  "jw.payout.addBank": "Approved. Add your bank to get your {amount}. It goes out on the next payout after that.",
  "jw.payout.setUpBtn": "Set up payouts",
  "jw.payout.posterWaitsOnBank": "{name}'s pay goes out once they add their bank.",
  // JOB-363: the poster's automatic tip covers this job, so no tip is asked by hand.
  "jw.autoTip.amount": "Your automatic tip of {amount} goes to {name} within the hour.",
  "jw.autoTip.noAmount": "Your automatic tip goes to {name} within the hour.",
  // FTU-0384: the side that didn't file a dispute adds their side through Helpr support.
  "jw.dispute.addSideSupport": "To add your side or photos, tap Helpr support below. We'll add them to this case before anyone decides.",
  "jw.crewLeave": "Leave crew",
  "jw.crewOpenCard": "Open your crew card",
  "jw.seriesNeedsOk": "next visit needs your OK {date}",
  "jw.seriesPaidByHand": "visits this size are paid one at a time: we'll ask you to tap Pay a few days before each one",
  "jw.emptyDoneBody": "Jobs move here once they're marked done.",
  "jw.emptyDoneWorking": "See jobs you've done",
  "jw.emptyQuotesTitle": "Nothing here yet",
  "jw.emptyQuotesBody": "Post a job to hire help. Not sure what to pay? Pick Get quotes on the Budget step.",
  "jw.visitPayTitle": "Pay for your {date} visit",
  "jw.visitPayBody": "Payments this size need your OK. Pay by {deadline} or this visit isn't booked, and you won't be charged for it.",
} as const;

addEnglish(enJobWorking);

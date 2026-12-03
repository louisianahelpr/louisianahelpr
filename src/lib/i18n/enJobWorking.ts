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
  "jw.dayPassed": "The day passed without a confirm. Message {name} or cancel the job.",
  "jw.dayPassedNobody": "the person who posted this job",
  "jw.confirmBelow": "Tap Confirm you'll be at the job below. I'm on my way turns on after that.",
  "jw.jobDesc": "Job description",
  "jw.page.apply": "Apply",
  "jw.page.viewApp": "View application",
  "jw.page.browse": "Browse jobs",
  "jw.page.openInJobs": "Open in Jobs",
  "jw.page.addrLater": "The street address is shared once you're offered the job.",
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
  "jw.newTimeHourOut": "For today, pick a time at least an hour from now.",
  "jw.strikeWould1": "Inside 24 hours this is your 1st reliability strike. Nothing happens yet, but a 2nd is a final warning.",
  "jw.strikeWould2": "This would be your 2nd strike: a final warning. A 3rd suspends your account for 7 days.",
  "jw.strikeWould3": "This would be your 3rd strike: your account is suspended for 7 days.",
  "jw.strikeWould4": "This would restrict your account for 7 days while our team reviews it.",
} as const;

addEnglish(enJobWorking);

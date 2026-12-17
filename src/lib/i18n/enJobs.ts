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
  "jobPage.browseJobs": "Browse jobs",
  "jobPage.closedBody": "Its details aren't available any more.",
  "jobPage.summary": "Job summary",
  "jobPage.details": "Details",
  "jobPage.showMore": "Show more",
  "jobPage.showLess": "Show less",
  "jobPage.where": "Where the job is",
  "jobPage.seeCase": "See the case",
  // F291a (audit 11-10): the hired Helpr's name for the same button while a case is open: the case sheet takes their photos.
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
  "jobPage.outNear": "It's out to Helprs near {city}.",
  "jobPage.outNearby": "It's out to Helprs nearby.",
  "jobPage.tellYou": "We'll tell you when someone applies.",
  "jobPage.repliesSooner": "Want replies sooner?",
  "jobPage.addPhoto": "Add a photo",
  "jobPage.addPhotoWhy": "Jobs with photos are easier to say yes to",
  "jobPage.editJob": "Edit job",
  "jobPage.cancelJob": "Cancel job",
  // Fix queue 12-03 Q1-09 (JOB-001): a job alert link (/home?job=<id>) for a job not on the loaded feed page.
  "jobs.linkJobGone": "That job isn't open anymore.",
  "jobs.linkJobLoadFailed": "Couldn't open that job. Check your connection and try again.",
  "jobPage.boost": "Boost",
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

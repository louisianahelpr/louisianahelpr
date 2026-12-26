/**
 * The job's next-step line's OWN words in English (F260q): the lines jobNextStep.ts builds itself (an offer out,
 * Choose a Helpr, the approval, the Helpr cancelled). One panel's words, imported by jobNextStep.ts only, so they are
 * inlined into its chunk (Q178). The lines it passes through from jobProgressState are still English (HANDOFF-B2 Left).
 * Spanish: esNextStep.ts.
 */
import { addEnglish } from "./enRegistry";

export const enNextStep = {
  "ns.until": "until {when}",
  "ns.by": "by {when}",
  "ns.waitAccept": "Waiting on {name} to accept your offer",
  "ns.theHelpr": "the Helpr",
  "ns.choose": "Choose a Helpr",
  "ns.payToPost": "Not posted yet: pay to post it",
  "ns.payToPostBody": "Helprs see the job once it's paid.",
  "ns.applied": "{n} applied",
  "ns.noShow": "No-show reported · reposted",
  "ns.noShowOn": "No-show reported · reposted {day}",
  "ns.waitApply": "waiting for Helprs to apply",
  "ns.approveCrew": "Approve your crew's work",
  "ns.approveName": "Approve {name}'s work",
  "ns.approveHelpr": "Approve your Helpr's work",
  "ns.waitDone": "Waiting on {name} to mark it done",
  "ns.yourHelpr": "your Helpr",
  "ns.answerName": "Accept or decline {name}'s offer",
  "ns.answer": "Accept or decline the offer",
  "ns.cancelled": "{name} cancelled",
  "ns.cancelledAt": "{name} cancelled {when}",
  "ns.yourHelprCap": "Your Helpr",
  "ns.pickDateHire": "Pick a new date, then choose a Helpr",
  "ns.pickNewDate": "Pick a new date, or cancel for a full refund",
  "ns.openAgain": "Your job is open again, so other Helprs can apply.",
  // Fix queue 12-03 Q3-23 (FTU-0382): a no-show repost whose date has passed can't be seen by any Helpr.
  "ns.noShowPickDate": "No-show reported. Pick a new date to repost it, or cancel for a full refund.",
  "ns.noShowPickDateBody": "Tap Edit job to pick the new date. If you do neither, it's cancelled and refunded in full.",
  // Fix queue 12-03 Q3-33 (FTU-1738): the hired Helpr's line after Mark done.
  "ns.doneWaitApprove": "You marked it done. Waiting on {name} to approve",
  "ns.thePoster": "the person who posted it",
} as const;

addEnglish(enNextStep);

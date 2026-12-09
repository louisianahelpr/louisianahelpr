/**
 * The poster's words on Jobs > Posted and the job page (design audit Area 03, 11-18: H3, H4, H2, H1, M8, M12). Not on the
 * boot path: the modules that draw them import this file (side effect), which registers the English with t()
 * (enRegistry.ts). Spanish: esJobPoster.ts. Guard: src/test/area03JobsPoster.test.tsx.
 */
import { addEnglish } from "./enRegistry";

export const enJobPoster = {
  // The Posted tab's chips and group headings (POSTED_GROUP_LABEL's words).
  "jp.g.needs_you": "Needs you",
  "jp.g.waiting": "Waiting",
  "jp.g.scheduled": "Upcoming",
  "jp.g.done": "Done",
  "jp.g.cancelled": "Cancelled",
  "jp.all": "All",
  "jp.seeAll": "See all {n}",
  "jp.showLess": "Show less",
  // The card's and the page's buttons.
  "jp.reportNoShow": "Report no-show",
  "jp.postAgain": "Post again",
  "jp.postThisAgain": "Post this job again",
  "jp.messageName": "Message {name}",
  "jp.messageHelpr": "Message your Helpr",
  "jp.payToPost": "Pay to post",
  "jp.seeApplicants": "See applicants ({n})",
  "jp.markDoneRelease": "Mark done and release",
  "jp.approveRelease": "Approve and release",
  "jp.confirmStillOn": "Confirm it's still on",
  "jp.confirmArrived": "Confirm they've arrived",
  "jp.confirming": "Confirming…",
  "jp.changeDate": "Change date or time",
  "jp.applicantOne": "1 applicant",
  "jp.applicantN": "{n} applicants",
  "jp.unpaid": "Not posted yet. Pay to post it so Helprs can see it.",
  "jp.heldLine": "Your card isn't charged until you hire a Helpr.",
  "jp.seeReceipt": "See your receipt",
  // M8: the confirm before "Confirm" arrival on the Posted card.
  "jp.arriveTitle": "Did {name} arrive?",
  "jp.arriveTitleNoName": "Did your Helpr arrive?",
  "jp.arriveBody": "Only confirm if you know they're there, in person or on a call. This lets them start working.",
  "jp.arriveYes": "Yes, they're here",
  "jp.arriveNo": "Not yet",
  // M12: the applicants list with nobody in it yet.
  "jp.noApplicantsBody": "No one has applied yet. Share the link or boost it to reach more Helprs.",
  // Owner 2026-11-20: the poster's ID check is asked when they send an offer (src/lib/posterIdAtOffer.ts).
  "jp.shareJob": "Share job",
  "jp.copyJobLink": "Copy job link",
  "jp.idAtOffer": "Verify your ID with Stripe before you send an offer. It takes about 2 minutes, once. Then send it again.",
  // FTU-0437: when the review you left shows to the other person.
  "jp.review.notShownUntil": "{name} sees it once they review you, or on {day}.",
  "jp.review.notShownYet": "Not shown to {name} yet.",
  "jp.review.helprFallback": "your Helpr",
  // FTU-0401: the fix form, from the open card's More.
  "jp.notRight": "Something's not right",
  "jp.notRightAriaCrew": "Something's not right: ask your crew to fix it before you approve",
  "jp.notRightAriaHelpr": "Something's not right: ask your Helpr to fix it before you approve",
  // Fix queue 12-03 Q1-14 (JOB-366): back from Stripe's tip page (useTipReturn).
  "jp.tipReturnSent": "Your tip to {name} is on its way. They get all of it.",
  "jp.tipReturnSentNoName": "Your tip is on its way. Your Helpr gets all of it.",
  // Fix queue 12-03 Q1-14 review (JOB-366): create-payment answered recent:true (a tip for this Helpr went through in
  // the last 10 minutes). Nothing was charged this time, so the sheet asks before a second tip (TipRecentAsk).
  "jp.tipRecentAsk": "You tipped {name} a few minutes ago. Send another tip?",
  "jp.tipRecentAskNoName": "You tipped your Helpr a few minutes ago. Send another tip?",
  "jp.tipSendAnother": "Send another tip",
  // JOB-564 (fix queue 12-03 Q1-14 review): Admin > Jobs and Admin > Disputes, in place of the decision buttons when
  // the admin looking is the job's poster, its Helpr or on its crew (useViewerIsJobParty).
  "jp.adminParty": "You're part of this job, so another admin has to do this.",
  // FTU-0388 (audit 12-03): the fix-request notice on a Posted card, by name, naming only buttons that exist.
  "jp.fixSaysDone": "{name} says it's fixed",
  "jp.fixCheckIt": "Check it, then tap Approve and release. If you don't answer in time, Helpr support steps in. Your payment stays held.",
  "jp.fixAnswerPassed": "The time to answer ran out. Helpr support will reach out. Your payment stays held.",
  "jp.fixWaiting": "That's how long {name} has to fix it. After that you can open a dispute, or approve if you're happy.",
  "jp.fixLate": "{name} didn't fix it in time. You can open a dispute or approve.",
  // FTU-0247 (audit 12-03): hiding cancelled posts from the Posted list (this device only, never a delete).
  "jp.bulkSelect": "Hide cancelled posts",
  "jp.bulkHide": "Hide",
  "jp.bulkHideAria1": "Hide 1 post from this list",
  "jp.bulkHideAria": "Hide {n} posts from this list",
  "jp.bulkHidden": "Hidden from this list",
  "jp.bulkUndo": "Undo",
  // FTU-1436 / FTU-1701 (audit 12-03): the Hire and Book now sheets, for a poster whose ID is not verified yet.
  "jp.idFirstOffer": "Your first offer: Stripe checks a photo ID and a selfie before it goes out. It takes about 2 minutes, once.",
  // FTU-1701 (audit 12-03): the applicants list's ID line (awardGate APPLICANTS_ID_NOTE / APPLICANTS_ID_NOTE_WITH_POSTER).
  "jp.idNoteHelprs": "Helprs verify their ID with Stripe after they accept, before they head out to your job.",
  "jp.idNoteWithPoster": "Helprs verify their ID with Stripe after they accept, before they head out to your job. You verify yours once, when you send your first offer.",
  // JOB-562 (deep audit 12-03): Admin > Jobs, Remove Job and Manual Override > Cancel go through admin_cancel_job.
  "jp.adminRemoveRefund": "The poster is refunded within the hour, with no cancellation fee. The service fee, card fee and any setup fee aren't refunded.",
  "jp.adminRemoveHold": "The hold on the poster's card is let go. They aren't charged.",
  "jp.adminNoCancelPaid": "This job's money has been paid or is about to be, so it can't be removed or cancelled here. Use Refund Poster.",
  "jp.adminCancelPaid": "This job's money has been paid or is about to be, so it can't be cancelled here. Use Refund Poster.",
  "jp.adminCancelChanged": "Someone changed this job while you were looking, so it wasn't cancelled. Reload the list to see where it is now.",
  "jp.adminCancelAlready": "This job is already cancelled. Reload the list.",
  "jp.adminCancelGone": "That job isn't there anymore. Reload the list.",
  "jp.adminCancelReason": "Say why first. It goes to the poster.",
  "jp.adminCancelFailed": "Couldn't cancel that job. Try again.",
  // JOB-563 (deep audit 12-03): Manual Override no longer offers Mark complete (it never paid the Helpr).
  "jp.adminOverridePick": "Pick a status first.",
  "jp.adminOverrideNoComplete": "There's no Complete here because it never paid the Helpr. If the Helpr marked the job done, approve it in the approval queue.",
  "jp.adminCancelParty": "You're part of this job, so another admin has to cancel it. Nothing was changed.",
  // JOB-562 review 2: Manual Override's money note (Cancel refunds through the hourly sweep), and a disputed job.
  "jp.adminOverrideRefundNote": "Cancel refunds a paid poster within the hour, with no cancellation fee. Don't also use Refund Poster.",
  "jp.adminCancelDispute": "This job is in a dispute. Decide it in Disputes.",
  // Q4-38 (fix queue 12-03): the decline sheet (JOB-140 FTU-0250 FTU-0246), its note check (JOB-133), the applicant
  // note's Read more (JOB-151) and the street hint on the description (JOB-154).
  "jp.decline.thisApplicant": "this applicant",
  "jp.decline.theHelpr": "the Helpr",
  "jp.decline.title": "Decline {name}?",
  "jp.decline.sub": "{first} gets a notice that you passed. The reason and note below are sent as written. You can't undo a decline.",
  "jp.decline.reasonAria": "Decline reason",
  "jp.decline.reasonLabel": "Choose a reason (optional)",
  "jp.decline.rFound": "Found someone else",
  "jp.decline.rHold": "Job is on hold",
  "jp.decline.rFit": "Not the right fit",
  "jp.decline.noteLabel": "Note to {first} (optional)",
  "jp.decline.cancel": "Cancel",
  "jp.decline.sending": "Declining…",
  "jp.decline.confirm": "Decline {first}",
  "jp.decline.vd.one": "Your decline wasn't sent. Here's the part of your note that stopped it:",
  "jp.decline.vd.many": "Your decline wasn't sent. Here are the parts of your note that stopped it:",
  "jp.decline.vd.manyWhy": "Contact details and payment outside Helpr can't go in a decline note.",
  "jp.decline.vd.callout": "Take out or reword the quoted text, then decline again. Nothing was sent. Your note is still in the box as you typed it.",
  "jp.decline.vd.edit": "Edit note",
  "jp.decline.vd.whyPhone": "Phone numbers can't go in a decline note.",
  "jp.decline.vd.whyEmail": "Email addresses can't go in a decline note.",
  "jp.note.more": "Read more",
  "jp.note.less": "Show less",
  "jp.streetHint": "Leave your street address out. Helprs get it after they accept.",
  "jp.adminPayStuck.note": "This job is past its end and nobody marked it done, so it went on the Stuck Jobs list. If the work was done, you can pay the Helpr here.",
  "jp.adminPayStuck.button": "Pay the Helpr",
  "jp.adminPayStuck.paying": "Paying…",
  "jp.adminPayStuck.title": "Pay {name} for this job?",
  "jp.adminPayStuck.body": "Nobody marked \"{title}\" done. This approves it for the poster: the ${amount} job price (plus any rush bonus) goes to {name}, less the Helpr fee, and is sent in {days} days. Both sides are told the day. You can't undo this here.",
  "jp.adminPayStuck.confirm": "Pay {name}",
  "jp.adminPayStuck.cancel": "Cancel",
  "jp.adminPayStuck.done": "Paid. {name}'s payout is sent in {days} days. Both sides were told the day.",
  "jp.adminPayStuck.fail": "Couldn't pay the Helpr. Nothing was moved. Try again.",
  "jp.adminPayStuck.theHelpr": "the Helpr",
  "jp.adminPayStuck.thisJob": "this job",
  // JOB-563 review: Manual Override offers no Re-open when the money can't follow (refunded, paid out, or held for a Helpr).
  "jp.adminOverrideNoReopen": "There's no Re-open here because this job's money was refunded or paid out, or is held for its Helpr. The person who posted it can post it again as a new job.",
  // Fix queue 12-03 Q3-24 (FTU-0248): the "Offer sent" sheet previews both confirmations the poster will owe.
  "jp.wn.yourHelpr": "your Helpr",
  "jp.wn.dayBefore": "The day before: confirm it's still on",
  "jp.wn.dayBeforeDetail": "It shows on your job card the day before",
  "jp.wn.arrived": "On the day: confirm {who} arrived",
  "jp.wn.arrivedOn": "{date}: confirm {who} arrived",
  "jp.wn.otw": "You'll see when {who} is on the way",
  "jp.wn.approve": "Approve the work",
  // Fix queue 12-03 Q3-30 V-127 / V-129: the face button's words and the grey line under it
  "jp.shareMyJob": "Share my job",
  "jp.shareMyJobNote": "Post the link on Facebook or send it by text to reach more people.",
  "jp.noShowNote": "Report it and you can pick a new date or get a full refund.",
  // FTU-1713 / FTU-0258: the Boost sheet's third perk says what Boost does, not an outcome it can't promise.
  "jp.boostPerkSeen": "Shown to more Helprs near you for {hours} hours",
  // JOB-388 (fix queue 12-03 Q4-72): the tip sheets name the job price as the job's and say tips are final (Q781).
  "jp.tipForJob": "For \"{title}\" (${price} job). Tips are optional and final.",
  "jp.tipOptionalFinal": "Tips are optional and final.",
  // JOB-461 (Q4-72): the approve sheet says the 48-hour Helpr Guarantee still holds after approving.
  "jp.notDoneRightAria": "Not done right: ask your Helpr to come back and fix it",
  "jp.approveGuarantee": "Approved and then found a problem? You have 48 hours to tell us (Helpr Guarantee).",
  // Q4-67 JOB-288: a dispute closed on a job the Helpr never marked done (nothing is released yet).
  "jp.disputeClosedWaitsForDone": "Dispute closed. Your Helpr is paid once they mark the job done and you approve it.",
  // JOB-178 / JOB-181 / FTU-0241 (fix queue 1203 Q4-58): the Hire sheet (ResponseDeadlineDialog) in both languages.
  "jp.hire.title": "Hire {name}",
  "jp.hire.yourHelpr": "your Helpr",
  "jp.hire.review1": "1 review",
  "jp.hire.reviewN": "{n} reviews",
  "jp.hire.agreeTitle": "Since you're hiring {name}, you're also agreeing to their suggested time:",
  "jp.hire.movesFrom": "Your job moves from {from} to this time when you send the offer. It keeps the new time even if they don't accept.",
  "jp.hire.movesTo": "Your job moves to this time when you send the offer. It keeps the new time even if they don't accept.",
  "jp.hire.heldAmount": "Your card is charged {amount} when {name} accepts.",
  "jp.hire.heldNoAmount": "Your card is charged when {name} accepts.",
  "jp.hire.heldSafety": "Louisiana Helpr holds it and releases it to {name} after the job is done. If {name} says no or doesn't answer, the job reopens and your card isn't charged.",
  "jp.hire.paidSeriesPrice": "The first visit, {price}, was paid when you posted it, so nothing new is charged now. Each later visit is charged before it comes.",
  "jp.hire.paidSeries": "The first visit was paid when you posted it, so nothing new is charged now. Each later visit is charged before it comes.",
  "jp.hire.paidPrice": "The job price, {price}, was paid when you posted it, so nothing new is charged now.",
  "jp.hire.paid": "The job was paid for when you posted it, so nothing new is charged now.",
  "jp.hire.crewRelease": "Louisiana Helpr holds the money and pays each Helpr on the crew their share after the job is done.",
  "jp.hire.soloRelease": "Louisiana Helpr holds the money and releases it to {name} after the job is done. If {name} says no or doesn't answer, the job reopens and your payment stays on it.",
  "jp.hire.howLong": "How long should {name} have to accept or decline this job?",
  "jp.hire.deadlineAria": "Response deadline",
  "jp.hire.hour1": "1 hour",
  "jp.hire.hoursN": "{n} hours",
  "jp.hire.recommended": "{window} (recommended)",
  "jp.hire.untilStarts": "Until it starts, {when}",
  "jp.hire.tooSoon": "This job starts too soon for your Helpr to answer an offer. Change its date or time first, then hire.",
  "jp.hire.cappedLine": "{name} has until {when}, when the job starts, to answer. If they don't, the offer ends and there won't be time to hire someone else.",
  "jp.hire.windowLine": "If they don't respond within {window}, the job will be reopened automatically.",
  "jp.hire.includeMsg": "Include a message",
  "jp.hire.optional": "(optional)",
  "jp.hire.msgAria": "Message to Helpr (optional)",
  "jp.hire.msgPlaceholder": "Say something to {name}…",
  "jp.hire.noStrike": "{name} can turn this down or not answer, and it never counts against them.",
  "jp.hire.sendFailed": "Couldn't send the offer. Please try again.",
  "jp.hire.couldntSend": "Couldn't send:",
  "jp.hire.cancel": "Cancel",
  "jp.hire.hiring": "Hiring…",
  "jp.hire.agreeHire": "Agree and hire {name}",
} as const;

addEnglish(enJobPoster);

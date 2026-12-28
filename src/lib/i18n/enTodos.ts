/**
 * The Home To-do / Next up lines' own words in English (F260q, owner 11-11 "Spanish everything"): the side words
 * ("You hired", "You're on the way"), the buttons, "Review 3 applicants", the shop order line and the "· by Mon 8:00 AM"
 * / "· 2h 5m left" tails (needsYouTodos.ts, which loads beside the data, B51). The step sentences themselves come from
 * the job tracker (jobNextStep / jobStatusLine) and Declutter's to-dos, still English. Spanish: esTodos.ts.
 */
import { addEnglish } from "./enRegistry";

export const enTodos = {
  "todo.answerOrderFor": "Answer an order for {title}",
  "todo.answerOrder": "Answer an order for your shop",
  "todo.shopMeta": "Your shop · waiting for your answer",
  "todo.answerOrderAction": "Answer order",
  "todo.answerRequest": "Answer a custom order request",
  "todo.answerRequestAction": "Answer request",
  // SHO-331, SHO-482: a price a shop sent, the rest of an order to pay, a ready photo to post.
  "todo.answerPriceFrom": "Order or decline {shop}'s price",
  "todo.answerPrice": "Order or decline a shop's price",
  "todo.answerPriceAction": "See the price",
  "todo.payRestFor": "Pay the rest of your order for {title}",
  "todo.payRest": "Pay the rest of your order",
  "todo.payRestAction": "Open order",
  "todo.readyPhotoFor": "Post the ready photo for {title}",
  "todo.readyPhoto": "Post an order's ready photo",
  "todo.readyPhotoAction": "Open order",
  "todo.orderedSide": "You ordered",
  "todo.reviewOne": "Review 1 applicant",
  // JOB-206: a date/time request waiting on my answer.
  "todo.answerNewTime": "Answer the new time",
  "todo.reviewN": "Review {n} applicants",
  "todo.youHired": "You hired",
  "todo.youPosted": "You posted",
  "todo.youApplied": "You applied",
  "todo.onTheWay": "You're on the way",
  "todo.working": "You're working",
  "todo.hired": "You're hired",
  "todo.wereHired": "You were hired",
  "todo.bo.poster_cancelled": "{name} cancelled this job. Don't go.",
  "todo.bo.poster_cancelledAnon": "The person who posted this job cancelled it. Don't go.",
  "todo.bo.helper_cancelled": "{name} cancelled and won't be coming",
  "todo.bo.helper_cancelledAnon": "Your Helpr cancelled and won't be coming",
  "todo.bo.helper_unconfirmed": "{name} didn't confirm the job",
  "todo.bo.helper_unconfirmedAnon": "Your Helpr didn't confirm the job",
  "todo.bo.offer_declined": "{name} declined your offer",
  "todo.bo.offer_declinedAnon": "The Helpr declined your offer",
  "todo.bo.offer_expired": "{name} didn't answer your offer in time",
  "todo.bo.offer_expiredAnon": "Your offer ran out without an answer",
  "todo.seeApplicants": "See applicants",
  "todo.reviewWork": "Review work",
  "todo.openJob": "Open job",
  "todo.onTheWayTask": "Tap I've arrived when you get there",
  "todo.arrived": "I've arrived",
  "todo.left": "{task} · {time} left",
  "todo.by": "{task} · by {day}",
  // needsYouTodos.ts's Home to-do reads these (lander joined them in train 1112-d). FTU-0766: no seller ID (owner 11-20).
  // SHO-228: the shop to-do's side, before its "by" deadline.
  "todo.shopSide": "Your shop",
  // V-077 (fix queue Q3-05 review): the poster's arrival and approve rows name the Helpr and the job in the bold line.
  "todo.didArrive": "Did {name} arrive for {job}?",
  "todo.didArriveHelpr": "Did your Helpr arrive for {job}?",
  "todo.approveOn": "Approve {name}'s work on {job}",
  "todo.approveHelprOn": "Approve your Helpr's work on {job}",
  "todo.approveCrewOn": "Approve your crew's work on {job}",
  // Fix queue 12-03 Q3-27 JOB-457: a Helpr Guarantee request's button on Home
  "todo.guaranteeAnswer": "Answer",
  "todo.guaranteeCheck": "Check the fix",
} as const;

addEnglish(enTodos);

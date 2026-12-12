/**
 * Declutter's public questions on an item in English (F260q, owner 11-11 "Spanish everything"): the list, the Ask box,
 * the seller's Answer sheet (DeclutterQuestions.tsx). Importing this file registers the words with t() (enRegistry.ts).
 */
import { addEnglish } from "./enRegistry";

export const enQuestions = {
  "dq.today": "today",
  "dq.yesterday": "yesterday",
  "dq.daysAgo": "{n} days ago",
  "dq.yourQuestion": "Your question",
  "dq.askedByNeighbor": "Asked by a neighbor",
  "dq.yourQuestionAsked": "Your question · asked",
  // FTUD-325: an unanswered question says a buyer asked it ("Asked by a neighbor today · waiting for Marie").
  "dq.asked": "Asked by a neighbor",
  "dq.relistToAnswer": "relist it to answer",
  "dq.waitingForYou": "waiting for your answer",
  "dq.waitingFor": "waiting for {name}",
  "dq.theSeller": "the seller",
  "dq.answer": "Answer",
  "dq.reportQuestion": "Report question",
  "dq.reportAnswer": "Report answer",
  "dq.answerPosted": "Answer posted.",
  // FTUD-162: a posted answer can be fixed, and a one-tap suggested reply waits a few seconds with Undo.
  "dq.editAnswer": "Edit answer",
  "dq.answerSaved": "Answer saved.",
  "dq.postingSoon": "Posting your answer in a few seconds.",
  "dq.undo": "Undo",
  "dq.answerPublicly": "Answer publicly",
  "dq.yourAnswer": "Your answer",
  "dq.everyoneSeesAnswer": "Everyone viewing the item sees this.",
  "dq.postAnswer": "Post answer",
  "dq.questionPosted": "Question posted. The answer will show here.",
  "dq.heading": "Questions ({n})",
  "dq.headingPlain": "Questions",
  "dq.notAnswered": "not answered",
  "dq.loadFailed": "We couldn't load the questions.",
  "dq.none": "No questions yet.",
  "dq.askLabel": "Ask a question",
  "dq.placeholder": "Ask about size, condition…",
  "dq.ask": "Ask",
  // FTUD-161: that a question is public is said above the box (dq.public), before anyone types, not only below it.
  "dq.public": "Public: everyone sees your question and the answer.",
  "dq.rules": "Contact info is not allowed. After you buy, you can message the seller privately.",
  "dq.wantDeal": " Want to make a deal? ",
  "dq.makeOffer": "Make offer",
  "dq.wantDealPlain": " Want to make a deal? Make an offer.",
  "dq.previewNote": "Buyers ask here. You'll get a notice and answer from this page.",
  "dq.ai.ask": "Or tap the answer and we'll write it for you.",
  "dq.ai.yes": "Yes",
  "dq.ai.no": "No",
  "dq.ai.fromChoice": "Written from your answer. Check it before you post.",
  // FTU-1059 (fix queue 1203, Q4-44): the asker is told when the seller answers (bell, push, email), so the toast says so.
  "dq.questionPostedTold": "Question posted. We'll let you know when the seller answers.",
  // FTUD-41/42 (first-time-user audit 12-11): the contact filter's refusal on a question or an answer, picked by its
  // reason (errors.ts questionLeakWords), in plain words that say what to do instead. Never "detected".
  "dq.leak.contactAsk": "Phone numbers and emails can't go in questions, since everyone can see them. Once you buy, you can message the seller privately.",
  "dq.leak.payAsk": "You pay in the app with a card when you buy. The seller can't take cash or Venmo here.",
  "dq.leak.contactAnswer": "Phone numbers and emails can't go in answers, since everyone can see them. Once someone buys, you can message them privately.",
  "dq.leak.payAnswer": "Buyers pay in the app with a card. You can't take cash or Venmo here.",
  // FTUD-42: said under the Ask box before anyone asks how to pay.
  "dq.payByCard": "You pay by card in the app.",
} as const;

addEnglish(enQuestions);

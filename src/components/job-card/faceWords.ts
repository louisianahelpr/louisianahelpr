import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobsHelpr";

/**
 * A step button's words in the reader's language (audit 11-30 High #4: "Message E2E", "Manage job" and "Open the
 * dispute" stayed English under Español). Display only: the labels stay English as data, because pairLabel,
 * hiredHelprFace and the guards read them. English is returned as written.
 *
 * JWO-20 (12-28): the job card had this for its waits only and the job page's bar not at all, so a Spanish reader was
 * told "toque Ya llegué" over a button reading "I've arrived". Every step label of both, and their short pair forms
 * (pairLabel.ts), is here now; the words are the ones the lines above the buttons use (cl.h.*, jl.*).
 * Guard: src/test/helprButtonsInSpanish.test.tsx.
 */
export const FACE_WORDS: Readonly<Record<string, string>> = {
  "Manage job": "jh.face.manage",
  "See the dispute": "jh.face.dispute",
  "The dispute": "jh.face.dispute",
  "Leave a review": "jh.face.review",
  Review: "jh.face.reviewShort",
  "View application": "jh.face.application",
  Confirm: "jh.face.confirm",
  "More options": "jh.face.moreOptions",
  Message: "jh.face.messageShort",
  "Message them": "jh.face.messageShort",
  "I'm on my way": "jh.face.onMyWay",
  "On my way": "jh.face.onMyWay",
  "I've arrived": "jh.face.arrived",
  "Take the before photo": "jh.face.beforePhoto",
  "Before photo": "jh.face.beforePhotoShort",
  "Start working": "jh.face.start",
  Start: "jh.face.startShort",
  "Take the after photo": "jh.face.afterPhoto",
  "After photo": "jh.face.afterPhotoShort",
  "Mark it done": "jh.face.done",
  "Mark fix done": "jh.face.fixDone",
  "Mark my part done": "jh.face.partDone",
  "Accept my spot": "jh.face.acceptSpot",
  "Add your photos": "jh.face.addPhotos",
  "Not finished? Set a day": "jh.face.setDay",
  "Set a different day": "jh.face.otherDay",
  "Ask for a different day": "jh.face.askOtherDay",
  "Change day": "jh.face.changeDay",
  "Can't come back": "jh.face.cantComeBack",
  "Didn't come back": "jh.face.didntComeBack",
  "Something's not right": "jh.face.notRight",
  "Leave series": "jh.face.leaveSeries",
  "Find a job": "jh.face.findJob",
};

export function faceWords(label: string): string {
  if (FACE_WORDS[label]) return wordInLang(FACE_WORDS[label], label);
  const m = /^Message (.+)$/.exec(label);
  return m ? wordInLang("jh.face.message", label, { name: m[1] }) : label;
}

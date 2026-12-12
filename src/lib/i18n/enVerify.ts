/**
 * Waiting on a sign-up's email (owner 2026-11-20, ease batch item 6): /signup's "Check your email to finish" card for
 * someone whose sign-up is still unverified on this device, and /signup-pending's "While you wait" links. Loaded only
 * by those two pages (side effect import). Spanish: esVerify.ts.
 */
import { addEnglish } from "./enRegistry";

export const enVerify = {
  "verify.checkTitle": "Check your email to finish",
  "verify.checkBody": "We sent a link to {email}. Tap it to finish signing up, then you can post, message and pay. Anything you started is kept on this device.",
  "verify.resend": "Send a new link",
  "verify.different": "Use a different email",
  "verify.whileWait": "While you wait",
  "verify.browseJobs": "Browse jobs near you",
  "verify.startPost": "Post a job", // audit 11-30 Low #63: the site's words (was "Start a job post")
  "verify.backToItem": "Back to the item",
  "verify.browseDeclutter": "Browse Declutter",
  // Fix queue 12-03 Q1-14 (FTU-0141): a guest's post or listing is kept only in this browser.
  "verify.keptPostHere": "Your job post is saved in this browser. After you tap the link, come back to this page and we’ll open it for you.",
  "verify.keptListingHere": "Your listing is saved in this browser. After you tap the link, come back to this page and we’ll open it for you.",
  // FTU-0003 / FTU-1679: the "Check your email to finish" card's first button, for someone who confirmed elsewhere.
  "verify.confirmedLogIn": "Already confirmed? Log in",
} as const;

addEnglish(enVerify);

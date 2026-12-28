/**
 * Sign-up's step-1 line saying why the visitor is there (jobIntent.ts signupSubtitle: notify, a Declutter item, a job,
 * a kept job post or listing, a saved item, work), in English. Only Signup draws them, so they ride with Signup (its
 * one importer, inlined in its chunk: I18N_PANEL_DICTS), not enCore, which every page downloads first (land #5223,
 * Q178). Importing this file registers them with t() (enRegistry.ts). Spanish: es.ts.
 */
import { addEnglish } from "./enRegistry";

export const enSignupWhy = {
  "signup.notifySubtitle": "Sign up to get notified when paid work lands.",
  "signup.itemSubtitle": "Sign up and we'll take you straight back to this item.",
  "signup.jobSubtitle": "Sign up to apply, and we'll take you straight back to this job.",
  // Owner 11-20 (ease batch): a guest who started a job post (src/lib/guestPostDraft.ts).
  "signup.postSubtitle": "Your job post is saved in this browser. After you confirm your email, come back here and log in to post it.",
  // Owner 11-21: a guest who filled a Declutter listing (src/lib/guestSellDraft.ts).
  "signup.sellSubtitle": "Your listing is saved in this browser. After you confirm your email, come back here and log in to post it.",
  "signup.saveItemSubtitle": "Sign up and we'll save it for you. We'll take you straight back to where you were.",
  // DBR-10: a guest who tapped "Get an alert when one is listed" (guestAlert.ts).
  "signup.alertSubtitle": "Sign up, confirm your email in this browser, and we'll bring you back to set your alert.",
  // FTU-1530: /become-a-helpr and /become-a-helper land on sign-up with reason=work (vercel.json), then on /browse.
  "signup.workSubtitle": "Sign up to apply for paid local jobs. Next, we'll show you open jobs near you.",
} as const;

addEnglish(enSignupWhy);

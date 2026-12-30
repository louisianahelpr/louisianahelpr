/**
 * Every pop-up hero title (`<DialogHero title=…>`) is SENTENCE CASE: the first
 * word starts with a capital, and every later word is lower case unless it is a
 * proper noun or an acronym (HELPR-DESIGN-SPEC v2 §2, "Sentence case
 * everywhere"; lead 2026-10-21, TRAIN29). It replaces popupTitlesTitleCase,
 * which enforced the older Title Case rule ("Before photos" -> "Before Photos",
 * owner 2026-10-08) that the binding spec has since overturned.
 *
 * Literal strings and the literal words of template strings are read; a `${…}`
 * part is a value (a member's name, a job title, a count) and is skipped. A
 * word after ". ? ! :" starts a new sentence ("Loved it? Share Helpr").
 *
 * @mutate src/components/profile/AvatarCropDialogView.tsx | "Position your photo" | "Position Your Photo"
 * @mutate src/components/PhotoProof.tsx | "After"} photos`} | "After"} Photos`}
 * @mutate src/lib/i18n/enMessages.ts | "msg.editTitle": "Edit message", | "msg.editTitle": "Edit Message",
 * @mutate src/components/admin/AdminApprovalEscalations.tsx | title="Mark this reviewed?" | title="Mark This Reviewed?"
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { en } from "@/lib/i18n/en";

/**
 * Every popup or sheet TITLE primitive (lead 2026-10-21: DialogHero, then
 * BrandConfirmDialog, SheetHero, WhatNextSheet, SignOutConfirmDialog and the
 * sheets that take a `title`). Exact: a new primitive with a title prop is
 * added here, and the inventory count below moves with it. ProUpgradeSheet left the list on 2026-12-07: the
 * component is deleted (memberships retired, FTU-1376 dropped its last caller, InstantPayoutUpgradeSheet).
 */
const PRIMITIVES = ["DialogHero", "SheetHero", "BrandConfirmDialog", "WhatNextSheet", "SignOutConfirmDialog", "FilterSheet", "ChoiceSheet"];

const files = execFileSync("git", ["grep", "-lE", `<(${PRIMITIVES.join("|")})`, "--", "src"], { encoding: "utf8" })
  .split("\n").filter((f) => f && /\.tsx$/.test(f) && !/\.test\./.test(f));

/** The opening tag's attribute text, braces balanced (JSX values hold `>`). */
function openingTags(src: string): { tag: string; attrs: string }[] {
  const out: { tag: string; attrs: string }[] = [];
  for (const m of src.matchAll(new RegExp(`<(${PRIMITIVES.join("|")})\\b`, "g"))) {
    let depth = 0;
    let i = m.index! + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push({ tag: m[1], attrs: src.slice(m.index! + m[0].length, i) });
  }
  return out;
}

/** The value text of `title=` inside one opening tag: "x", {"x"}, {`x`} or {expr}. */
function titleValue(attrs: string): string | null {
  const m = /(?<![\w-])title=/.exec(attrs);
  if (!m) return null;
  let i = m.index + m[0].length;
  if (attrs[i] === '"') return attrs.slice(i, attrs.indexOf('"', i + 1) + 1);
  if (attrs[i] !== "{") return null;
  let depth = 0;
  const start = i;
  for (; i < attrs.length; i++) {
    if (attrs[i] === "{") depth++;
    else if (attrs[i] === "}" && --depth === 0) break;
  }
  return attrs.slice(start, i + 1);
}

/**
 * The words a title SHOWS: a plain literal, a template's literal parts, and in
 * an expression the string BRANCHES (after ? : ?? || &&), never the strings it
 * compares against (`step === "confirmation"`). `${…}` becomes a value marker.
 */
function titles(src: string): string[] {
  const out: string[] = [];
  for (const { attrs } of openingTags(src)) {
    const raw0 = titleValue(attrs);
    if (!raw0) continue;
    // A title from the dictionary (Spanish option, 2026-10-29) is judged by its English words.
    // Walk 12-1 #74: wordInLang("key", "English", …) / wl(…) is judged by the English it falls back to.
    const v = raw0.replace(/\b(?:wl|wordInLang)\(\s*"[\w.]+"\s*,\s*("[^"]*"|`[^`]*`)[^)]*\)/g, "$1")
      .replace(/\b(?:t|tr)\(\s*"([\w.]+)"[^)]*\)/g, (m, k: string) => (k in en ? JSON.stringify(en[k as keyof typeof en]) : m))
      // t(cond ? "a.key" : "b.key"): each key in the choice is judged by its English words too.
      .replace(/"([a-z][\w]*\.[\w.]+)"/g, (m, k: string) => (k in en ? JSON.stringify(en[k as keyof typeof en]) : m));
    const lit = /^"([^"]*)"$/.exec(v) ?? /^\{"([^"]*)"\}$/.exec(v) ?? /^\{`([^`]*)`\}$/.exec(v);
    const parts = lit
      ? [lit[1]]
      : [...v.matchAll(/(?:\?|:|\?\?|\|\||&&)\s*(?:"([^"]*)"|`([^`]*)`)/g)].map((x) => x[1] ?? x[2]);
    for (const raw of parts) out.push(raw.replace(/\$\{[^}]*\}/g, "\u0001"));
  }
  return out;
}

/** Proper nouns a title may capitalise mid-sentence. */
const PROPER = new Set(["Helpr", "Louisiana", "Stripe", "Apple", "Google", "Pay", "ID", "Terms"]);
/** An acronym or code: two or more capitals/digits, hyphens allowed (W-9, 2FA, SMS). */
const ACRONYM = /^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$/;

/** The words that break the rule, empty when the title is sentence case. */
function sentenceCaseProblems(title: string): string[] {
  const bad: string[] = [];
  let start = true;
  for (const token of title.split(/\s+/).filter(Boolean)) {
    const word = token.replace(/^["'“(]+/, "").replace(/["'”).,?!:;]+$/, "");
    if (word.includes("\u0001") || !/^[A-Za-z]/.test(word)) {
      start = false;
    } else if (start) {
      if (!/^[A-Z]/.test(word)) bad.push(word);
      start = false;
    } else if (/^[A-Z]/.test(word) && !PROPER.has(word) && !ACRONYM.test(word)) {
      bad.push(word);
    }
    if (/[.?!:]["'”)]*$/.test(token)) start = true;
  }
  return bad;
}

describe("every pop-up title is sentence case", () => {
  const all = files.flatMap((f) => titles(blankComments(readFileSync(f, "utf8"))).map((t) => ({ f, t })));

  it("reads every real title (exact inventory, both ways)", () => {
    // 162 on 2026-10-21 (builder1g): every title on DialogHero, SheetHero,
    // BrandConfirmDialog, WhatNextSheet, SignOutConfirmDialog, FilterSheet,
    // ChoiceSheet and ProUpgradeSheet (58 when only DialogHero was read). A new
    // title raises it, a deleted one lowers it, in the same commit. 169 on the
    // combined tree: +7 titles from the trains merged after builder1g's base
    // (measured by this test on the rebased TRAIN34). 173 with Builder 5's
    // boards 156/120/142 (2026-10-21): the dispute timeline's one "Timeline"
    // title became four states (Under review, Decision, Withdrawn, Dispute on
    // a failed load), and the delete dialog's and SOS sheet's titles changed
    // in place. 174 on TRAIN A (2026-10-21, measured by this test on the combined
    // tree): +1 board 91 (Save this search). 175: +1 the Stripe Identity sheet
    // (2026-10-21, IdentityCheckSheet: "Verify your ID" and its states). 174:
    // -1 Q1680 (owner 2026-10-21): our W-9 form (W9CollectionDialog) is removed.
    // 175: +1 the Declutter rework (board 117's "I have this" reply sheet).
    // 177: +2 board 141 refund requests (2026-10-21, measured by this test on
    // the rebased tree): RefundRequestDialog and RefundAnswerDialog.
    // 178: + "Approve for the poster?" (the approval queue's confirm, 2026-10-23).
    // 179: + "You have the item back?" (the refund request's one confirm, money review 2026-10-27).
    // 181: +2 Declutter's Buy now sheet (2026-10-28, DeclutterReserveSheet): "Reserve it for 48 hours", "Reserved for you".
    // 180: -1 the refund's "You have the item back?" left BrandConfirmDialog for Declutter's ConfirmSheet (deep audit
    // 2026-10-28 #59), whose title is a prop this reader does not see.
    // 181: + "Agree the handover" (the Declutter handover chat, #3730, DeclutterHandoverTalk).
    // 182: + "Edit listing" (Declutter Manage listing, audit 1028 D1-1, Q2475).
    // 184: +2 the paid-order chat (audit 1028 D2-1, DeclutterOrderTalk): "Message the ${other}" and "Order chat" while it loads.
    // 186: +2 batch 1030e: "Take this listing down?" (the admin's report take-down, B77 DeclutterTakeDown) and
    // "What are you looking for?" (the Wanted hub's quick post sheet, B82 DeclutterWantedViews).
    // 184: -2 DB-5 (owner 2026-10-30: Buy now goes straight to checkout): the Buy now sheet and its two titles are gone.
    // 186: +2 batch 1030 (2026-10-30): "Edit your post" (Wanted) and "How a Helpr helps you list" (B42).
    // 188: +2 the posting stack: "Your free listing is live" (ListedWhatNext) and "${itemName}, photo ${position}" (DeclutterBunchPhotos).
    // 191: +1 BUY-5 "Picked up?" (PickedUpPhotoSheet, the buyer's porch pickup photo preview).
    // 190: +2 batch 3: "Take this post down?" (WantedReportPanel) and "Is it still available?" (DeclutterStillAvailable).
    // 195: +1 JobConfirmation's "Commit to this job?" is now two by role, "Confirm the job is still on" / "Confirm you'll be there" (d86a0f910e).
    // 194: +1 "You’re all set" (SmsPhonePrompt, the phone prompt closes itself once texts are on, 8372dffb4d).
    // 193: +2 train l50 (2026-10-31): "Cash out didn't finish" (InstantPayoutDialog's failed cash-out screen) and
    // "Decline ${dollars(priceCents)}?" (QuoteAnswerControls, Decline asks before it ends a quote).
    // 196: +1 the order chat after the order closes: "Your chat with the ${other}" (DeclutterOrderTalk, b3 train #3892).
    // 197: +1 "Continue where you left off" (DeclutterSellChooser's one Continue row opens a sheet of the kept choices, 2ef8b89f23).
    // 198: +1 "A one-time ID check" (IdentityCheckSheet's DialogHero, B49 train 5, behind identity_check).
    // 199: +1 "Message about this delivery" (the delivery chat, BUY-36, DeliveryTalk).
    // 200: +1 the guest job preview's DialogHero, its title the job's own title or "Job" (b46 GuestJobPreview, train 8).
    // 201: +1 "Report a no-show?" (GroupJobHelpers' crew no-show confirm, b54 JOBS-3, train 10).
    // 202: +1 "Confirm their work?" (GroupJobHelpers, the poster confirms one crew member's work, b60 JOBS-3, train 11).
    // 205: +3 CMP-4 instant book (b80, train 14, 2026-11-01): "Book ${name} now?" / "Book now?" (InstantBookPanel's
    // confirm) and "Decline this booking?" (InstantBookingCard).
    // 206: +1 "More options" (the job page's options sheet, b91-jobpage 09764ab410, train 17).
    // 208: +2 the free item ask (owner mockup 3, 11-01, b103 item page): "Ask for it" (FreeAskSheet) and
    // "How free items work" (DeclutterFreeClaim's rules sheet behind How it works).
    // 210: +2 continue another day (B118, 20261101231015): "Set a day to finish" and "Need another day" (ContinueDaySheet).
    // 209: -1 "Need another day" (ContinueDaySheet has one title for both sides now, Jobs audit 1102b Q2593).
    // 212: +3 "Decline ${posterFirst}’s offer?" / "Decline this offer?" (OfferedActions asks before a direct offer is
    // declined, Q2605) and "Withdraw your offer?" (useWithdrawOffer, Q2604).
    // 215: +3 the poster's cancel title says what it reaches (Q2677, CancellationDialog): "Cancel only the ${day} visit?",
    // "Cancel only this visit?" and "Cancel the whole "${title}" series?" beside "Cancel "${title}"?".
    // 216: +1 "Handed over?" (ShopHandoverActions, the shop seller's handover confirm, Shops H5 20261105182903).
    // 218: +2 the admin's shop-report confirm (ShopReportPanel, Shops H2 20261105182210): "Take this item down?" and "Hide this shop?".
    // 220: +2 the shop chat sheet (ShopTalk, Shops H1 20261105185006): "Message ${t.other_label}" and "Messages" while it loads.
    // 221: +1 the shop order card's review sheet (ShopReviews, Shops H9 20261105230819): "Leave a review".
    // 223: +2 l107: "Take this listing down?" (HomeReportPanel, the admin Homes take-down) and "Offer a trade" (DeclutterOfferTrade, Declutter trades 20261106163703).
    // 225: +2 the Homes chat sheet (HomeTalk, Q2209 20261106182837): "Message ${t.other_label}" and "Messages" while it loads.
    // 228: +3 Shops preorders (20261108184654): "Move ready-by to ${shortDate(pushTo)}?" / "Move ready-by?" (ShopItemPreorderEditor
    // push confirm) and "Cancel this preorder?" (ShopOrderCancel).
    // 229: +1 "Log out?" (DesktopTopNav, the top bar photo's Profile / Settings / Log out menu confirms, F086 b3-jobs-2 11-09).
    // 234: +1 PosterFinish, +3 the service words of the Shops handover (ShopHandoverActions, shops audit 11-08 #3): "Mark complete?",
    // "Is the work done?" and "Problem with the work?" beside the goods titles,
    // +1 "Turn down this permit?" (ShopsPaperworkCard, the admin's Shops paperwork queue, Q1952 20261110195956).
    // 235: +1 "Change your pickup time" (FreeAskSheet's change mode, the asker moves an open free ask, audit 11-10 F359c).
    // 236: +1 "Your review" (YourReviewDialog, the poster reads the review they left, audit 11-10 F278).
    // 237: Messages' batch hide title is two dictionary branches (one / n conversations), F260q 11-11.
    // 238: +1 "Discard your changes?" (ProfileEditForm, leaving Edit profile with unsaved edits, audit 11-10 F261a).
    // 239: +1 "Leave without saving?" (ShopItemEditor asks before leaving unsaved work, Shops audit 2 S2-007, 0410bba4ad).
    // 240: +1 "Leave without saving?" (ShopEditView's back arrow asks before unsaved edits are lost, lead 11-12).
    // 243 (train 1112-j, 2026-11-12): +2 "Withdraw this request?" / "Decline this request?" (ShopCustomRequestsList asks
    // first, S2-023) and +1 "Remove all options?" (ShopItemOptionsEditor, S2-003 a download drops its options).
    // 241 with the next line (design audit area 09, 11-18): -1, Profile's and DesktopTopNav's two "Log out?" are one LogOutConfirmDialog.
    // 242 (Area 04 #2, 2026-11-18): -1 "Filter jobs" (BrowseTasksToolbar's FilterSheet) reads wordInLang now, for Spanish;
    // its English is still sentence case (enJobsHelpr.ts "jh.f.title").
    // 242 (design audit r3, 11-18): EditJobDialog's title is the one literal "Edit job" (was the job name in quotes or
    // "Edit job"); the Report dialog's titles read the dictionary (enReport.ts, r3 #8).
    // 243 (Area 03 M11, 11-18): +1 "More options" (the job card's More is the job page's bottom sheet, JobActionRow).
    // 244 (area 06b stack, 11-18): DeclutterOrderTalk's titles are dictionary branches now (#4720): "Message the buyer" /
    // "Message the seller" and "Your chat with the buyer" / "Your chat with the seller" each count as two.
    // 243 (merge 11-18): 244 above, -1 for Filter jobs below.
    // 245 (train 11-18, one batch): the counts above added together once every 11-18 PR is in (area 06b +2 talk branches,
    // area 03 +1 More options, area 04 -1 Filter jobs, area 09 -1 Log out?, r3 +/-0 ...), measured on the merged tree.
    // 244 (owner 2026-11-20): -1, the free claim's first-time fee screen (FreeClaimFirstTime) is gone with the Declutter $2.
    // 243 (owner 11-20): -1 "Is it still available?" (DeclutterStillAvailable removed with the free-listing ask).
    // 244 (inbox polish 11-20): +1 "Delete this conversation for you?" (useDeleteForMe, the Delete-for-me confirm).
    // 245 (Holiday Hub filters 11-21): +1 "Filters" (the /holidays filter panel, the shared FilterSheet's title).
    // 246 (Jobs audit 11-21, G8): +1 "Accept ${dollars(priceCents)}?" (QuoteAnswerControls, Accept asks first as Decline does).
    // 247 (in-app pay phase W 11-27): +1 "Pay securely" (EmbeddedCheckoutSheet, Stripe's form inside our own popup).
    // 246 (audit 12-1 #126): -1 "Saved searches" (SavedSearches' DialogHero reads jh.f.savedSearches in the member's language).
    // 248 (walk 12-1 #74): titles drawn as wl("key", "English") are read by their English now; the Terms, birthday
    // and phone-prompt titles moved to wl() stay counted, and one wl() title elsewhere is counted for the first time.
    // 248 (walk2 train 12-1, measured): with the front-static parser the #126 "Saved searches" title, now
    // wordInLang("jh.f.savedSearches", "Saved searches"), is read by its English again, so it stays counted.
    // 247 (walk2 train 12-1, measured after the declutter merge): DeclutterHandoverSheets' titles read the dictionary
    // now (t("dhs.…")); "Did ${who} take it?" became t("dhs.didTake", { who: whoWords(who) }), whose nested call this
    // parser does not resolve, so it is not counted; "{Who} didn't pick up?" / "{Who} didn't show?" still are.
    // 249 (Social pages 12-03, slice L2): +2 the admin's shop-link removal confirm (ShopReportPanel): "Remove this link?"
    // and "Remove all links?".
    // 248 (fix queue Q5-156, FTU-1667, 12-3): -1, the admin rail's own "Log out?" is the shared LogOutConfirmDialog now.
    // 250 (fast train 12-3): the train already read 251 before Q5-156 (two titles landed without a count bump), so
    // 251 - 1 = 250.
    // 250 (fix queue 12-3 Q4-09, FTU-0593): +1 "Save before you preview?" (ProfileEditForm, Preview with unsaved edits).
    // Measured 12-5 on the rebased branch: with train/ftux-1203's own ProfileEditForm the parser reads 249 (the train
    // said 250 and was red), so 249 + 1 = 250.
    // 255 (fix queue 12-3 Q1-25, SHO-386, measured 12-6): train/ftux-1203 reads 254 (with this branch's ShopTalk.tsx put
    // back to the train's, the parser read 254, so the train was red); +1 "Block {name}?" (ShopTalk's block confirm).
    // 256 (fix queue 12-3 Q2-02, SHO-069, measured 12-6): +1 "Pause your shop?" (ShopPauseRow's BrandConfirmDialog).
    // 257 (fix queue 12-3 Q2-08, SHO-196): +1 "Couldn't do the work?" (ShopOrderCancel, an at-home service's no-show).
    // 262 (fix queue 12-3 Q2-05, SHO-444, measured 12-7): train/ftux-1203 reads 260 (with this branch's AdminShopsHide.tsx
    // out of the index the parser read 260, so the train was red by 3); +2 "Show {shop} again?" and "Hide {shop}?"
    // (AdminShopsHide's BrandConfirmDialog, Admin > Shops orders).
    // 260 (land #5169, measured 12-7): +1 "Mark this reviewed?" (AdminApprovalEscalations, fix queue 12-3 Q1-01 JOB-566)
    // and +2 "Refund the buyer?" / "Pay the seller?" (DeclutterFlaggedSalesCard's BrandConfirmDialog branches, Q1-05).
    // 259 (land #5169, 12-7): -1 "Unlock instant cash out" (InstantPayoutUpgradeSheet and ProUpgradeSheet deleted as
    // dead files once FTU-1376 took the instant cash-out code off the Money page; knip "Unused files").
    // 261 (merge main after land #5169 into train/ftux-1203, 12-7): the train's 262 already held the three land #5169
    // titles above; -1 "Unlock instant cash out" (ProUpgradeSheet and InstantPayoutUpgradeSheet deleted on main).
    // 263 (land #5187, measured 12-7 on land/fq-1207-1715): +1 "Leave without saving your hours?" (UnsavedHoursGuard's
    // BrandConfirmDialog, fix queue Q3-34 FTU-0654); +1 DeclutterProblemConfirm's `facts ? TITLES[facts.decision] : ""`
    // (Q3-37 DEC-576): the reader takes its "" branch as a title; the TITLES words are a map it does not read.
    // 264 (land #5202, measured 12-7 on land/fq-1207-2312): +1 "Retake your ID photos" (IdentityCheckSheet's SheetHero
    // ternary gains its retake branch, fix queue Q4-42 FTU-0755: an admin's "retake your ID" sends the member here).
    // 265 (land #5209, 12-7 on land/fq-1207-0018): +1 "Pay {name} for this job?" (PayStuckHelprButton's
    // BrandConfirmDialog, jp.adminPayStuck.title, fix queue JOB-563: Admin > Jobs pays the Helpr on a stuck job).
    // 267 (fix queue Q1-25 SHO-255, 12-8): +2 ShopProblemSides' "Tell us your side" (tr("sho.side.tell")) and
    // "Take back your report?" (tr("sho.withdraw.confirmTitle")).
    // 268 (fix queue 12-3 Q3-18 review, FTU-1146): +1 "Nothing on the porch?" (NoShowSheet's title for a porch buyer,
    // t("dhs.nothingOnPorch")).
    // 269 (fix queue Q4-40 FTU-0290, 12-9): +1 "Add a pet now?" (PetPicker's BrandConfirmDialog, t("postJob.pet.leaveTitle")).
    // 270 (train integrate 12-9): the train already counted 269 before Q4-40 landed (one title added without a bump),
    // so Q4-40's +1 makes 270.
    // 275 (fix queue 12-3 Q4-73, measured 12-9 on fx/Q4-73-1205): train/ftux-1203 reads 272 (two titles added on the
    // train without a bump); +3 here: DisputeDialog's per-side title follows its chip ("Report a problem" / "Dispute
    // this job", was "Something's not right"); the dispute timeline's "Under review" became "Dispute open" / "Our team
    // is deciding"; and the Helpr's new escalate confirm, "Ask Helpr support to decide?" (useHelperEscalateDispute's
    // BrandConfirmDialog, t("jw.dispute.askSupportTitle")).
    // 276 (train integrate 12-9): train/ftux-1203 read 273 by the time Q4-73 landed (one more title added on the
    // train without a bump), so Q4-73's +3 makes 276.
    // 277 (land #5229, 12-09): job visits' "Cancel this visit?" (JobVisitPanel's BrandConfirmDialog).
    // 276 (bank only, owner 2026-12-11, OWN-7): -2, InstantPayoutDialog deleted with its "Cash out didn't finish" and
    // "Cash out instantly" titles. Before that 278: +1 "Block {name}?" in BlockUserDialog, now read from the dictionary (Q4-48, FTU-0473).
    // 277 (Dec 11 train, land/decl-1211): +1 title from the train's own features after OWN-7's -2.
    // 278 (FTUD batch, land #5259, 12-11): +1 "Take back your request for {n} items?", the bundle request's
    // take-back confirm (DeclutterBundleRequests' ConfirmSheet, t("dof.bq.takeBackQ"); 5de17214d1). The edit
    // listing's leave confirm reuses the existing "Leave without saving?" (dset.leaveQ), so it adds no title.
    // 279 (DEC-572, PR #5291, 12-13): +1 "Stop this sale?", the admin's stop-sale confirm on a reported listing a buyer
    // reserved or paid for (DeclutterStopSale in DeclutterTakeDown.tsx).
    // 280 (DEC-492, train 12-15): +1 "Appeal this strike", the member's strike appeal sheet (DeclutterStrikeAppeal.tsx,
    // SheetHero t("dsl.strike.appealTitle")).
    // 281 (fix/audit-ml-1215-sho-05, 12-15): +1 "Pause your shop?", the shop owner's pause confirm (SHO-177, ShopView's
    // BrandConfirmDialog, t("shv.pauseConfirmTitle")).
    // 282 (SHO-239, fix/audit-ml-1216-sho-02): +1 "Accept {name}'s order?", the Shop dashboard's accept confirm names
    // the buyer when the first-name read has it (t("shb.dash.acceptTitleName")).
    // 281 (SHO-085, fix/audit-ml-1216-sho-01): -1, ShopView's own pause confirm is gone (the page shows ShopPauseRow,
    // whose "Pause your shop?" confirm was already counted).
    // 282 (SHO-280, Shops audit 12-03): +1 "Delivered?", a shop delivery's confirm (ShopHandoverActions, t("sho.ho.deliveredQ")).
    // 283 (ml-sho-04, 12-16, SHO-317): +1 "The buyer wasn't there?", the shop's no-show title on an order it delivers
    // (ShopCancelOrder's BrandConfirmDialog, t("sho.cx.noShowTitleDelivery")).
    // 285 (train/audit-ml-1216-shops, counted against origin/main's 280): the five above are "Accept {name}'s order?",
    // "Delivered?", "The buyer wasn't there?", ShopItemEditor's "Take it off your shop to change the kind?" (a live
    // item's kind change, fix/audit-ml-1215-sho-04) and shopsUi's "What the badges mean" (SHO-431, the badges sheet).
    // 286 (audit-ml-1216 job-07, on top of main's 285, JOB-309): +1 "Approve without the fix?", CompletionChoiceSheet's SheetHero while a
    // requested fix is still owed.
    // 289 (audit lane job-13, on main's 285 + job-07, 12-16): +3 admin confirms: "Dismiss this report?" (AdminReports, JOB-573), "Approve
    // {n} people?" (AdminIDVReview bulk approve, JOB-584) and "Release this hold?" on a held payout batch (BatchRow,
    // JOB-586).
    // 291 (same lane): +2 "Lift this restriction?" (ActiveRestriction, JOB-579) and "Release this job's payout hold?"
    // (JobPayoutHolds, JOB-577).
    // 291 (ftu train on the merged jobs train 5e8212396d): +1 "Happy birthday", the birthday greeting when no name is saved
    // (FTU-0130, fd.bday.titleNoName), and -1 "Application sent" (ApplicationSentDialog), which now reads
    // w("jh.sent.title", ...) for Spanish (FTU-0376), a form this inventory does not read; its English stays sentence case.
    // +2 (SHO-338): ShopCustomRequestsList's priced-request confirms "Turn down this price?" (shb.req.turnDownTitle) and
    // "Take back your price?" (shb.req.takeBackTitle).
    // +1 (SHO-391, 12-21): "Remove this message?", the admin's confirm on a reported shop chat message.
    // +4 (audit train 12-22): "Payment methods" and "Remove this card?" (PaymentMethods), "How it works"
    // (GuestHowItWorksSheet) and the second form of HiredPayoutSetupDialog's "You're hired" title (one step or two).
    // +4 (audit train 2026-12-22, FTU saved addresses): "Edit address", "Add an address", "Saved address" (the address popup's
    // three titles) and "Remove this address?" (its confirm).
    // 304 (JOB-576, 12-22): +2 the second step of an admin's Deny (DenyPayoutDialog): "Refund the customer?" and "Deny with
    // no refund?" beside "Deny this payout".
    // 305: +1 "No refund to send", the same step when the payout is already denied and no job is left to refund.
    // 307: +2 the Shops handover problem sheet's two later states: "You were there?" (sho.ho.wasThereTitle) and
    // "What's wrong with the order?" (sho.ho.afterTitle).
    // 308: +1 "Refund by hand", the title of that step when only crew jobs are left (DenyPayoutDialog).
    // 310 (jobs audit, 12-26): +2 "Is the fix done?" (MarkFixDoneConfirm, JOBS-24) and "New date or time for this job"
    // (ScheduleChangeControl); "Hire {name}" is now "Offer the job to {name}".
    // 311 (audit, 12-28): +1 the check before a Helpr's photo goes on their public page (yp.pick.checkTitle, PRO-01).
    // 315 (admin audit, 12-27): +4 questions before one tap: "Make this person an admin?", "Block iPhones older than build {n}?",
    // "Let this member back in?" and "Close this report as handled?" beside "Dismiss this report?".
    // 316 (jobs-post audit, 12-28): +1 "Cancel this request?" on the poster's quote page (JPO-21).
    // 317 (Shops audit, 12-28): +1 "Remove this photo?", the check before an item's photo is taken off (sed.removePhotoTitle).
    // 321 (messages audit, 2026-12-28): +4 "Send {name} your location?", "Send them your location?",
    // "Delete this message?" (one never sent) and "Block this person?" (the Declutter chats).
    // 329 (Homes audit, 2026-12-28): +8 the Homes confirms and sheets that read their title from enHomes.ts.
    // 331 (JWO-23, 12-28): +2 one crew member's part: "Something's not right with {name}'s work" and "Take this report back?".
    // 330 (12-28): -1 "Block this person?" is Declutter's own confirm sheet now, as every Declutter question is.
    // 331 (JWO-05, 12-29): +1 "{name} isn't here?", the report about a member who only says they came.
    // 332 (JWO-20, 12-29): the Give up dates question reads one date and many from two titles.
    expect(all.length).toBe(332);
  });

  it("the rule itself: catches Title Case and a lower-case start, allows names and acronyms", () => {
    expect(sentenceCaseProblems("Position Your Photo")).toEqual(["Your", "Photo"]);
    expect(sentenceCaseProblems("delete this note?")).toEqual(["delete"]);
    expect(sentenceCaseProblems("Loved it? Share Helpr")).toEqual([]);
    expect(sentenceCaseProblems("Sign your W-9")).toEqual([]);
    expect(sentenceCaseProblems("Happy birthday, \u0001")).toEqual([]);
  });

  it("no title breaks sentence case", () => {
    const bad = all
      .map(({ f, t }) => ({ f, t, words: sentenceCaseProblems(t) }))
      .filter((x) => x.words.length > 0)
      .map(({ f, t, words }) => `${f}: "${t.split("\u0001").join("${…}").trim()}" (${words.join(", ")})`);
    expect(bad).toEqual([]);
  });
});

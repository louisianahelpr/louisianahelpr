/**
 * A SENTENCE THAT ENDS ON A "FIRST L." NAME HAS ONE PERIOD (lead, 2026-10-23, seen on the Approve sheet: "the $25 job
 * price is released to Hallie H.. If something isn't right ...").
 *
 * formatName / member_display_name write a member as "First L.", so a sentence that puts its own period after the
 * name prints two. The one shared place is endSentence() (src/lib/utils.ts): it adds the period only when the text
 * does not already end in one. The class: in every non-test .ts/.tsx under src, an interpolation of a person's name
 * ({...name...}, ${...name...}, helper / poster / first / other variables) followed directly by a literal "." must go
 * through endSentence, or be listed below with why its value can never end in a period (an admin's full name, a
 * file name). The list is EXACT, both ways.
 *
 * @mutate src/lib/utils.ts |   return /[.!?]$/.test(t) ? t : `${t}.`; |   return `${t}.`;
 */
import { describe, it, expect } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { endSentence, formatName } from "@/lib/utils";

const ROOT = join(__dirname, "..", "..");

/** Interpolations whose value can never end in "." (so a literal period after them is the only one). EXACT. */
const NEVER_ENDS_IN_A_PERIOD: Record<string, string> = {
  "src/components/admin/AdminMarketing.tsx::${who}.": "the picked group (\" in Lafayette\", \" who hire\"), not a person",
  "src/components/admin/AdminPayoutBatches.tsx::${batch.helper_name}.": "an admin view; helper_name is the Helpr's full legal name from the payout row, not First L.",
  "src/components/admin/AdminSettings.tsx::${confirmRemove?.name || \"this user\"}.": "an admin's full name from the admin list (admins see full names, Q2365)",
  "src/components/profile/profileEditForm/usePortfolio.ts::${file.name}.": "a file name, not a person",
  "src/components/admin/adminJobs/RemoveJobDialog.tsx::{detailJob?.helper_id ? \" and assigned Helpr\" : \"\"}.": "two string literals, neither ends in a period",
  "src/components/refund/RefundRequestDialog.tsx::${first}.": "firstNameOf(): the first name only",
  "src/lib/i18n/enJobWorking.ts::{first}.": "jw.refund.sent: {first} is the same firstNameOf(), the first name only",
  "src/lib/i18n/esJobWorking.ts::{first}.": "the same toast in Spanish: a first name only",
  "src/content/giftGuidesEsFun.ts::${name}.": "the same swipeSavedOne in Spanish: a gift's product name, never a member's First L. name",
  "src/content/giftGuideFun1120.ts::${name}.": "swipeSavedOne (2026-11-20): a gift's product name from the swipe deck, never a member's First L. name",
  // FTU-0849 (Q4-56): the manager cards' toasts moved into the dictionary (dsl.mgr.asked / managingFor / ended / sentTo).
  "src/lib/i18n/enDeclSell.ts::{name}.": "dsl.mgr.asked / dsl.mgr.ended: {name} is firstName(picked.full_name) or declutter_manager_first_name(), a first name only (manager mode, 20261101181005)",
  "src/lib/i18n/enDeclSell.ts::{seller}.": "dsl.mgr.managingFor / dsl.mgr.sentTo: {seller} is declutter_manager_first_name(), the seller's first name only (manager mode, 20261101181005)",
  "src/lib/i18n/esDeclSell.ts::{name}.": "the same toasts in Spanish: a first name only",
  "src/lib/i18n/esDeclSell.ts::{seller}.": "the same toasts in Spanish: the seller's first name only",
  "src/lib/i18n/enFree.ts::{name}.": "free.youPicked (FTU-1763, Q4-80): {name} is the first word of member_display_name, cut in SQL (declutter_order_other_first_name / declutter_free_picked_for_item), never a First L. name",
  "src/lib/i18n/esFree.ts::{name}.": "the same free.youPicked in Spanish: the first name only",
  "src/lib/i18n/esFreeAsk.ts::{name}.": "fask.fromName in Spanish (FTUD batch 12-11): {name} is giverFirstName, formatName(name).split(\" \")[0] in DeclutterFreeClaim, the first word only, or \"the giver\"",
  "src/components/admin/settings/DeclutterCheckHoldPrompt.tsx::${others === 1 ? \"it\" : \"them\"}.": "two pronoun literals (\"it\" / \"them\"); `others` is a count, not a person",
  "src/lib/i18n/enFrontDoor.ts::{who}.": "Unsubscribe's Spanish-ready copy (fd.unsub.*, round 2 12-01): {who} is an email address or \"this address\", never a person's name",
  "src/lib/i18n/enHomes.ts::{who}.": "hm.lease.signedBy (LeaseSigned, HOM-10): {who} is each signer's name followed by the time they signed in brackets, so it always ends in ')'",
  "src/lib/i18n/esHomes.ts::{who}.": "the same hm.lease.signedBy in Spanish: always ends in ')'",
  "src/lib/i18n/enListForSeller.ts::{name}.": "lfs.loadFailed (ListForSellerPanelOpen): {name} is posterFirstName(), the seller's first name only, or \"the seller\"",
  "src/lib/i18n/esListForSeller.ts::{name}.": "the same lfs.loadFailed in Spanish: the seller's first name only",
  "src/lib/i18n/esListForSeller.ts::{who}.": "lfs.ap.removeBody in Spanish (ListedForYouCard): {who} is helpr_first_name, a first name only, or \"Su Helpr\"",
  "src/lib/i18n/enListingParts.ts::{name}.": "Sell a bunch's toasts (lp.bv.moved*/removed): {name} is an item's own title (nameOf), never a person",
  "src/lib/i18n/esAccount.ts::{name}.": "sim.cancelled (SignInMethodsCard): {name} is a sign-in provider's name (Google, Apple), never a person",
  "src/lib/i18n/esFrontDoor.ts::{who}.": "the same Unsubscribe copy in Spanish: {who} is an email address or \"esta dirección\", never a person's name",
  "src/lib/i18n/esListingParts.ts::{name}.": "the same toasts in Spanish: {name} is an item's own title (nameOf), never a person",
  "src/pages/auth/Unsubscribe.tsx::${who}.": "an email address or \"this address\"",
  "src/components/auth/LoginAlreadySignedInCard.tsx::${lastName[0]}.": "shortName() builds the First L. form itself: the period is the last-name initial's own, and it ends the name, never a sentence",
  "src/lib/i18n/enTracker.ts::{name}.": "trk.arrivalWayOut (FTU-0513): ArrivalWayOutNote passes the poster's first word only (posterName split on spaces, [0]) or trk.share.posterFallback (\"the person who posted it\"), never a First L. name",
  "src/lib/i18n/esTracker.ts::{name}.": "the same trk.arrivalWayOut in Spanish: the poster's first word only, or \"la persona que lo publicó\"",
  "src/lib/i18n/enMessages.ts::{name}.": "msg.deleteBody (JOB-554) and msg.blk.lookupFailed (JOB-448): Messages.tsx and BlockUserDialog.tsx pass the name with any trailing . ! ? removed, so the sentence's own period is the only one",
  "src/lib/i18n/esMessages.ts::{name}.": "the same msg.deleteBody and msg.blk.lookupFailed in Spanish, with the same trimmed name",
  "src/pages/posts/CompletionChoiceSheet.tsx::${first}.": "the sent-back toast: first is helperName's first word only (split on spaces, [0]), never a First L. name",
  "src/components/job-card/RunningLateSheet.tsx::${first}.": "JOB-610's sent toast (Q4-61): first is posterName's first word only (split on spaces, [0]), never a First L. name",
  "src/lib/i18n/enDeclDeliver.ts::{who}.": "ddw.q462.endCollected*/endFault* (FTU-1274, Q4-62): customerEndLine's who is helpr_task_view's helpr_first_name (a first name only) or ddw.yourHelpr (\"Your Helpr\"), never a First L. name",
  "src/lib/declutter/deliveryCustomerEndLine.ts::${who}.": "the English of the same ddw.q462.endCollected* lines, inlined for wordInLang (land #5225 bundle fix): who is helpr_task_view's helpr_first_name (a first name only) or ddw.yourHelpr (\"Your Helpr\"), never a First L. name",
  "src/lib/i18n/esDeclDeliver.ts::{who}.":"the same ddw.q462 end lines in Spanish: the Helpr's first name only, or ddw.yourHelpr (\"Su Helpr\")",
  "src/lib/i18n/esQuotePages.ts::{name}.": "qt.cancelOne in Spanish (JPO-21): QuoteRequestPage's cancelWarning passes the quoter's first word only (split on spaces, [0]) or aMember() (\"A member\"), never a First L. name",
  "src/lib/i18n/esDeclRefund.ts::{who}.": "drt.droppedToast in Spanish (Q3-42): DeclutterReturnBuyer's who is useOrderOtherPerson().who, the other person's first word only or their role (\"the seller\"), never a First L. name",
};

function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(join(ROOT, p)).isDirectory()) return walk(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) && !/\.d\.ts$/.test(n) ? [p] : [];
  });
}

/** A variable that holds a person: name / *Name, helper*, helpr*, poster*, first, other*, seller*, buyer*, who. */
const PERSON = /\b(?:name|\w+Name|full_name|helper\w*|helpr\w*|poster\w*|first|other\w*|seller\w*|buyer\w*|who)\b/;
const SITE = /(\$?\{[^{}\n]*\})\.(?=[\s<"'`]|$)/gm;

function sites(file: string): string[] {
  const src = readFileSync(join(ROOT, file), "utf8");
  const out: string[] = [];
  for (const m of src.matchAll(SITE)) {
    const expr = m[1];
    if (!PERSON.test(expr) || /endSentence\(/.test(expr)) continue;
    // A comment, or a member access the period belongs to (`{a.b}.c` never matches the lookahead).
    out.push(`${file}::${expr}.`);
  }
  return out;
}

describe("a sentence ending on a First L. name has one period", () => {
  const files = walk("src").filter((f) => !f.startsWith("src/test/"));

  it("reads the real source (floor: 1500 files on 2026-10-23)", () => {
    expect(files.length).toBeGreaterThan(1500);
  });

  it("endSentence adds a period only when the text has none", () => {
    expect(endSentence(formatName("Hallie Harper"))).toBe("Hallie H.");
    expect(endSentence("your Helprs")).toBe("your Helprs.");
    expect(endSentence("Done!")).toBe("Done!");
  });

  it("every name that ends a sentence goes through endSentence, or is listed with why it never ends in a period", () => {
    const found = [...new Set(files.flatMap(sites))].sort();
    expect(found).toEqual(Object.keys(NEVER_ENDS_IN_A_PERIOD).sort());
  });
});

/**
 * GUARD (owner 2026-10-05: "there needs to be some rules that the duplicates
 * can not be added"): on 2026-10-05 three review findings were filed twice,
 * once by the lane that fixed them and once again as "follow-ups to file"
 * (Q1333/Q1334/Q1335 duplicated the money lane's own fixes), so the open count
 * carried finished work.
 *
 * Rule: every open item filed from a review carries ONE stable tag,
 * `finding: <reviewer>@<reviewed-sha>#<n>`, written by whoever files it.
 * openNoDuplicateItems (via scripts/lib/openQueue.mjs itemOriginKey) then
 * treats two numbers with one tag as one item and fails.
 *
 * This file: (1) every review item filed AFTER the rule (number above
 * LAST_UNTAGGED, the highest number when it landed) carries a tag; older items
 * are not counted, so the auto-tick bot closing one never breaks a baseline
 * (a 2026-10-05 exact count of 85 did exactly that on bot PR #2350);
 * (2) the tag really is the origin key.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs module, no declaration file
import { itemOriginKey, queueText } from "../../scripts/lib/openQueue.mjs";
import { isFeedMirrored } from "../../scripts/lib/openFeeds.mjs";

// @mutate scripts/lib/openFeeds.mjs | export const isFeedMirrored = (text) => tagsOf(text).length > 0; | export const isFeedMirrored = (text) => false;
// @mutate scripts/lib/openQueue.mjs |   if (f) return `finding ${f[1].toLowerCase()}`; |   if (f) return null;
// @mutate src/test/reviewFindingsCarryATag.test.ts | !TAGGED.test(l) && !isFeedMirror(l) && !isFeedMirrored(l);\n} | !TAGGED.test(l);\n}
// @mutate src/test/reviewFindingsCarryATag.test.ts | return entries.filter((q) => !all.includes(q));\n} | return [];\n}
// @mutate src/test/reviewFindingsCarryATag.test.ts | const wholeQueue = queueText(process.cwd());\n | const wholeQueue = "";\n

const OPEN = readFileSync(join(process.cwd(), "docs/OPEN.md"), "utf8").split("\n");
const REVIEW = /\b(?:review(?:ed)?|should-fix|must-fix)\b(?!:(?:record|report)\b)/i; // `npm run review:record` / `review:report` are script names, not a review
const TAGGED = /\bfinding: [a-z0-9-]+@[0-9a-f]{7,40}#\d+/i;
// An item mirrored from an alert feed already carries ONE stable origin tag,
// its `feed:` key (scripts/lib/openFeeds.mjs; open-sync-trackers.mjs files one
// item per source). Its title is the alert's, so "nightly-red: main: sensitive
// review record" (Q1654, bot PR #2717, 2026-10-12) says "review" without being
// a reviewer's finding.

// The highest item number when the rule landed (2026-10-05). Items above it
// are filed under the rule and must carry a tag.
const LAST_UNTAGGED = 1373;

const ITEM_LINE = /^- \[[ x~]\] \*\*Q\d+/;
const ITEMS = OPEN.filter((l) => ITEM_LINE.test(l));
const num = (l: string) => Number(/\*\*Q(\d+)/.exec(l)![1]);
/**
 * Items that say "review" but were NOT filed from a review (an owner decision
 * about the ban settlement REVIEW feature, say). Exact both ways: an entry
 * must still be an untagged review-worded item, or it is removed.
 */
// @two-way src/test/reviewFindingsCarryATag.test.ts:NOT_FROM_A_REVIEW is exact: every entry is still untagged and review-worded
const NOT_FROM_A_REVIEW: Record<string, string> = {
  Q2896: "Shops deep audit 12-03 SHO-169 (lane ml-sho-04 re-filed 12-15); \"needs lh-money-escrow review\" names the review its sales pause will need, not a filed finding",
  Q2883: "audit finding FTU-0910 (fix queue 1203 Q4-39, Holiday Hub events with no 2026 date); \"V-556 review\" (12-07) names the review of its own data fix, whose notes moved 21 cards to the undated list, not a filed review finding",
  Q2812: "Builder 2's own prod measurement of get_my_activity_cores for Home (11-15); \"lh-authz-rls review\" names the review its lean read will need, not a filed finding",
  Q2805: "Builder 2's own prod measurement of export_my_data (11-14); \"lh-authz-rls review\" names the review its rebuild needs, not a filed finding",
  Q2792: "check:changed a11y-prod sweep 11-10 (lead); \"Review\" is the completed job page's card button whose axe label mismatches, not a filed review finding",
  Q2759: "owner requests 11-05 and the share-profile audit (tagged auditor@71bf37a714 by letter); \"review\" is the profile's member reviews (hide one between a person's own accounts), not a filed review finding",
  Q2760: "share-profile audit 2026-11-05 M2 M3 L3 L4 L6 L8 (Builder 2); \"reviews\" is the public profile's member reviews section, not a filed review finding",
  Q2742: "Builder 3's own prod measurement of get_jobs_for_my_applications (11-05); \"lh-authz-rls review\" names the review its fix needed before queueing, not a filed finding",
  Q2707: "the audit's POST-SPEED2 speed item (lead 10-30); \"content-review cards\" is the admin screen whose photos keep their originals, not a filed finding",
  Q2664: "account audit 1102d's not-walked list (Builder 176, 11-02); \"review 85\" / \"review 91\" count the review notification kind on the test seats (Builder 2, 11-04), not a filed finding",
  Q2711: "lead 10-30 push-reach item; \"in review\" is the App Store review of release 1.0.4, not a filed finding",
  Q2408: "board 45's owner-approved build (Any time this week, owner: BUILD); \"lead review\" and \"re-review\" name the lh-authz-rls reviews of its own build (Builder 93/97, 11-04), not a filed finding",
  Q2037: "the owner's 12-idea list (2026-10-17, notifications grouped by job); \"Sensitive-Review\" names the review its faces half will need, not a filed finding",
  Q2008: "the owner's 12-idea list (2026-10-17, Helprs near you); \"review:record\" and its Sensitive-Review mention name its screenshot step and the lh-authz-rls review of its own build (Builder 92, 11-04), not a filed finding",
  Q2083: "the owner-adopted tax memo item (2026-10-17); \"lh-money-escrow review\" names a step of its own done-when, not a filed finding",
  Q2331: "an owner-call item filed while fixing Q2327 (2026-10-21); \"Review fix\" and \"re-review\" name the lh-authz-rls review of its own fix (Builder 86, 11-03), not a filed finding",
  Q2001: "the owner's 12-idea list (2026-10-17, ALL-CAPS status pills); \"review:record\" and \"reviewed\" name its screenshot step and the lead's triage, not a filed finding",
  Q2708: "audit finding AUD31-61; 'review' refers to the lead's security sign-off",
  Q2705: "an audit finding (AUD31-66, Speed part 3, 10-31); \"lh-authz-rls review PASS\" names the review of its own option B migration (Builder 2, 11-07), not a filed finding",
  Q2709: "an audit finding (OWN-SHARED, owner rule 10-29); \"review response\" names the Declutter review-response text box it converted (Builder 92, 11-04), not a filed review finding",
  Q2583: "an audit 1102a finding (Auditor 1, 11-02); \"listings to review\" names an Admin Settings card, not a filed review finding",
  Q2624: "an audit 1102c finding (row P6, 11-02); \"review left\" is a Declutter preview stage (the buyer left a review), not a filed review finding",
  Q1695: "the loading-states measurements item (builders 164/165, 2026-11-02); \"a review\" is a member's rating on the profile screen it measured, not a filed finding",
  Q2557: "a Q1415 e follow-up the lead filed on 2026-11-02 (crew cancel fee quote vs a frozen member); \"ban review\" is the member's ban-review state, not a filed finding",
  Q2484: "the owner-approved Jobs ease-of-use list (2026-10-29, audit page UX-3/4/6/7, builder 73); \"review\" is the review prompt it adds after I got it / Mark done, not a filed finding",
  Q2478: "the owner's Jobs best-in-class item (2026-10-29: trust line, reply speed, Get help now); \"review\" names the lh-authz-rls pass on get_reply_speed and the reviews feature, not a filed finding",
  Q2476: "the lead's photo-edit follow-up to Q2475 (2026-10-29); \"review\" is the listing going back to pending_review, not a filed finding",
  Q2435: "the owner-approved busy-area map item (lead 2026-10-27, growth lane); \"lh-money-escrow review\" names a review its build will need, not a filed finding",
  Q2434: "the owner-approved favorite Helprs item (lead 2026-10-27, growth lane); \"lh-authz-rls review\" names a review its build will need, not a filed finding",
  Q2417: "Lander 9's measured e2e red (2026-10-27); \"Review bar\" is the Post a job screen's floating Review bar, not a filed finding",
  Q2374: "ui-builder-5's parked Explore follow-up WIP (2026-10-23); \"not yet reviewed\" is its own screenshots still to look at, not a filed finding",
  Q2361: "the owner's completion-notice-counts-photos item (2026-10-23); \"Review them\" is the notice's own copy and the code-review it names found a bug fixed in the same branch, not a filed finding",
  Q2328: "an owner question about the member-to-member review notice (double-blind reviews), filed with Q2327; not a code reviewer's finding",
  Q2275: "the owner's saved-searches-for-every-section feature item (board 91, lead 2026-10-21); \"review on the migration\" names a review its build will need, not a filed finding",
  Q2272: "an owner decision on board 141 (a refund-request feature), mapped by Builder 5 on 2026-10-21; its \"review\" wording describes how disputes are decided today, not a filed finding",
  Q1790: "Apple's App Review (the reviewer's demo password), found preparing the 1.0.4 resubmission; not a code reviewer's finding",
  Q1791: "Apple's App Review rule 5.1.1(v), found preparing the 1.0.4 resubmission; not a code reviewer's finding",
  Q1892: "\"Identity Review\" is the admin screen's title (the reds lane looked at /admin?view=idvreview at 375 on prod); not a code reviewer's finding",
  Q2112: "the lead measuring prod analytics_events (robot traffic in the sign-up funnel), salvaged from ready/train-big-1016; not a code reviewer's finding",
  Q2082: "the owner's jobs-fee feature item; it lists lh-money-escrow review points of slice 3a as before-the-flip conditions, not a filed finding",
  Q1901: "the loading-states budget red mirrored from a CI run; \"lead review\" notes why the budget was left, not a filed finding",
  // Q2229 (the owner's D4 lease feature, Homes) moved to docs/NOT-LAUNCHED.md on 2026-11-01 (owner rule: unlaunched
  // areas are not open items). Re-add its entry here if it moves back into the queue.
  // Q2555 (Declutter shipping debts; shipping is testers-only) moved there on 2026-11-04 the same way; its entry was
  // Q2555: "the shipping spec's own section 5.3 \"Debts (review fix 4)\" (lead 11-01, not built tonight); it cites the spec, not a filed finding",
};
/**
 * An item MIRRORED from a feed (nightly-red issue, ops ledger, audit bus) is
 * not a review finding even when the feed's title says "review": it already
 * has one stable origin key, its `Mirrored <date> from <source>` (itemOriginKey
 * "origin ..."), so openNoDuplicateItems already refuses a second copy. Bot PR
 * #2705 went red here on "nightly-red: main: Sensitive review record is red."
 * (the sensitive-review workflow's own name), mirrored by
 * scripts/open-sync-trackers.mjs, which can never write a finding tag.
 */
const isFeedMirror = (l: string) => String(itemOriginKey(l) ?? "").startsWith("origin ");
function isUntaggedReviewItem(l: string): boolean {
  return REVIEW.test(l) && !TAGGED.test(l) && !isFeedMirror(l) && !isFeedMirrored(l);
}
function untaggedNewAll(): string[] {
  return ITEMS.filter((l) => num(l) > LAST_UNTAGGED && isUntaggedReviewItem(l)).map((l) => `Q${num(l)}`);
}
function untaggedNew(): string[] {
  return untaggedNewAll().filter((q) => !(q in NOT_FROM_A_REVIEW));
}
/**
 * The entries that are not an untagged review-worded item ANYWHERE in the queue
 * (docs/OPEN.md + the done archives). Reading OPEN.md alone turned every bot PR
 * red that ticked a listed item: open-auto-tick moves the line to an archive and
 * may only change docs paths, so it cannot edit this file (Q2476, PR #3820,
 * 2026-10-31). A ticked entry exempts nothing, because untaggedNew reads OPEN.md
 * only, and whoever next edits this list may drop it.
 */
function staleExemptions(entries: string[], queueLines: string[]): string[] {
  const all = queueLines.filter((l) => ITEM_LINE.test(l) && num(l) > LAST_UNTAGGED && isUntaggedReviewItem(l)).map((l) => `Q${num(l)}`);
  return entries.filter((q) => !all.includes(q));
}

describe("review findings carry one stable tag, so a finding cannot be filed twice", () => {
  it("every review item filed after the rule carries a finding tag", () => {
    expect(ITEMS.length).toBeGreaterThan(0); // reads a real queue (196 open on 2026-10-07; 32 on 2026-11-07 after the owner's tick sweep)
    expect(untaggedNew(), "file review findings with `finding: <reviewer>@<sha>#<n>`").toEqual([]);
  });

  it("NOT_FROM_A_REVIEW is exact: every entry is still untagged and review-worded", () => {
    const wholeQueue = queueText(process.cwd());
    expect(staleExemptions(Object.keys(NOT_FROM_A_REVIEW), wholeQueue.split("\n"))).toEqual([]);
  });

  it("an entry the bot ticked into an archive is not stale; a number nowhere, or a line now tagged or not review-worded, is (bot PR #3820)", () => {
    const worded = (n: number, s: string, tail = "") => `- [${s}] **Q${n} MEDIUM back to review on save.**${tail}`;
    // open, or ticked by the bot and moved to the archive: the queue holds both
    expect(staleExemptions(["Q2000", "Q2001"], [worded(2000, "~"), "", worded(2001, "x", " DONE (auto-tick).")])).toEqual([]);
    expect(staleExemptions(["Q2002"], [worded(2000, "~")])).toEqual(["Q2002"]);
    expect(staleExemptions(["Q2000"], [worded(2000, "x", " finding: lh-money-escrow@abc1234#3")])).toEqual(["Q2000"]);
    expect(staleExemptions(["Q2000"], ["- [x] **Q2000 MEDIUM a copy fix.** DONE."])).toEqual(["Q2000"]);
    // below the rule's first number an entry exempts nothing
    expect(staleExemptions(["Q1000"], [worded(1000, "x")])).toEqual(["Q1000"]);
  });
  it("a feed-mirrored item is not a review finding; a hand-filed review line still is (#2705)", () => {
    const mirrored =
      "- [ ] **Q1652 MEDIUM nightly-red: main: Sensitive review record is red.** Mirrored 2026-10-12 from nightly-red issue #2687 and alert-ledger row e41c806b9175 by `scripts/open-sync-trackers.mjs`: find the root cause, fix it, re-run the source's own detector. feed: issue #2687 · feed: ledger e41c806b9175.";
    expect(isUntaggedReviewItem(mirrored)).toBe(false);
    const handFiled = "- [ ] **Q9999 MEDIUM The lh-authz-rls review found the crew RPC skips the ban check (filed from the 2026-10-12 review).**";
    expect(isUntaggedReviewItem(handFiled)).toBe(true);
    // A hand-filed line that merely says "mirrored" without a feed source keeps the rule.
    expect(isUntaggedReviewItem("- [ ] **Q9998 LOW review: mirrored the copy fix to Android.**")).toBe(true);
  });

  it("a feed-mirrored item is tagged by its feed key; a plain review-worded one is not", () => {
    const mirrored = "- [ ] **Q1654 MEDIUM nightly-red: main: sensitive review record.** Mirrored 2026-10-12 from alert-ledger row e41c806b9175 by `scripts/open-sync-trackers.mjs`. feed: ledger e41c806b9175. done-when: x";
    expect(isFeedMirrored(mirrored)).toBe(true);
    expect(isFeedMirrored("- [ ] **Q1700 LOW a reviewer said fix it.**")).toBe(false);
    expect(isFeedMirrored("- [ ] **Q1701 LOW x.** feed: issue #2615.")).toBe(true);
  });
  it("two numbers with one finding tag share one origin key", () => {
    const a = "- [ ] **Q1 LOW A thing (x) finding: lh-money-escrow@abc1234#3**";
    const b = "- [x] **Q2 MEDIUM Different words entirely, finding: lh-money-escrow@abc1234#3**";
    expect(itemOriginKey(a)).toBe(itemOriginKey(b));
    expect(itemOriginKey(a)).toBe("finding lh-money-escrow@abc1234#3");
  });
});

/**
 * Buttons, links, tabs and page headings are SENTENCE CASE too, not only pop-up
 * titles (owner, 2026-10-21: "Set Up Payouts with Stripe", "This Week / This
 * Month / This Year", "More Insights", "Saved Helpr Openings", "Set Up"). The
 * rule is src/test/helpers/sentenceCase.ts, the same as popupTitlesSentenceCase.
 *
 * Inventory from source: in every tracked .tsx under src/ (admin screens and
 * the legal documents excepted, below), the visible text inside <Button>,
 * <button>, <Link>, <h1>-<h3>, <TabsTrigger>, <DropdownMenuItem> and
 * <SectionTabs>/<ToggleGroup> labels, and (Q2619, lead 11-02) the pop-up and sheet
 * footer buttons <DialogPrimaryAction>, <DialogSecondaryAction>, <SheetPrimaryAction>
 * and <SheetSecondaryAction>: each JSX text run and each string
 * literal written as a child ({"…"} and the string branches of a ternary).
 * Plus `label: "…"` entries in tab and range arrays (the segmented toggles).
 *
 * @mutate src/pages/info/HelpCenter.tsx | title={wl("fd.help.title", "Help center")} | title={wl("fd.help.title", "Help Center")}
 * @mutate src/components/PayoutSetupForm.tsx | "Add your bank") | "Set Up Payouts")
 * Audit 11-30 High #8: the Money range and section words moved into the dictionary (enMoneyPages.ts); the same rule
 * reads them there.
 * @mutate src/lib/i18n/enMoneyPages.ts |   "mny.r.week": "This week", |   "mny.r.week": "This Week",
 * @mutate src/pages/posts/EditJobDialog.tsx | wordInLang("ej.discard", "Discard changes") | wordInLang("ej.discard", "Discard Changes")
 * @mutate src/pages/posts/EditJobDialog.tsx | <DialogPrimaryAction onClick={save}>{wordInLang("ej.save", "Save changes")} | <DialogPrimaryAction onClick={save}>{wordInLang("ej.save", "Save Changes")}
 * @mutate src/components/TermsReconsentDialog.tsx | wl("fd.terms.agree", "I agree") | wl("fd.terms.agree", "I Agree")
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { sentenceCaseProblems } from "./helpers/sentenceCase";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";

/** Admin is operator vocabulary; legal pages name documents. */
const SKIP = /^src\/(components\/admin|pages\/admin|pages\/info\/legal)\/|\.test\.tsx$|^src\/test\//;
// Q2619 (lead 11-02, owner rule 10-21): the pop-up and sheet footer buttons too; they were invisible to this scan.
const TAGS = ["Button", "button", "Link", "h1", "h2", "h3", "TabsTrigger", "DropdownMenuItem", "DialogPrimaryAction", "DialogSecondaryAction", "SheetPrimaryAction", "SheetSecondaryAction"];

const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.tsx$/.test(f) && !SKIP.test(f));

/** The JSX children of each <Tag …>…</Tag>, braces balanced in the opening tag. */
function children(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(new RegExp(`<(${TAGS.join("|")})\\b`, "g"))) {
    let depth = 0;
    let i = m.index! + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    if (src[i - 1] === "/") continue; // self-closing
    const close = src.indexOf(`</${m[1]}>`, i);
    if (close === -1) continue;
    out.push(src.slice(i + 1, close));
  }
  return out;
}

/** The words each child shows: text runs, {"…"} literals, and string branches of ternaries. */
function shown(body: string): string[] {
  const out: string[] = [];
  // Text runs between tags, with {expr} as a value marker.
  // Innermost {expr} without JSX become value markers ({"…"} literals kept), repeatedly; braces that hold
  // JSX (a ternary of fragments) are opened, so the text inside their branches is read too.
  let flat = body;
  for (let prev = ""; prev !== flat; ) {
    prev = flat;
    flat = flat.replace(/\{[^{}<]*\}/g, (e) => (/^\{\s*"[^"]*"\s*\}$/.test(e) ? e : "\u0001"));
  }
  // `{busy ? <Spinner /> : null}` before a label: the `: null}` tail is code, not shown text (Q2619).
  flat = flat.replace(/:\s*null\s*\}/g, "}");
  for (const run of flat.split(/<[^>]*>/)) {
    const t = run.replace(/\{\s*"([^"]*)"\s*\}/g, "$1").replace(/[{}]/g, " \u0001 ").replace(/\s+/g, " ").trim();
    // A run holding quotes or backticks is an expression's source, not shown text (its literals are read below).
    if (/[A-Za-z]{2}/.test(t) && !/[=;()`"]|=>/.test(t)) out.push(t);
  }
  for (const m of body.matchAll(/(?:\?|:)\s*"([^"]{3,})"/g)) out.push(m[1]);
  // Walk 12-1 #74: a label drawn as wl("key", "English") / wordInLang(…) is read by its English fallback.
  for (const m of body.matchAll(/\b(?:wl|wordInLang)\(\s*"[\w.]+"\s*,\s*"([^"]{3,})"/g)) out.push(m[1]);
  return out;
}

/** title="…" on the shared page-header / empty-state components, label="…" on badges. */
const TITLE_PROPS = /<(PageHeader|PublicHeaderPage|EmptyState|ProfileTabHeader|AppPage|PageTitleBar|SectionHeader|ProfileBadge|Badge)\b[^>]*?\b(?:title|label)="([^"]+)"/g;
// The same props written through the dictionary with an English fallback (title={wl("fd.help.title", "Help center")}):
// the fallback is the English the page shows, so it is read too (land #5187: the Airbnb & VRBO page title moved into
// the dictionary, and the literal-only scan had stopped seeing these).
const TITLE_PROPS_WL = /<(PageHeader|PublicHeaderPage|EmptyState|ProfileTabHeader|AppPage|PageTitleBar|SectionHeader|ProfileBadge|Badge)\b[^>]*?\b(?:title|label)=\{(?:wl|w|wordInLang)\("[^"]+", "([^"]+)"\)\}/g;

/** Product and badge NAMES, written as names everywhere they appear (exact text). */
// "Terms of Service": the legal document's name, the H1 of /terms/full (lead, 2026-10-23, Twilio's A2P review).
// "Answer in Buying" / "Your Wanted posts" (B77/B82, 1030e): Buying and Wanted are the Declutter tabs' names, written as on the tab row.
// "See it in Buying" (audit 11-10 F359f, the item page's open-trade note): Buying is the Declutter tab's name.
// "Find something in Browse" (B169 Q2569): Browse is the Declutter tab's name, written as on the tab row.
// "Post a Wanted" (Sell chooser More ways, owner pick 5, 11-08): Wanted is the Declutter tab's name, as in "Your Wanted posts".
// "Share your Book me link" (B99 UX-4): Book me is the profile button's name, written as on that button.
// "Join / Log in" (walk 12-1: read once wl() labels are read): two labels on one button, each sentence case.
// "You › Notifications" (V-659 / FTU-0577, audit 12-3, the unsubscribe page): a path of two tab names, You and
// Notifications, each written as on its tab; like "Join / Log in", two labels in one link.
// "Louisiana Helpr Team" (FTU-0484, fix queue Q5-153): the support thread's name (TEAM_THREAD_NAME, src/lib/teamThread.ts),
// shown whole on the thread row's badge exactly as the thread is titled everywhere else.
// "Open Yahoo Mail" / "Open iCloud Mail" (FTU-0010, fix queue Q3-40, Check your email's open-your-inbox button): Yahoo Mail and
// iCloud Mail are the providers' product names, written as they write them.
// "25 Days" (V-052, fix queue 12-3 Q3-04, the nav and Home gift strip's giveaway link): the short name of the "25 Days of
// Louisiana Giveaways" event, written as the event's own posts and pages write it.
// "What's the Helpr Guarantee?" (V-AutoTip, train 12-15): the guarantee's product name, written "Helpr Guarantee" everywhere in src.
const NAMES = new Set(["Open Settings", "What's the Helpr Guarantee?", "25 Days", "Open Yahoo Mail", "Open iCloud Mail", "Louisiana Helpr Team", "You › Notifications", "Join / Log in", "Licensed & Insured", "Licensed & Insured Only", "Top Rated", "Terms of Service", "Answer in Buying", "Your Wanted posts", "Share your Book me link", "Find something in Browse", "Post a Wanted", "See it in Buying"]);

function findings(): string[] {
  const bad: string[] = [];
  for (const f of files) {
    const src = blankComments(readFileSync(f, "utf8"));
    for (const body of children(src)) {
      for (const t of shown(body)) {
        const p = NAMES.has(t) ? [] : sentenceCaseProblems(t);
        if (p.length) bad.push(`${f}: "${t}" (${p.join(", ")})`);
      }
    }
    // Audit #18/#20 (2026-10-21): page-header and empty-state titles and badge
    // labels, written as a string prop on the shared components.
    for (const m of [...src.matchAll(TITLE_PROPS), ...src.matchAll(TITLE_PROPS_WL)]) {
      const t = m[2].replace(/&amp;/g, "&");
      const p = NAMES.has(t) ? [] : sentenceCaseProblems(t);
      if (p.length) bad.push(`${f}: ${m[1]} "${t}" (${p.join(", ")})`);
    }
    for (const m of src.matchAll(/\blabel:\s*"([^"]+)"/g)) {
      const p = NAMES.has(m[1]) ? [] : sentenceCaseProblems(m[1]);
      if (p.length) bad.push(`${f}: label "${m[1]}" (${p.join(", ")})`);
    }
  }
  return [...new Set(bad)];
}

describe("buttons, links, tabs and headings are sentence case (owner 2026-10-21)", () => {
  it("the inventory reads real controls", () => {
    expect(files.length).toBeGreaterThan(500);
    let n = 0;
    for (const f of files) n += children(blankComments(readFileSync(f, "utf8"))).length;
    expect(n).toBeGreaterThan(1000);
  });

  it("the title/label prop scan reads real headers (not vacuous)", () => {
    let n = 0;
    for (const f of files) {
      const src = blankComments(readFileSync(f, "utf8"));
      n += [...src.matchAll(TITLE_PROPS)].length + [...src.matchAll(TITLE_PROPS_WL)].length;
    }
    expect(n).toBeGreaterThan(50);
  });

  it("every control and heading the scan reads is sentence case", () => {
    expect(findings()).toEqual([]);
  });

  it("the Money pages' control words in the dictionary are sentence case too (audit 11-30 High #8)", () => {
    const controls = Object.entries(enMoneyPages).filter(([k]) => /^mny\.(r\.|earned$|spent$|insights$|payoutHistory$|receipts$|setUpPayouts$|checkPayouts$|learnMore$|w\.cashOut$|w\.instant$)/.test(k));
    expect(controls.length).toBeGreaterThan(12);
    expect(controls.filter(([, v]) => sentenceCaseProblems(v).length > 0)).toEqual([]);
  });

  it("the rule catches Title Case and allows names and acronyms", () => {
    expect(sentenceCaseProblems("Set Up Payouts with Stripe")).toEqual(["Up", "Payouts"]);
    expect(sentenceCaseProblems("Pay with Apple Pay")).toEqual([]);
    expect(sentenceCaseProblems("Verify your ID")).toEqual([]);
    // A name keeps its capital in the possessive; the ordinary word after it does not.
    expect(sentenceCaseProblems("Pay on Stripe's page")).toEqual([]);
    expect(sentenceCaseProblems("Pay on Stripe's Page")).toEqual(["Page"]);
    expect(sentenceCaseProblems("See the Neighbor's page")).toEqual(["Neighbor's"]);
  });
});

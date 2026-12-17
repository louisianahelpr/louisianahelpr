/**
 * "BIGGER TEXT AND BUTTONS" IS DESCRIBED ONE WAY WHEREVER ITS SWITCH IS (Q2657).
 *
 * Account audit 1102d row 17 (~/.lh-shots/audit-1102d-findings.md, h-settings-375.png, h-accessibility-375.png):
 * Settings > Look said "Easier reading everywhere"; its Color mode row opens Accessibility, which said "Larger text
 * and bigger tap targets" for the same switch. Inventory: every profile file that draws the setting's switch (reads
 * onToggleSeniorMode in JSX) must show BIGGER_TEXT_LABEL and BIGGER_TEXT_SUB, and no file keeps its own words.
 * Polish audit 11-27 #134: the switch is drawn in ONE place now (Color and text); Settings lost its copy.
 */
// @mutate src/components/profile/AccessibilityTab.tsx | <p className="text-ds-13 text-muted-foreground mt-0.5">{wordInLang("acct.biggerSub", BIGGER_TEXT_SUB)}</p> | <p className="text-ds-13 text-muted-foreground mt-0.5">Larger text and bigger tap targets</p>
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { BIGGER_TEXT_SUB } from "./biggerTextWords";

const DIR = resolve(__dirname);
const drawers = readdirSync(DIR)
  .filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f))
  .map((f) => ({ f, src: blankComments(readFileSync(resolve(DIR, f), "utf8")) }))
  .filter(({ src }) => /onCheckedChange=\{onToggleSeniorMode\}|onToggleSeniorMode\(!seniorMode\)/.test(src));

describe("Bigger text and buttons: one description (Q2657)", () => {
  it("finds the one place that draws the switch (inventory floor)", () => {
    expect(drawers.map((d) => d.f).sort()).toEqual(["AccessibilityTab.tsx"]);
    expect(drawers.length).toBeGreaterThan(0);
  });
  it.each(drawers.map((d) => [d.f, d.src] as const))("%s shows the shared label and description, and no words of its own", (_f, src) => {
    // Audit 12-1 #46: through wordInLang, with the shared English as the fallback (Spanish twins acct.bigger*).
    expect(src).toMatch(/\{wordInLang\("acct\.biggerSub", BIGGER_TEXT_SUB\)\}/);
    expect(src).toMatch(/\{wordInLang\("acct\.bigger", BIGGER_TEXT_LABEL\)\}/);
    expect(src).not.toMatch(/Easier reading everywhere|Larger text and bigger tap targets/);
    expect(src).not.toMatch(/>\s*Bigger text and buttons\s*</);
  });
  it("the description names what it changes", () => {
    // V-330 (audit 12-16): plain words ("words and buttons"), not "text" and "tap targets".
    expect(BIGGER_TEXT_SUB).toMatch(/words/i);
    expect(BIGGER_TEXT_SUB).toMatch(/buttons/i);
    expect(BIGGER_TEXT_SUB).not.toMatch(/tap targets/i);
  });
});

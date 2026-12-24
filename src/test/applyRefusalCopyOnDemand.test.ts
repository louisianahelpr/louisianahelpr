/**
 * Q178 (12-22): the words for a refused application (applyErrorCopy, lifecycleErrors) are read only after Apply is
 * pressed, so /jobs does not download them up front. useApplyFlow fetches both when the apply sheet opens.
 *
 * @mutate src/pages/home/useApplyFlow.ts | import { isAlreadyAppliedRefusal } from "./alreadyApplied"; | import { isAlreadyAppliedRefusal } from "./applyErrorCopy";
 * @mutate src/pages/home/useApplyFlow.ts |     void applyErrorCopy();\n | \n
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const src = blankComments(readFileSync("src/pages/home/useApplyFlow.ts", "utf8"));

describe("the refused-application words load with the apply sheet (Q178)", () => {
  it.each(["./applyErrorCopy", "@/lib/lifecycleErrors"])("%s is imported on demand only", (mod) => {
    expect(src.length).toBeGreaterThan(10000);
    expect(src).toContain(`import("${mod}")`);
    expect(src).not.toContain(`from "${mod}"`);
  });

  it("both are asked for as soon as the sheet opens, before Send", () => {
    const opened = /useEffect\(\(\) => \{\s*if \(!confirmApplyJobId\) return;([\s\S]*?)\}, \[confirmApplyJobId\]\);/.exec(src)?.[1] ?? "";
    expect(opened).toContain("applyErrorCopy()");
    expect(opened).toContain("lifecycleErrors()");
  });
});

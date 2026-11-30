import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

/**
 * Q1816 e2e-real-backend (run 46178637847, 2026-11-28): the money loop asked for the AFTER photo while the card read
 * "Next: take the before photo". The database refuses 'working' with tracker_requires_before_photo
 * (src/test/pglite/beforePhotoWorkingGate.pglite.mjs), so on Arrived the tracker offers no Start working until the
 * Before photo is taken, and the loop's ladder stopped at Arrived. The loop must ask the card which photo it wants
 * and, when it is the Before, take it, press Start working, then take the After.
 */
// @mutate e2e/prod-lifecycle.spec.ts |     if (beforeFirst) { |     if (false) {
// @mutate e2e/prod-lifecycle.spec.ts |       await start.click();\n      await expect(start, "Start working stayed on the card after it was pressed") |       await expect(start, "Start working stayed on the card after it was pressed")
const spec = blankComments(readFileSync("e2e/prod-lifecycle.spec.ts", "utf8"));

describe("the money loop takes the Before photo first when the card asks for it", () => {
  it("probes the card for the Before ask and branches on it", () => {
    expect(spec.length).toBeGreaterThan(10_000); // floor
    expect(spec).toMatch(/name: photoAskName\("before"\)[\s\S]{0,200}return "before"/);
    expect(spec).toMatch(/if \(beforeFirst\) \{/);
  });
  it("on that branch: Before, then Start working, then After", () => {
    const branch = spec.slice(spec.indexOf("if (beforeFirst) {"), spec.indexOf("} else {", spec.indexOf("if (beforeFirst) {")));
    const before = branch.indexOf('"before", proofDir');
    const click = branch.indexOf("await start.click();");
    const after = branch.indexOf('"after", proofDir');
    expect(before).toBeGreaterThan(-1);
    expect(click).toBeGreaterThan(before);
    expect(after).toBeGreaterThan(click);
  });
});

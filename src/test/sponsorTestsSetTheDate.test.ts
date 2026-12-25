/**
 * A test that renders the sponsor form sets the date (2026-12-24: at 7:05 PM the last giveaway day closed, the page
 * switched to its next-year form as designed, and six tests in four files that ran on the real clock went red at once,
 * holding up an unrelated release).
 *
 * @mutate src/test/sponsorLineup.test.tsx | \nfreezeSponsorSeason();\n | \n
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const RENDERS = /<(ClaimSection|SponsorPage)\b/;
const FREEZES = /^freezeSponsorSeason\(\);$/m;

const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.test\.tsx$/.test(f))
  .map((f) => [f, blankComments(readFileSync(resolve(ROOT, f), "utf8"))] as const)
  .filter(([, src]) => RENDERS.test(src));

describe("tests that render the sponsor form do not run on the real clock", () => {
  it("finds the files (the scan is not blind)", () => {
    expect(files.map(([f]) => f)).toContain("src/test/sponsorLineup.test.tsx");
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it("each one calls freezeSponsorSeason() at the top level", () => {
    const missing = files.filter(([, src]) => !FREEZES.test(src)).map(([f]) => f);
    expect(missing, "renders ClaimSection or SponsorPage on the real clock: call freezeSponsorSeason() (./helpers/sponsorSeason)").toEqual([]);
  });
});

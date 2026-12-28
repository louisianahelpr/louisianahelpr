import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGE_RATING, ageRatingGaps } from "../../scripts/asc/release-lib.mjs";
import { blankComments } from "./helpers/blankNonCode";

// IOS-08 / FTU-1571: the App Store said 4+ while the Terms and the store text say members must be 18 or older. The
// release scripts now carry the answers, and no version can be submitted without them.
// @mutate scripts/asc/release-lib.mjs | ageRatingOverrideV2: "EIGHTEEN_PLUS", | ageRatingOverrideV2: "NONE",
// @mutate scripts/asc/release-submit.mjs | if (gaps.length) fail( | if (false) fail(
// @mutate fastlane/metadata/en-US/description.txt | Members must be 18 or older. | Everyone is welcome.
const read = (f: string) => readFileSync(f, "utf8");

/** What App Store Connect held on 2026-12-10 (asc-iap release-status run 48465209106). */
const AS_IT_WAS = {
  messagingAndChat: true, userGeneratedContent: true, parentalControls: false, ageAssurance: false,
  sharedLocation: null, datingAndRelationships: null, ageRatingOverride: "NONE", ageRatingOverrideV2: "NONE",
};

describe("the App Store age rating is 18+", () => {
  it("the answers say 18+ and leave none of Apple's required questions open", () => {
    expect(AGE_RATING.ageRatingOverrideV2).toBe("EIGHTEEN_PLUS");
    expect(Object.keys(AGE_RATING).length).toBeGreaterThan(6);
    expect(ageRatingGaps(AS_IT_WAS).sort()).toEqual(["ageRatingOverrideV2", "datingAndRelationships", "sharedLocation"]);
    expect(ageRatingGaps(AGE_RATING)).toEqual([]);
    expect(ageRatingGaps(null)).toEqual(Object.keys(AGE_RATING));
  });

  it("a version cannot be submitted with gaps, or with other pictures than the repo's", () => {
    const submit = blankComments(read("scripts/asc/release-submit.mjs"));
    const write = submit.indexOf("if (!APPLY)");
    expect(write).toBeGreaterThan(0);
    for (const check of ["if (gaps.length) fail(", "uploaded.sort().join() !== repo.join()"]) {
      expect(submit.indexOf(check), check).toBeGreaterThan(0);
      expect(submit.indexOf(check), check).toBeLessThan(write);
    }
  });

  it("the Terms, the store text, the review notes and the repo notes agree", () => {
    expect(read("fastlane/metadata/en-US/description.txt")).toContain("Members must be 18 or older.");
    expect(read("fastlane/metadata/review_information/notes.txt")).toContain("members must be 18 or older");
    expect(read("src/pages/info/legal/TermsSection.tsx")).toMatch(/18/);
    for (const doc of ["docs/APP_STORE_REVIEW_SUBMISSION.md", "docs/CICD_AND_ASO.md"]) {
      expect(read(doc), doc).toMatch(/^\*\*18\+/m);
      expect(read(doc), doc).not.toMatch(/^(\*\*)?4\+/m);
    }
  });
});

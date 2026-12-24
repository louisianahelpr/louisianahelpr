/**
 * Audit ml lane ftu-06 (2026-12-16): FTU-0620, FTU-0762, FTU-0763. One ID check, one set of words:
 * Settings and trust marks say "ID check", the You card and applicant compare say "ID verified",
 * and the Settings row gives a time frame for each wait.
 * @mutate src/components/profile/SettingsTab.tsx | <Row testId="id" label="ID check" | <Row testId="id" label="Identity"
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { enSettings } from "@/lib/i18n/enSettings";
import { youCardFacts } from "@/components/profile/profileLanding/YouCard";
import { ID_VERIFIED_LABEL } from "@/components/profile/IdVerifiedPill";

const read = (p: string) => readFileSync(p, "utf8");

describe("FTU-0620/0762/0763: ID wording", () => {
  it("the Settings row is 'ID check' with a time frame for each wait", () => {
    const s = read("src/components/profile/SettingsTab.tsx");
    expect(s).toContain('<Row testId="id" label="ID check"');
    expect(s).toContain('checking: "Stripe is checking, usually a few minutes"');
    expect(s).toContain('with_team: "With our team, usually within 24 hours"');
    // Every English word the row draws has a dictionary key (so Spanish follows).
    const words = Object.values(enSettings as Record<string, string>);
    expect(words).toContain("ID check");
    expect(words).toContain("Stripe is checking, usually a few minutes");
    expect(words).toContain("With our team, usually within 24 hours");
  });

  it("the You card seal uses the one ID wording", () => {
    expect(youCardFacts(true, null, 0)).toBe(ID_VERIFIED_LABEL);
  });

  it("applicant compare says 'ID verified' and 'After hire', never a red-flag 'Not yet'", () => {
    for (const f of ["src/pages/posts/postedJobs/applicantsPanel/ApplicantCompare.tsx", "src/pages/posts/postedJobs/applicantsPanel/ApplicantsCompareCard.tsx"]) {
      const s = read(f);
      expect(s).not.toMatch(/"ID checked"|[Nn]ot yet"/);
      // The one wording, from IdVerifiedPill (idVerifiedOneForm), not a typed copy of it.
      expect(s).toMatch(/label: ID_VERIFIED_LABEL/);
      expect(s).toMatch(/[Aa]fter hire"/);
    }
  });
});

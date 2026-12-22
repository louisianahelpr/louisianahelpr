/**
 * Q987 (owner, 2026-09-11: "make it one"): ID verification has ONE visible
 * form, the gold "ID verified" pill with a shield (src/components/profile/
 * IdVerifiedPill.tsx). On 2026-10-06 three surfaces still drew their own: the
 * avatar-corner disc and a primary chip on the owner's profile header, and a
 * sage chip on the poster's applicant cards, all labelled "ID verified by Stripe".
 *
 * Inventory: every non-test source file under src/, comments blanked. Any
 * ID-verification wording outside IdVerifiedPill.tsx must be one of the
 * EXEMPT places below (not a badge), and the list is exact both ways.
 *
 * @mutate src/components/profile/profileLanding/useProfileLandingDerived.tsx | label: ID_VERIFIED_LABEL, | label: "ID verified by Stripe",
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = join(__dirname, "..", "..");
const WORDING = /["'`>]\s*(?:✓\s*)?(?:(?:Stripe )?ID verified(?: by Stripe)?|ID VERIFIED|Stripe verified|Identity verified)\b/i;

/** Places that state the fact but are not a badge; each says why. */
// @two-way src/test/idVerifiedOneForm.test.ts:EXEMPT is exact: every entry still matches
const EXEMPT: Record<string, string> = {
  "src/components/admin/adminUserHelpers.tsx": "admin-only console status badges, never shown to members",
  "src/components/admin/userDetail/ActionsTab.tsx": "admin-only action copy, never shown to members",
  "src/lib/workRecordDocument.ts": "the printable work-record PDF's table row, not an on-screen badge",
  "src/lib/i18n/enJobsHelpr.ts": "jobs train (audit-ml-1216): jh.gate.idRow is the dictionary twin of ID_VERIFIED_LABEL for the hire gate's ID row in AwardGateDialog.tsx (wordInLang(\"jh.gate.idRow\", ID_VERIFIED_LABEL)), so the row reads in Spanish too; not a badge of its own",
  "src/lib/i18n/enDeclSell.ts": "FTU-1275 (fix queue 1203 Q3-19): ddv.q319.idVerified is the word inside HelprComing.tsx's gold pill (ID_VERIFIED_PILL_STYLE + IdVerifiedShield), the dictionary twin of ID_VERIFIED_LABEL so the pill reads in Spanish too; q3-19 pins it equal to ID_VERIFIED_LABEL",
  "src/lib/i18n/enChatParts.ts": "FTU-0762 (audit 1216): cp.verified is the dictionary twin of ID_VERIFIED_LABEL for YouCard's facts line, so it reads in Spanish too; pinned equal to ID_VERIFIED_LABEL below",
  "src/lib/i18n/enJobsTools.ts": "audit 12-21: jt.record.idField is the work record PDF's own table row (workRecordDocument.ts, above), so it prints in Spanish too; pinned equal to ID_VERIFIED_LABEL below",
  "src/lib/i18n/enMoneyPages.ts": "audit 12-21: mny.hp.idDone is the dictionary twin of ID_VERIFIED_LABEL for HiredPayoutSetupDialog's done step; pinned equal below",
  "src/lib/i18n/enYourPage.ts": "audit 12-21: yp.badge.id is the dictionary twin of ID_VERIFIED_LABEL for the profile's badge name; pinned equal below",
  "src/components/TrustRow.tsx": "DEAD branch, reported 2026-10-06 not removed: its only caller (JobPosterCard.tsx) never passes idVerified; a caller that starts passing it must use the pill instead",
};

const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(tsx?|jsx?)$/.test(f) && !/\.test\.|\/test\//.test(f));

const hits = files.filter((f) => WORDING.test(blankComments(readFileSync(join(ROOT, f), "utf8"))));

describe("ID verification has one form (Q987)", () => {
  it("scans the whole app", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(hits).toContain("src/components/profile/IdVerifiedPill.tsx");
  });

  it("no surface outside IdVerifiedPill.tsx writes its own ID-verified wording", () => {
    const own = hits.filter((f) => f !== "src/components/profile/IdVerifiedPill.tsx" && !(f in EXEMPT));
    expect(own, "draw it with ID_VERIFIED_LABEL + ID_VERIFIED_PILL_STYLE + IdVerifiedShield from IdVerifiedPill.tsx").toEqual([]);
  });

  it("the dictionary twins say exactly ID_VERIFIED_LABEL", async () => {
    const { ID_VERIFIED_LABEL } = await import("@/components/profile/IdVerifiedPill");
    const { enChatParts } = await import("@/lib/i18n/enChatParts");
    expect(enChatParts["cp.verified"]).toBe(ID_VERIFIED_LABEL);
    const { enJobsTools } = await import("@/lib/i18n/enJobsTools");
    const { enMoneyPages } = await import("@/lib/i18n/enMoneyPages");
    const { enYourPage } = await import("@/lib/i18n/enYourPage");
    expect([enJobsTools["jt.record.idField"], enMoneyPages["mny.hp.idDone"], enYourPage["yp.badge.id"]]).toEqual([ID_VERIFIED_LABEL, ID_VERIFIED_LABEL, ID_VERIFIED_LABEL]);
  });

  it("EXEMPT is exact: every entry still matches", () => {
    expect(Object.keys(EXEMPT).filter((f) => !hits.includes(f))).toEqual([]);
  });

  // Owner 2026-10-27 ("remove the badges and the checks under it, it doesn't
  // make any sense"): applicant cards show no ID or payout badge and no
  // "New to Helpr · ID verified" proof line.
  it("applicant cards draw no ID or payout badge and no proof line", () => {
    for (const f of ["src/pages/posts/postedJobs/ApplicantsPanel.tsx", "src/pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx"]) {
      const src = blankComments(readFileSync(join(ROOT, f), "utf8"));
      expect(src, f).not.toMatch(/ApplicantVerificationChip|ApplicantProofLine|No payout account|Payouts set up|New to Helpr/);
    }
  });
});

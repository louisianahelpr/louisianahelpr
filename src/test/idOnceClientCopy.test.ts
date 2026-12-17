/**
 * ID once, in the app's words (owner, 2026-10-20: a Helpr's ID is "required
 * but only once they are offered and accept a job").
 *
 *   - The POSTER reads an informational line on an unverified applicant, by
 *     name, never a gendered pronoun and never a refusal (the offer stays open
 *     to anyone; ApplicantIdNote (in ApplicantsPanel) renders applicantIdNote).
 *   - The HELPR who claims series dates while their setup is unfinished is told
 *     the step that finishes the accept (claimSetupStep, from the server's
 *     helper_accept_missing answer, 20261020043346).
 *
 * @mutate src/lib/awardGate.ts |   return `${who} verifies their ID with Stripe before heading out.`; |   return `${who} can't be hired until they verify their ID.`;
 * @mutate src/lib/seriesDates.ts |   if (r.missing.length === 0) return null; |   if (r.missing.length >= 0) return null;
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantIdNote.tsx | : wordInLang("jp.idNoteHelprs", APPLICANTS_ID_NOTE)} | : null}
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { APPLICANTS_ID_NOTE, applicantIdNote } from "@/lib/awardGate";
import { claimSetupStep } from "@/lib/seriesDates";

// These cases test the ID check while it is ON. The owner switched it off on
// 2026-10-23 (switch `identity_check`); src/test/identityCheckOffEntryPoints.test.ts
// covers the off state.
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
beforeEach(() => setIdentityCheckOn(true));
afterEach(() => setIdentityCheckOn(false));

const PRONOUNS = /\b(he|she|him|her|his|hers)\b/i;

describe("poster: an unverified applicant is named, never refused", () => {
  // FTU-1438: the ID gates heading out (payout_after_hire), not the accept.
  it("says the name and that the ID comes before heading out", () => {
    expect(applicantIdNote("Andre")).toBe("Andre verifies their ID with Stripe before heading out.");
    expect(applicantIdNote("  ")).toBe("This Helpr verifies their ID with Stripe before heading out.");
    expect(applicantIdNote(null)).toBe("This Helpr verifies their ID with Stripe before heading out.");
    expect(APPLICANTS_ID_NOTE).not.toMatch(/when they accept/);
  });

  it("no gendered pronoun and no refusal wording", () => {
    const line = applicantIdNote("Andre");
    expect(line).not.toMatch(PRONOUNS);
    expect(line).not.toMatch(/can't|cannot|not be hired|hire yet/i);
  });

  it("the applicants list says it ONCE, above the list, while any applicant's ID is not verified (Jobs audit 11-21, G10)", () => {
    const panel = blankComments(readFileSync(resolve(__dirname, "../pages/posts/postedJobs/ApplicantsPanel.tsx"), "utf8"));
    expect(panel).toContain("<ApplicantIdNote anyUnverified={applications.some((a) => !!a.profiles && a.profiles.is_id_verified !== true)} />");
    expect(panel.match(/<ApplicantIdNote\b/g)?.length).toBe(1);
    const table = blankComments(readFileSync(resolve(__dirname, "../pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx"), "utf8"));
    expect(table).not.toMatch(/applicantIdNote|data-applicant-id-note/);
    const note = blankComments(readFileSync(resolve(__dirname, "../pages/posts/postedJobs/applicantsPanel/ApplicantIdNote.tsx"), "utf8"));
    expect(note).toMatch(/if \(!idOn \|\| !anyUnverified\) return null;/);
    // FTU-1701: the Helprs' line, or the same line plus the poster's own first-offer check.
    expect(note).toContain(': wordInLang("jp.idNoteHelprs", APPLICANTS_ID_NOTE)}');
    expect(note).toContain('wordInLang("jp.idNoteWithPoster", APPLICANTS_ID_NOTE_WITH_POSTER)');
    expect(APPLICANTS_ID_NOTE).not.toMatch(PRONOUNS);
    expect(APPLICANTS_ID_NOTE).not.toMatch(/can't|cannot|not be hired|hire yet/i);
  });
});

describe("Helpr: a series claim with setup unfinished names the step", () => {
  it("nothing missing: no step", () => {
    expect(claimSetupStep({ missing: [], needsSetup: [] })).toBeNull();
  });
  it("the ID missing: Verify your ID to finish accepting", () => {
    expect(claimSetupStep({ missing: ["stripe_id"], needsSetup: ["2026-11-05"] }))
      .toBe("Verify your ID to finish accepting. A date is booked only once that's done; one that comes up first goes back to the series. You only do it once.");
  });
  it("both missing: both named", () => {
    expect(claimSetupStep({ missing: ["payout_setup", "stripe_id"], needsSetup: [] }))
      .toMatch(/^Verify your ID and set up payouts to finish accepting/);
  });
});

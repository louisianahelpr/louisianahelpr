// @mutate src/lib/workRecordDocument.ts | const identity = input.identityShown === false | const identity = false
// FTU-1400: while the ID check is off nobody can verify, so the work record leaves the ID line out instead of
// printing "Not verified" about the Helpr (screen footer and PDF footer).
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { WorkRecordFooter } from "@/pages/profile/workRecord/WorkRecordFooter";
import { workRecordFooterText, type WorkRecordDocumentInput } from "@/lib/workRecordDocument";

const input: WorkRecordDocumentInput = {
  fullName: "Test Helpr",
  memberSince: "2026-08-01T12:00:00Z",
  identityVerified: false,
  jobsCompleted: 3,
  totalEarnings: 100,
  avgRating: null,
  reviewCount: 0,
  firstWorkDay: "2026-08-01",
  lastWorkDay: "2026-09-01",
  generatedAt: new Date("2026-12-01T12:00:00Z"),
};

describe("FTU-1400: no 'not checked' line while the ID check is off", () => {
  it("screen footer: no ID sentence when identityShown is false; the sentence stays otherwise", () => {
    const off = render(<WorkRecordFooter today="December 1, 2026" identityVerified={false} identityShown={false} />);
    expect(off.container.textContent).not.toMatch(/has not been checked/);
    expect(off.container.textContent).toMatch(/Made from this member's completed jobs/);
    off.unmount();
    const on = render(<WorkRecordFooter today="December 1, 2026" identityVerified={false} />);
    expect(on.container.textContent).toMatch(/has not been checked yet/);
  });
  it("PDF footer: the same", () => {
    expect(workRecordFooterText({ ...input, identityShown: false })).not.toMatch(/ID/);
    expect(workRecordFooterText({ ...input, identityShown: false })).toMatch(/on December 1, 2026\. Louisiana Helpr is/);
    expect(workRecordFooterText(input)).toMatch(/has not been checked yet/);
    expect(workRecordFooterText({ ...input, identityVerified: true })).toMatch(/was checked by Stripe/);
  });
});

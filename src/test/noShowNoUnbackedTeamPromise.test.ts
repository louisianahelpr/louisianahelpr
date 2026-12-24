/**
 * JOB-434: the no-show sheet and the Help center said "Our team is told (about every no-show)", but
 * report_helper_no_show sends no admin notice (admins hear only on the ladder's 'review' rung). The promise is gone.
 *
 * @mutate src/components/job-card/NoShowDialog.tsx | <p data-testid="no-show-next"> | <p data-testid="no-show-next">Our team is told.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("no-show copy makes no team promise the server does not keep (JOB-434)", () => {
  for (const f of ["src/components/job-card/NoShowDialog.tsx", "src/pages/info/helpCenter/helpCenterContent.ts"]) {
    it(f, () => {
      expect(readFileSync(f, "utf8")).not.toMatch(/Our team is told/);
    });
  }
});

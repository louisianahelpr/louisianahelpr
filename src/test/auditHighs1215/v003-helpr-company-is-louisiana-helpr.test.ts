/**
 * V-003 (first-time audit 12-03, visual High): "Helpr" meant two things, the person who does a job ("Pick your Helpr",
 * owner 2026-09-13) and the company ("Paid through Helpr", "Helpr holds the money"). The person keeps "Helpr" (owner's
 * word, helprNotHelperInCopy). The company is "Louisiana Helpr" wherever money or the platform is the subject, as
 * JOBS-28 (lead 10-31) already did for Help ("Louisiana Helpr holds the money").
 *
 * THE CLASS: any user-facing string in src/ or supabase/functions/ that says "through Helpr", "off Helpr" or
 * "Helpr holds" without "Louisiana" in front. Comments are blanked (blankComments). The allowlist is EXACT, both ways.
 *
 * @mutate src/components/landing/hireSteps.ts | { title: "Pay safely through Louisiana Helpr", | { title: "Pay safely through Helpr",
 * @mutate src/lib/i18n/enLanding.ts |   "landing.step1Body": "The full price is shown before anyone pays, and Louisiana Helpr holds the money.", |   "landing.step1Body": "The full price is shown before anyone pays, and Helpr holds the money.",
 * @mutate src/lib/i18n/enMessages.ts | This reads as moving the job off Louisiana Helpr. | This reads as moving the job off Helpr.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import { walkSource } from "../helpers/walkSource";

const ROOT = resolve(__dirname, "..", "..", "..");
const COMPANY = /(?<!Louisiana )\b(?:through|off) Helpr\b(?![-·])|(?<!Louisiana )\bHelpr holds\b/g;

/**
 * Left on purpose, EXACT counts:
 * - "Payment requested off Helpr": a report reason's label, which reportReasons.ts sends as the stored reason; renaming
 *   it splits the admin's report history (its own change, not this copy fix). One per place a chat or note is reported;
 *   the 7th is a Shops custom request (SHO-336) and the 8th a Declutter chat message (MNO-16), under the same stored reason.
 * - settleRecurringVisitCheckout: "no Helpr holds this visit date" is the person, in a server refund reason.
 */
// @two-way src/test/auditHighs1215/v003-helpr-company-is-louisiana-helpr.test.ts:stale allowlist entry
const ALLOWED: Record<string, number> = {
  "src/components/reportDialog/reportReasons.ts": 8,
  "src/lib/i18n/enReport.ts": 1,
  "supabase/functions/stripe-webhook/handlers/settleRecurringVisitCheckout.ts": 1,
};

describe("V-003: the company is Louisiana Helpr, the person is a Helpr", () => {
  it("no user-facing string says 'through Helpr', 'off Helpr' or 'Helpr holds' for the company", () => {
    const files = walkSource([resolve(ROOT, "src"), resolve(ROOT, "supabase/functions")], [".ts", ".tsx", ".mjs"]).filter(
      (f) => /\.(ts|tsx|mjs)$/.test(f) && !/\.(test|spec)\.(ts|tsx)$/.test(f) && !/[\\/](test|__tests__)[\\/]/.test(f),
    );
    expect(files.length).toBeGreaterThan(500);
    const found: Record<string, number> = {};
    for (const f of files) {
      const n = (blankComments(readFileSync(f, "utf8")).match(COMPANY) ?? []).length;
      if (n) found[relative(ROOT, f)] = n;
    }
    for (const [file, n] of Object.entries(ALLOWED)) {
      expect(found[file] ?? 0, `stale allowlist entry ${file}: it now has ${found[file] ?? 0}, lower ALLOWED`).toBe(n);
    }
    expect(found).toEqual(ALLOWED);
  });
});

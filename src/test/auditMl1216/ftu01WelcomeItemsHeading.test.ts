/**
 * FTU-0120 (audit 12-16 lane ftu-01): with no saved place, the welcome email's items are the newest statewide, so they
 * are headed "Just listed in Louisiana", never "For sale near you" (the jobs list already follows FTU-1740).
 *
 * @mutate supabase/functions/_shared/email-templates/welcome.tsx | heading={itemsNear ? copy.itemsHeading : copy.itemsHeadingFar} | heading={copy.itemsHeading}
 * @mutate supabase/functions/welcome-emails/index.ts |               itemsNear: m.latitude != null && m.longitude != null,\n |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "../helpers/blankNonCode";
import { WELCOME_COPY } from "../../../supabase/functions/_shared/welcomeEmail";

const src = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("FTU-0120 welcome items heading", () => {
  it("the template heads the items by whether the place is known, and the run passes it", () => {
    expect(src("supabase/functions/_shared/email-templates/welcome.tsx")).toContain("heading={itemsNear ? copy.itemsHeading : copy.itemsHeadingFar}");
    expect(src("supabase/functions/welcome-emails/index.ts")).toMatch(/itemsNear: m\.latitude != null && m\.longitude != null,/);
  });

  it("both languages and both steps say it without 'near'", () => {
    for (const lang of ["en", "es"] as const) {
      for (const step of [1, 3] as const) {
        const far = WELCOME_COPY[lang][step].itemsHeadingFar;
        expect(far.length).toBeGreaterThan(15);
        expect(far).not.toMatch(/near|cerca/i);
      }
    }
  });
});

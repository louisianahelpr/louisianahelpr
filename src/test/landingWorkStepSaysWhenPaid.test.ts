/**
 * FTU-1758 (audit 12-16): the landing's "I want to work" step 3 said nothing about when you're paid or the one-time
 * payout setup, the two things newcomers ask about most. It now says both, with the app's own payout day.
 *
 * @mutate src/components/landing/HowItWorksSection.tsx | desc: "The pay is held before you start. You’re paid 3 days | desc: "The pay is held before you start. You’re paid soon
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../supabase/functions/_shared/escrowTiming";

describe("FTU-1758: the work side's step 3 says when you're paid and what setup is needed", () => {
  it("names the payout day from the shared rule, and the one-time bank setup", () => {
    const en = enLanding["landing.how.work3Desc"];
    expect(en).toContain(`paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the work is approved`);
    expect(en).toContain("The first time you’re hired, you add your bank");
    expect(esLanding["landing.how.work3Desc"]).toContain(`${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después`);
  });

  it("the section's English fallback is the same words", () => {
    const src = readFileSync("src/components/landing/HowItWorksSection.tsx", "utf8");
    expect(src).toContain(`desc: "${enLanding["landing.how.work3Desc"]}"`);
  });
});

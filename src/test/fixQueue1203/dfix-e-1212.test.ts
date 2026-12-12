/**
 * Declutter reconcile 12-12, packets R11-R13 (branch dfix-e-1212), the copy fixes:
 *
 * - FTU-0053: the landing's Declutter grid puts cute keyword picks first (cuteDeclutterPicks), so its heading says
 *   "Finds on Declutter" (es "Hallazgos en Declutter"), not "Popular on Declutter".
 * - FTU-0443: the job done flow uses one dismiss word, "Not now", on the review and share steps (and ReviewForm); the
 *   Helpr card's review chip is sentence case.
 * - FTU-0579: the confirm-email reminder is the only one sent (step 2, confirmReminderOnce.test.ts), so it never says
 *   "the last reminder", and it names Declutter as well as jobs.
 *
 * @mutate src/components/landing/LandingBrowseShell.tsx |   title: "Finds on Declutter", |   title: "Popular on Declutter",
 * @mutate src/lib/i18n/esLanding.ts | "landing.shell.declutterTitle": "Hallazgos en Declutter" | "landing.shell.declutterTitle": "Lo más popular en Declutter"
 * @mutate src/components/CompletionPrompts.tsx | setStep("tip")}>{wordInLang("jdn.notNow", "Not now")}< | setStep("tip")}>{wordInLang("jdn.notNow", "Skip for now")}<
 * @mutate src/components/CompletionPrompts.tsx | setStep("nps")}>{wordInLang("jdn.notNow", "Not now")}< | setStep("nps")}>Skip<
 * @mutate src/pages/jobs/appliedJobCard/HelperDoneBands.tsx | label="Leave a review" | label="Leave a Review"
 * @mutate supabase/functions/_shared/confirmReminder.ts | This is the only reminder we'll send. | This is the last reminder we'll send.
 * @mutate supabase/functions/_shared/confirmReminder.ts | or buy and sell on Declutter, yet. | yet.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { DECLUTTER_SHELL } from "@/components/landing/LandingBrowseShell";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { CONFIRM_REMINDER_COPY } from "../../../supabase/functions/_shared/confirmReminder";

const code = (f: string) => blankComments(readFileSync(resolve(__dirname, "../../..", f), "utf8"));

describe("dfix-e-1212 copy fixes", () => {
  it("FTU-0053: the landing's Declutter grid is Finds, not Popular, in English and Spanish", () => {
    expect(DECLUTTER_SHELL.title).toBe("Finds on Declutter");
    expect(enLanding["landing.shell.declutterTitle"]).toBe("Finds on Declutter");
    expect(esLanding["landing.shell.declutterTitle"]).toBe("Hallazgos en Declutter");
  });

  it("FTU-0443: the review and share steps say Not now, never Skip", () => {
    const src = code("src/components/CompletionPrompts.tsx");
    // FTU-0427: a label is plain text or read by key, wordInLang("jdn.x", "<English>"); either way its English counts.
    const labels = [...src.matchAll(/>\s*(?:([A-Z][^<>{}\n]*?)|\{wordInLang\("[^"]+", "([^"]+)"\)\})\s*<\/DialogSecondaryAction>/g)].map((m) => m[1] ?? m[2]);
    // Inventory floor: review, tip and share each have a secondary.
    expect(labels.length).toBeGreaterThan(2);
    expect(labels.filter((l) => l === "Not now")).toHaveLength(2);
    expect(labels.filter((l) => /^Skip/.test(l))).toEqual([]);
    expect(code("src/components/reviewPanel/ReviewForm.tsx")).not.toMatch(/>\s*Skip for now\s*</);
    expect(code("src/pages/jobs/appliedJobCard/HelperDoneBands.tsx")).toContain('label="Leave a review"');
  });

  it("FTU-0579: the one confirm reminder says it is the only one and names Declutter", () => {
    const two = CONFIRM_REMINDER_COPY[2];
    expect(two.after).toContain("This is the only reminder we'll send.");
    expect(two.after).not.toMatch(/\blast reminder\b/);
    expect(two.body.join(" ")).toContain("buy and sell on Declutter");
  });
});

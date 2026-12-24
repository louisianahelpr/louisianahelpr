/**
 * Audit 11-20 night #24 (owner 11-19): the referral credit pays only when BOTH
 * people have finished a job or a Declutter sale or purchase. Every screen
 * states that one rule; none says "your first job" alone.
 *
 * @mutate src/components/ReferralSection.tsx | wordInLang("ref.ruleC", " once you have both finished a job or a Declutter sale or purchase. A sale or purchase counts once the item is picked up or delivered, and free items don't count. Up to $25 total. It goes to your bank once you've sold something or been hired.") | wordInLang("ref.ruleC", " when their first job is done. Up to $25 total, paid to your bank.")
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const ROOT = resolve(__dirname, "../..");
const RULE = "once you have both finished a job or a Declutter sale or purchase";
const FILES = [
  "src/components/ReferralSection.tsx",
  // ReferralExtras.tsx was deleted (fix queue 12-3 Q4-09 V-385: its card repeated the rule and the $0 figures).
  // FTU-0115 (12-03): the Referral code card's words moved to its dictionary (EN here, ES checked below).
  "src/lib/i18n/enReferral.ts",
];

describe("referral copy states the both-finished rule everywhere", () => {
  it.each(FILES)("%s states the rule and not the old first-job line", (f) => {
    const src = readFileSync(resolve(ROOT, f), "utf8");
    expect(src).toContain(RULE);
    expect(src).not.toMatch(/(once you finish|on|when|Once) (your|their) first job/);
  });
  it("sign-up help says it in English and Spanish", () => {
    expect(Object.values(en as Record<string, string>).filter((v) => typeof v === "string" && v.includes(RULE)).length).toBeGreaterThan(7);
    expect((en as Record<string, string>)["signup.referralHelp"]).toContain(RULE);
    expect((es as Record<string, string>)["signup.referralHelp"]).toContain("cuando los dos hayan terminado un trabajo o una venta o compra en Declutter");
    for (const k of ["referral.lineOne", "referral.lineMany", "referral.recorded"]) {
      expect((en as Record<string, string>)[k], k).toContain(RULE);
      expect((es as Record<string, string>)[k], k).toContain("cuando los dos hayan terminado un trabajo o una venta o compra en Declutter");
    }
  });
});

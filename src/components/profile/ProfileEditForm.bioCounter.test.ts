/**
 * Audit 2026-10-29 A3-C5: the About-you counter read "18/20 min", which reads as minutes. Account audit 1102d row 7
 * (Q2648) then made it count down to a 20-character minimum ("At least 20 characters (2 to go)").
 * Fix queue 12-3 Q4-09 (FTU-0594 / FTU-1409) superseded that: nothing enforces a minimum (submit checks only phone
 * and ZIP, profiles.bio has no CHECK), so the counter no longer claims one. A hint while empty, a plain count after.
 *
 * @mutate src/components/profile/ProfileEditForm.tsx |   return wordInLang("pef.bioCount", `${n} characters`, { n }); |   return `At least 20 characters (${Math.max(0, 20 - n)} to go)`;
 * @mutate src/components/profile/ProfileEditForm.tsx |                 {bioCounterText(bio)} |                 {bio.trim().length} of 20 characters
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { bioCounterText } from "./ProfileEditForm";

const src = readFileSync(path.join(process.cwd(), "src/components/profile/ProfileEditForm.tsx"), "utf8");

describe("the About-you counter names its unit and claims no minimum (A3-C5, FTU-0594)", () => {
  it("counts characters, never a target", () => {
    expect(bioCounterText("a".repeat(18))).toBe("18 characters");
    expect(bioCounterText("a".repeat(19))).toBe("19 characters");
    expect(bioCounterText("")).toBe("A sentence or two works best");
    expect(bioCounterText("a".repeat(5))).not.toMatch(/at least|to go|of 20/i);
  });

  it("the form shows it, never '/20 min' or 'of 20 characters'", () => {
    expect(src).toContain("{bioCounterText(bio)}");
    expect(src).not.toMatch(/\/20 min/);
    expect(src).not.toMatch(/\} of 20 characters/);
  });
});

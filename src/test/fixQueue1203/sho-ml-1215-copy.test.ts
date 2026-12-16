/**
 * Shops deep audit 12-03, Medium/Low pass (12-15): words that named what a member cannot see.
 * - SHO-028: You > Account > "Your sections" named "Shops and Homes" for everyone, though the Customize sheet lists only
 *   the sections listed for the member (none of those two before launch, and never in the store app).
 *
 * @mutate src/components/profile/profileLanding/workMenuGroup.tsx | desc: "Show or hide the sections on your Home", | desc: "Show or hide Jobs, Declutter, Shops and Homes",
 */
import { describe, expect, it } from "vitest";
import { ACCOUNT_MENU_GROUP } from "@/components/profile/profileLanding/workMenuGroup";
import { SECTIONS } from "@/components/sections/sectionsConfig";

describe("SHO-028: Your sections names no section", () => {
  it("its line says what the row does without naming any section", () => {
    const row = ACCOUNT_MENU_GROUP.items.find((i) => i.key === "sections");
    expect(row?.desc).toBe("Show or hide the sections on your Home");
    expect(SECTIONS.length).toBeGreaterThan(3);
    for (const s of SECTIONS) expect(row?.desc).not.toContain(s.label);
  });
});

/**
 * JOB-488: the poster's dispute card (their money is held) uses readable sizes for the rules, the reason and the
 * Helpr's answer, and names the Helpr's side as the Helpr's own card does.
 *
 * @mutate src/pages/posts/postedJobCard/steps/DisputedStep.tsx |           <p className="text-ds-13 text-muted-foreground leading-relaxed"> |           <p className="text-ds-10 text-muted-foreground leading-relaxed">
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { helprSideLabel } from "@/pages/posts/postedJobCard/steps/DisputedStep";

describe("JOB-488 the poster's dispute card", () => {
  it("has no 10 or 11 px text", () => {
    const src = readFileSync(resolve(__dirname, "../pages/posts/postedJobCard/steps/DisputedStep.tsx"), "utf8");
    expect(src).not.toMatch(/text-ds-1[01]\b/);
    expect(src).not.toContain("Helpr's response:");
  });
  it("names the Helpr's side", () => {
    expect(helprSideLabel("Jolie Tran")).toBe("Jolie's side");
    expect(helprSideLabel(null)).toBe("Their side");
    expect(helprSideLabel("Helpr")).toBe("Their side");
  });
});

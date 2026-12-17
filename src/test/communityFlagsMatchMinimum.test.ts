/**
 * FTU-1552: Community Rules listed an automated flag for "Jobs completed under 15 min" while also requiring a 30-minute
 * minimum before marking done. No such flag exists in code, so the line names only the flags that do.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(resolve(__dirname, "../pages/info/legal/CommunitySection.tsx"), "utf8");

describe("FTU-1552: Community Rules flags agree with the 30-minute minimum", () => {
  it("no 'completed under 15 min' flag", () => {
    expect(src).not.toMatch(/completed under 15 min/i);
    expect(src).toContain("missing GPS check-ins and repeated disputes on a single account.");
  });
  it("the 30-minute minimum stays", () => {
    expect(src).toMatch(/30-minute job duration<\/strong> is required before marking complete/);
  });
});

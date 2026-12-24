/**
 * JOB-313: the approved lifecycle contract still said "Pays out automatically in 23h" and put Dispute in step 10's
 * More, against the owner's 2026-10-23 rule (escrowTiming THE RULE: nothing releases on a timer) and VN-28.
 *
 * @mutate docs/JOB-LIFECYCLE.md | Dispute appears only after a requested fix's deadline | More: Request a Fix, Dispute
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const doc = readFileSync("docs/JOB-LIFECYCLE.md", "utf8");
const row10 = doc.split("\n").find((l) => l.startsWith("| 10 |")) ?? "";

describe("JOB-313: JOB-LIFECYCLE.md step 10 follows the no-timer rule", () => {
  it("no timer pays out", () => {
    expect(row10).toContain("Marked done");
    expect(doc).not.toMatch(/Pays out automatically/i);
    expect(row10).not.toMatch(/auto-release timer|pays out in 23h/i);
    expect(row10).toMatch(/support steps in/);
  });
  it("Dispute is not in step 10's More; it follows a requested fix's deadline", () => {
    expect(row10).not.toMatch(/More: Request a Fix, Dispute/);
    expect(row10).toMatch(/Dispute appears only after a requested fix's deadline/);
  });
});

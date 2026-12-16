/**
 * JOB-249 (Jobs deep audit 12-03): "Opens Wed 12:00 AM" and "Confirm by Thu 7:00 AM" named only a weekday, so on a
 * job 3 weeks out "Thu" read as this week. More than 6 days away they name the date too (confirmOpensWords' rule).
 *
 * @mutate src/components/jobConfirmationWords.ts |   const far = deadlineMs - nowMs > WEEKDAY_ONLY_MS; |   const far = false;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { confirmByWhen } from "@/components/jobConfirmationWords";
import { blankComments } from "./helpers/blankNonCode";

const deadline = Date.parse("2037-10-22T12:00:00Z"); // Thu 7:00 AM CDT

describe("JOB-249: confirm times name the date when far", () => {
  it("near: weekday and time; far: the date too", () => {
    expect(confirmByWhen(deadline, deadline - 2 * 86_400_000)).toBe("Thu 7:00 AM");
    expect(confirmByWhen(deadline, deadline - 21 * 86_400_000)).toBe("Thu, Oct 22, 7:00 AM");
  });

  it("JobConfirmation's poster note and waiting line use the shared words", () => {
    const code = blankComments(readFileSync(resolve(__dirname, "../components/JobConfirmation.tsx"), "utf8"));
    expect(code).toContain("{confirmOpensWords(opensAtForNote.getTime())}");
    expect(code).toContain("to confirm by ${confirmByWhen(deadlineMs)}");
    expect(code).not.toMatch(/Opens\{" "\}/);
  });
});

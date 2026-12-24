/**
 * JOB-036 (audit 12-03, re-read 2026-12-16): instant-job-match read its candidates with one unpaged `from("profiles")` call, which PostgREST caps at
 * 1000 rows, so past 1000 verified members candidates were cut arbitrarily before ranking. The read now goes through
 * _shared/paginate.ts scanAll (ordered, paged, checked against the exact count) and a short read is an error.
 *
 * @mutate supabase/functions/instant-job-match/index.ts | if (helperDefect) throw new Error(helperDefect); |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(resolve(__dirname, "../../supabase/functions/instant-job-match/index.ts"), "utf8");

describe("instant-job-match reads every candidate (JOB-036)", () => {
  it("pages the profiles read with scanAll and refuses a short read", () => {
    const at = src.indexOf('.from("profiles")');
    expect(at).toBeGreaterThan(0);
    const before = src.slice(Math.max(0, at - 600), at);
    expect(before).toMatch(/scanAll<[\s\S]*>\("instant-job-match candidates", \(countOpt\) =>/);
    const after = src.slice(at, at + 600);
    expect(after).toMatch(/, countOpt\)/);
    expect(after).toMatch(/\.order\("user_id"/);
    expect(src).toMatch(/const helperDefect = scanDefect\("instant-job-match candidates", helperScan\);\s*if \(helperDefect\) throw new Error\(helperDefect\);/);
  });
});

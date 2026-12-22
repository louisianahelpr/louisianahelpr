/**
 * JOB-111 (audit 12-21): the e2e-journeys robots were red on every run. Since 20261209233500 (JOB-050) the jobs INSERT
 * trigger fills a parish from the ZIP at the end of `location`, so a test job sent with `parish: null` and
 * "..., LA 70808" came back "East Baton Rouge" and the spec stopped at its own null-parish check (05-card-hold, the
 * money outcomes, the canary, ...). prod-lifecycle was fixed on 12-10 (moneyLoopJobNeverFansOut.test.ts); this holds the
 * whole class: a test job that asks for no parish sends a street address with no ZIP and no `zip_code`.
 *
 * @mutate e2e/journeys/05-card-hold.spec.ts | location: "4412 Highland Rd, Baton Rouge, LA", parish: null | location: "4412 Highland Rd, Baton Rouge, LA 70808", parish: null
 * @mutate e2e/canary/core-loop.spec.ts | location: "4412 Highland Rd, Baton Rouge, LA" | location: "4412 Highland Rd, Baton Rouge, LA 70808"
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const files = ["e2e", "scripts"].flatMap((dir) =>
  (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.(ts|mjs)$/.test(f) && !f.includes("node_modules")).map((f) => `${dir}/${f}`),
);

/** Every object literal around a `parish: null`: from the nearest unclosed "{" before it to its matching "}". */
function nullParishRows(code: string): string[] {
  return [...code.matchAll(/\bparish:\s*null\b/g)].map((m) => {
    let depth = 0;
    let start = m.index!;
    while (start > 0 && depth >= 0) {
      start -= 1;
      if (code[start] === "}") depth += 1;
      if (code[start] === "{") depth -= 1;
    }
    let end = m.index!;
    depth = 0;
    while (end < code.length && depth >= 0) {
      if (code[end] === "{") depth += 1;
      if (code[end] === "}") depth -= 1;
      end += 1;
    }
    return code.slice(start, end);
  });
}

describe("a test job that asks for no parish cannot be given one from its ZIP", () => {
  const rows = files.flatMap((f) => {
    const src = readFileSync(f, "utf8");
    if (!/\bparish:\s*null\b/.test(src)) return [];
    return nullParishRows(blankComments(src)).map((row) => ({ f, row }));
  }).filter(({ row }) => /\blocation:\s*"/.test(row));

  it("finds the rows", () => {
    // 13 on 12-22; a scan that stops seeing them must not pass quietly.
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.map((r) => r.f)).toContain("e2e/journeys/05-card-hold.spec.ts");
  });

  it("sends no ZIP in the location and no zip_code", () => {
    const bad = rows.filter(({ row }) => /\blocation:\s*"[^"]*\d{5}(?:-\d{4})?\s*"/.test(row) || /\bzip_code\s*:/.test(row));
    expect(bad.map((r) => r.f)).toEqual([]);
  });
});

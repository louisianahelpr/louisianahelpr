/**
 * HOM-09 (homes audit 12-27): a lease with impossible terms (ends before it starts, rent due on day 45, 2 days' notice)
 * could be signed for good. The form and the server refuse the same keys: this holds the two lists equal and reads the
 * same leases through the form's half. The server's half on a real database: homesAudit1227.pglite.mjs, HOM-09.
 *
 * @mutate src/lib/rentals/leaseTerms.ts |     rent_due_day: due == null \|\| due < 1 \|\| due > 28, |     rent_due_day: due == null,
 * @mutate src/lib/rentals/leaseTerms.ts | (!ends \|\| (!!starts && ends <= starts)) | !ends
 * @mutate src/lib/rentals/leaseTerms.ts | notice == null \|\| notice < 10 | notice == null \|\| notice < 1
 * @mutate src/lib/rentals/leaseTemplate.ts |     if (field.kind === "money" && typeof v === "string") out[field.key] = plainAmount(v) ?? out[field.key]; |
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LEASE_TERM_WORDS, leaseTermProblems } from "@/lib/rentals/leaseTerms";
import { LEASE_FIELDS, cleanLeaseFields, initialLeaseFields, type LeaseFields } from "@/lib/rentals/leaseTemplate";

const GOOD: LeaseFields = {
  ...initialLeaseFields(), term_kind: "fixed", start_date: "2027-01-01", end_date: "2027-12-31", rent_amount: "1200", first_rent_amount: "1,200.00",
  deposit_amount: "0", late_fee: "50",
};
const bad = (o: LeaseFields) => leaseTermProblems(cleanLeaseFields({ ...GOOD, ...o }));

describe("lease terms that can't be true (HOM-09)", () => {
  it("a sound lease has nothing to fix, and an empty one is not judged here", () => {
    expect(bad({})).toEqual([]);
    expect(leaseTermProblems({})).toEqual([]);
  });
  it("each impossible answer names its own box", () => {
    expect(bad({ end_date: "2026-12-31" })).toEqual(["end_date"]);
    expect(bad({ end_date: "2027-01-01" })).toEqual(["end_date"]);
    expect(bad({ start_date: "2027-02-30" })).toEqual(["start_date"]);
    expect(bad({ rent_due_day: "45" })).toEqual(["rent_due_day", "late_after_day"]);
    expect(bad({ rent_due_day: "10", late_after_day: "5" })).toEqual(["late_after_day"]);
    expect(bad({ monthly_notice_days: "2" })).toEqual(["monthly_notice_days"]);
    expect(bad({ early_move_in: true, early_move_in_date: "2027-02-01" })).toEqual(["early_move_in_date"]);
    expect(bad({ rent_amount: "twelve hundred" })).toEqual(["rent_amount"]);
  });
  it("an amount is stored the way the server reads it, never as another number", () => {
    expect(cleanLeaseFields({ ...GOOD, rent_amount: "$1.200,50" }).rent_amount).toBe("1200.50");
    expect(cleanLeaseFields({ ...GOOD, rent_amount: "1,200" }).rent_amount).toBe("1200");
    expect(cleanLeaseFields({ ...GOOD, rent_amount: "a lot" }).rent_amount).toBe("a lot");
  });
  it("the server refuses the same keys, and each is a real box of the form", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const file = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => readFileSync(join(dir, f), "utf8").includes("-- lease terms BEGIN")).pop();
    const sql = readFileSync(join(dir, file ?? ""), "utf8").split("-- lease terms BEGIN")[1].split("-- lease terms END")[0];
    const server = [...sql.matchAll(/^\s*\('([a-z_]+)',/gm)].map((m) => m[1]);
    expect(server.length).toBeGreaterThan(8);
    expect(server.sort()).toEqual(Object.keys(LEASE_TERM_WORDS).sort());
    expect(Object.keys(LEASE_TERM_WORDS).filter((k) => !LEASE_FIELDS.some((f) => f.key === k))).toEqual([]);
  });
});

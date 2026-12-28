/**
 * ADM-12 (audit 2026-12-27): Health told the owner "2 stored key(s) nothing reads: seed_purge_live, seed_jobs_hidden_publicly".
 * The database reads both, and without the second, test jobs would be on the public Jobs page.
 *
 * @mutate src/components/admin/adminHealth/useConfigChecks.ts | ["seed_jobs_hidden_publicly", "seed_purge_live"] | ["seed_purge_live"]
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { LIVE_FLAG_KEYS } from "@/components/admin/adminHealth/useConfigChecks";

describe("the flag keys Health calls live are the ones something reads", () => {
  it("every key a current database function reads is on the list, and no other", () => {
    const read = new Set<string>();
    for (const { stmt } of effectiveDefs("supabase/migrations").values()) {
      for (const m of blankSqlComments(stmt).matchAll(/feature_flags\s*(?:->>?|\?)\s*'([a-z_]+)'/g)) read.add(m[1]);
    }
    expect(read.size).toBeGreaterThan(1);
    expect([...LIVE_FLAG_KEYS].sort()).toEqual([...read].sort());
    expect(readFileSync("src/components/admin/adminHealth/useConfigChecks.ts", "utf8")).toContain("!LIVE_FLAG_KEYS.includes(k)");
  });
});

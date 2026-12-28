/**
 * SEQ-12 (security audit 12-27): a new column on public.profiles is closed to members until someone opens it. The
 * grant sync used to open every column nobody had thought to lock; identity_sha256 (how a banned person is recognised)
 * was one. PGlite proof, with every column written as a member: src/test/pglite/audit1227Security.pglite.mjs.
 *
 * @mutate supabase/migrations/20261228063000_profiles_new_columns_start_closed.sql |     'identity_sha256'\n |     'x'\n
 * @mutate supabase/migrations/20261228063000_profiles_new_columns_start_closed.sql |                  a.attname::text = ANY (public.profiles_member_update_columns())\n                 AND NOT |                  NOT
 * @mutate supabase/migrations/20261228063000_profiles_new_columns_start_closed.sql | 'show_in_search', |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const list = (fn: string) => [...blankSqlComments(defs.get(fn)!.stmt).split(/ARRAY\[/)[1].split("]")[0].matchAll(/'(\w+)'/g)].map((m) => m[1]);
const open = list("profiles_member_update_columns");
const locked = list("profiles_locked_update_columns");
/** Every column of public.profiles, from the generated types (check-types-fresh.mjs holds those to prod). */
const columns = (() => {
  const types = readFileSync("src/integrations/supabase/types.ts", "utf8");
  const at = types.search(/\n {6}profiles: \{/);
  const row = types.slice(at).split("Row: {")[1].split("\n        }")[0];
  return [...row.matchAll(/^ {10}(\w+):/gm)].map((m) => m[1]);
})();

describe("profiles columns", () => {
  it("each one is decided: open to its owner, or closed on purpose. A new one is closed until it is added to a list", () => {
    expect(columns.length).toBeGreaterThan(100);
    expect(columns.filter((c) => !open.includes(c) && !locked.includes(c)), "decide each: profiles_member_update_columns() opens it, profiles_locked_update_columns() records it closed").toEqual([]);
    expect(open.filter((c) => locked.includes(c))).toEqual([]);
    expect(open.filter((c) => !columns.includes(c))).toEqual([]);
  });
  it("the code that recognises a banned person is closed", () => {
    expect(locked).toEqual(expect.arrayContaining(["identity_sha256", "ban_status", "phone", "email", "subscription_tier"]));
  });
  it("the sync opens only what is on the open list", () => {
    const sync = blankSqlComments(defs.get("sync_profiles_update_grants")!.stmt);
    expect(sync).toMatch(/a\.attname::text = ANY \(public\.profiles_member_update_columns\(\)\)\s+AND NOT \(a\.attname::text = ANY \(v_locked\)\) AS open/);
    expect(sync).toMatch(/unnest\(v_closed\) c WHERE has_column_privilege\('authenticated'/);
  });
  it("no screen lost a column it saves: the open list is what prod granted before, less identity_sha256", () => {
    // writeContract.test.ts holds every client write to this snapshot of prod's grants.
    const snap = JSON.parse(readFileSync("scripts/audit/write-contract.snapshot.json", "utf8")) as { tables: { profiles: { columnGrants: { authenticated: { UPDATE: string[] } } } } };
    const granted = snap.tables.profiles.columnGrants.authenticated.UPDATE.filter((c) => c !== "identity_sha256");
    expect(granted.length).toBeGreaterThan(80);
    expect(granted.filter((c) => !open.includes(c))).toEqual([]);
  });
});

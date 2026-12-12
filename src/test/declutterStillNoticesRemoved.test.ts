/**
 * DEC-489 (dfix-a-1212): the retired "Is ... still available?" ask (20261120155422) left bell notices linking
 * /declutter?tab=selling&still=<id>, which open Selling with nothing to answer. A migration removes them; nothing in
 * the app reads ?still= any more and no live function writes such a link. Real-database proof:
 * src/test/pglite/dec489StillAvailableNoticesRemoved.pglite.mjs (NEW_MIGRATION=skip turns it red).
 *
 * @mutate supabase/migrations/20261212141000_declutter_still_available_notices_removed.sql | DELETE FROM public.notifications WHERE link LIKE '/declutter?tab=selling&still=%'; | SELECT 1;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");

describe("DEC-489", () => {
  it("the old still-available notices are deleted by link", () => {
    const sql = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations/20261212141000_declutter_still_available_notices_removed.sql"), "utf8"));
    expect(sql).toContain("DELETE FROM public.notifications WHERE link LIKE '/declutter?tab=selling&still=%';");
  });

  it("no function the database runs still writes a ?still= link", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    expect(defs.size).toBeGreaterThan(100);
    const writers = [...defs.entries()].filter(([, d]) => blankSqlComments(d.stmt).includes("&still=")).map(([n]) => n);
    expect(writers).toEqual([]);
  });
});

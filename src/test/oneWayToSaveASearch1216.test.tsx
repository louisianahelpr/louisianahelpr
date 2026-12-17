/**
 * FTU-0358: Browse had two ways to save a search (the "Save this search" pill and a second form inside the Filters >
 * Saved searches dialog), with different words. The pill is the one way now; the dialog lists, applies, mutes and
 * deletes, and its rows read "Any job" and "Near {place}" (not "Any Job", "Loc:").
 *
 * @mutate src/components/SavedSearches.tsx |         <p data-saved-search-how="" | <Input id="search-name" /><p data-saved-search-how=""
 * @mutate src/lib/i18n/enJobsHelpr.ts | "jh.ss.anyJob": "Any job", | "jh.ss.anyJob": "Any Job",
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enJobsHelpr as en } from "@/lib/i18n/enJobsHelpr";

const read = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

describe("FTU-0358: one way to save a search", () => {
  it("the Saved searches dialog has no save form of its own and points at the pill", () => {
    const dialog = read("src/components/SavedSearches.tsx");
    expect(dialog).not.toContain('id="search-name"');
    expect(dialog).not.toContain('.from("saved_searches")\n          .insert(');
    expect(dialog).not.toMatch(/\.insert\(/);
    expect(dialog).toContain("data-saved-search-how");
    expect(en["jh.ss.howToSave"]).toContain("Save this search");
    expect(read("src/components/dashboard/BrowseTasksToolbar.tsx")).not.toContain("currentFilters=");
  });

  it("saved rows say Any job and Near {place}", () => {
    expect(en["jh.ss.anyJob"]).toBe("Any job");
    expect(en["jh.ss.loc"]).toBe("Near {place}");
  });
});

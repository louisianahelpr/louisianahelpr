/**
 * JOB-009: a Jobs search saved with "within N mi" keeps where it was made, the alert and the "N new" count measure from
 * there, and the search words match the category's shown name in SQL as they do in Browse.
 * The rule itself is run in src/test/pglite/job009SavedSearchOrigin.pglite.mjs.
 *
 * @mutate src/components/dashboard/JobsSaveSearchRow.tsx | filters.userLoc.status === "ready" ? { lat | false ? { lat
 * @mutate supabase/migrations/20261221202003_saved_search_jobs_measure_from_origin.sql |     WHEN 'yard_work' THEN 'Yard work' |     WHEN 'yard_work' THEN 'Lawn'
 * @mutate supabase/migrations/20261221202003_saved_search_jobs_measure_from_origin.sql | COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), p.parish,\n                                          NEW.latitude | p.latitude, p.longitude, p.parish,\n                                          NEW.latitude
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { User } from "@supabase/supabase-js";
import type { SearchDraft } from "@/lib/savedSearches";
import { JOB_CATEGORY_LABELS } from "@/lib/jobCategories";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const drafts: SearchDraft[] = [];
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({
  SaveSearchButton: ({ draft }: { draft: SearchDraft }) => { drafts.push(draft); return <button type="button">Save this search</button>; },
}));

import { JobsSaveSearchRow } from "@/components/dashboard/JobsSaveSearchRow";

afterEach(() => { cleanup(); drafts.length = 0; });

const draftFor = async (userLoc: unknown) => {
  const filters = { searchQuery: "", selectedCategory: null, minBudget: "", maxBudget: "", nearbyMiles: 25, nearbyUnavailable: false, userLoc } as unknown as
    Parameters<typeof JobsSaveSearchRow>[0]["filters"];
  render(<JobsSaveSearchRow filters={filters} user={{ id: "u1" } as User} place="toolbar" />);
  await screen.findByRole("button", { name: "Save this search" });
  return drafts.slice(-1)[0]!;
};

describe("JOB-009: a Jobs saved search measures from where it was made", () => {
  it("the draft carries the position the distance was measured from, and none while there is none", async () => {
    expect((await draftFor({ status: "ready", lat: 30.22, lng: -92.02 })).origin).toEqual({ lat: 30.22, lng: -92.02 });
    cleanup();
    expect((await draftFor({ status: "denied" })).origin).toBeNull();
  });

  const defs = effectiveDefs("supabase/migrations");
  it("the alert and the count both read the search's origin first", () => {
    for (const fn of ["notify_saved_searches_on_new_job", "saved_search_new_counts"]) {
      expect(defs.get(fn)!.stmt.replace(/\s+/g, " "), fn).toContain(
        "public.saved_search_job_within(s.radius_miles, COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), p.parish,",
      );
    }
  });

  it("job_category_label says exactly what JOB_CATEGORY_LABELS says", () => {
    const sql = Object.fromEntries([...defs.get("job_category_label")!.stmt.matchAll(/WHEN '([^']+)' THEN '([^']+)'/g)].map((m) => [m[1], m[2]]));
    expect(sql).toEqual(JOB_CATEGORY_LABELS);
  });
});

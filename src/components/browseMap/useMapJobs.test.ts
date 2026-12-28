/**
 * JOB-028: the map pins every open job, as the list lists every one. It stopped at 100.
 * SQL half: src/test/pglite/mapPinsUngeocodedJobs.pglite.mjs (more jobs than the old cap, one pin each).
 *
 * @mutate src/components/browseMap/useMapJobs.ts | while (last === MAP_READ_ROWS) { | while (last < 0) {
 * @mutate supabase/migrations/20261228061311_map_pins_say_when_only_the_area_is_known.sql | j.created_at DESC, j.id DESC; | j.created_at DESC, j.id DESC LIMIT 100;
 */
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { MAP_READ_ROWS, useMapJobs } from "./useMapJobs";

const db = vi.hoisted(() => ({ total: 0 }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = (from: number, to: number) =>
    Array.from({ length: Math.max(0, Math.min(to + 1, db.total) - from) }, (_, i) => ({ id: `job-${from + i}`, latitude: 30.2, longitude: -92 }));
  const read = (from: number, to: number) => Promise.resolve({ data: rows(from, to), error: null });
  // The API caps an unranged read (999 is its last index).
  return { supabase: { rpc: () => Object.assign(read(0, 999), { range: (a: number, b: number) => read(a, b) }) } };
});

describe("the Browse map's pins", () => {
  beforeEach(() => { db.total = 0; });

  it.each([101, MAP_READ_ROWS, MAP_READ_ROWS * 2 + 7])("shows %i pins for that many open jobs", async (total) => {
    db.total = total;
    const { result } = renderHook(() => useMapJobs("viewer", 0));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.jobs).toHaveLength(total);
    expect(result.current.loadError).toBe(false);
  });

  it("the server's read has no cap of its own", () => {
    const map = blankSqlComments(effectiveDefs("supabase/migrations").get("get_open_jobs_for_map")!.stmt);
    expect(map).toMatch(/ORDER BY j\.boosted_at DESC NULLS LAST, j\.created_at DESC, j\.id DESC;/);
    expect(map.slice(map.lastIndexOf("ORDER BY"))).not.toMatch(/LIMIT/);
  });
});

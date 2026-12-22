/**
 * JOB-394: the statement's tips are read page by page, so a tip past the first 1,000 rows still counts.
 * @mutate src/lib/otherEarnings.ts | if ((data ?? []).length < TIPS_PAGE) break; | break;
 */
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rows: Array.from({ length: 1001 }, (_, i) => ({ job_id: i < 1000 ? "j1" : "j2", amount: 1, created_at: "2020-03-05T18:00:00Z" })),
}));
vi.mock("@/integrations/supabase/client", () => {
  const read: Record<string, unknown> = {
    select: () => read,
    eq: () => read,
    order: () => read,
    range: async (from: number, to: number) => ({ data: h.rows.slice(from, to + 1), error: null }),
  };
  return { supabase: { from: () => read } };
});

import { fetchTipsByJob } from "@/lib/otherEarnings";

describe("JOB-394: every page of tips is read", () => {
  it("counts the tip on the second page", async () => {
    const byJob = await fetchTipsByJob("h1", "2020-01-01", "2020-12-31");
    expect(byJob.get("j1")).toBe(1000);
    expect(byJob.get("j2")).toBe(1);
  });
});

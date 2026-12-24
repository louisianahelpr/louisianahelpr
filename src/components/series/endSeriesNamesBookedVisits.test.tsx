/**
 * JOB-533 (audit 1216): the poster's End series confirm said "Visits already booked stay on the calendar"; how many
 * were already paid came only in the toast AFTER ending. The confirm names them first.
 * @mutate src/components/series/EndSeriesControl.tsx | .eq("parent_job_id", jobId) | .eq("id", jobId)
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ dates: ["2037-12-04", "2037-12-07"] as string[], filters: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "gte"]) q[m] = (...a: unknown[]) => { h.filters.push([m, ...a]); return q; };
  q.order = async () => ({ data: h.dates.map((d) => ({ date_needed: d })), error: null });
  return { supabase: { from: () => q, rpc: vi.fn(async () => ({ data: null, error: null })) } };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { EndSeriesControl, endSeriesDescription } from "./EndSeriesControl";

function openEnd() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EndSeriesControl jobId="p1" jobTitle="Lawn care" userId="u1" mode="end" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "End series" }));
}

describe("End series names the visits already paid (JOB-533)", () => {
  it("two booked visits: the count and the days, before ending", async () => {
    h.filters.length = 0;
    openEnd();
    await waitFor(() => expect(screen.getByRole("alertdialog").textContent).toContain("2 visits are already paid and stay booked (Fri, Dec 4 · Mon, Dec 7)"));
    expect(screen.getByRole("alertdialog").textContent).toContain("Cancel any of them from its own card");
    // The server's booked set: this series' visits, accepted or in progress, today or later.
    expect(h.filters).toContainEqual(["eq", "parent_job_id", "p1"]);
    expect(h.filters).toContainEqual(["in", "status", ["accepted", "in_progress"]]);
  });

  it("the sentence for none, one, many and unknown", () => {
    expect(endSeriesDescription([])).toBe("No new visits will be booked or charged. This can't be undone.");
    expect(endSeriesDescription(["2037-12-04"])).toContain("1 visit is already paid and stays booked (Fri, Dec 4). Cancel it from its own card");
    expect(endSeriesDescription(["2037-12-04", "2037-12-07", "2037-12-11", "2037-12-14", "2037-12-18"])).toContain("(Fri, Dec 4 · Mon, Dec 7 · Fri, Dec 11 · Mon, Dec 14 · 1 more)");
    expect(endSeriesDescription(null)).toContain("Visits already booked stay on the calendar");
    for (const t of [endSeriesDescription([]), endSeriesDescription(["2037-12-04"]), endSeriesDescription(null)]) expect(t).not.toContain("—");
  });
});

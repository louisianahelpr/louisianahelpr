/**
 * Audit ml-1216 lane ftu-05, FTU-0523: a poster cancel with no fee left the Helpr's cancelled card with nothing about
 * money under "Cancelled by the person who posted it". Now it says "No payment for the cancelled job".
 *
 * @mutate src/pages/jobs/appliedJobCard/CancellationFeePill.tsx |     if (!posterCancelled) return null; |     return null;
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { CancellationFeePill } from "@/pages/jobs/appliedJobCard/CancellationFeePill";

const job = (over: Record<string, unknown>) => ({
  id: "j1", title: "Mow", status: "cancelled", customer_id: "poster", helper_id: "helpr",
  cancellation_fee: null, cancellation_fee_status: null, cancelled_by: "poster", ...over,
});
const view = (j: Record<string, unknown>) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <CancellationFeePill job={j as never} fallbackFeePercent={10} />
      </MemoryRouter>
    </QueryClientProvider>,
  ).container.textContent;

describe("FTU-0523 the poster cancelled and no fee applies", () => {
  it("says no payment", () => {
    expect(view(job({}))).toBe("No payment for the cancelled job");
  });
  it("a cancel by the Helpr themselves or by support draws nothing new", () => {
    expect(view(job({ cancelled_by: "helpr" }))).toBe("");
    expect(view(job({ cancelled_by: "admin" }))).toBe("");
  });
});

describe("FTU-0556 the Working card's title fallback is a heading", () => {
  it("Untitled job, never 'a job'", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const s = readFileSync(resolve(__dirname, "../../pages/jobs/AppliedJobCard.tsx"), "utf8");
    expect(s).toContain('title={job.title || "Untitled job"}');
    expect(s).not.toContain('title={job.title || "a job"}');
  });
});

describe("FTU-0531 the Helpr's cancel says which strike it would be", () => {
  // On the merged jobs train the rung sentences are JOB-431's (helperCancelCallout counts the same job_denial rows);
  // this lane keeps its no-em-dash general sentence for an unknown count.
  it("puts the Helpr's own rung first; unknown reads the ladder, without an em dash", async () => {
    const { helperCancelCallout } = await import("@/pages/jobs/appliedJobCard/helperCancelCopy");
    const now = new Date("2026-10-30T18:00:00Z").getTime();
    expect(helperCancelCallout("2026-10-31", "09:00", now, 0)).toMatch(/1st reliability strike\. Nothing happens yet/);
    expect(helperCancelCallout("2026-10-31", "09:00", now, 1)).toBe("This would be your 2nd strike: a final warning. A 3rd suspends your account for 7 days.");
    expect(helperCancelCallout("2026-10-31", "09:00", now, 2)).toMatch(/3rd strike: your account is suspended for 7 days/);
    expect(helperCancelCallout("2026-10-31", "09:00", now, 3)).toMatch(/restrict your account for 7 days/);
    // Unknown count: the general sentence alone. Over 24 hours out: not a strike, whatever the count.
    const unknown = helperCancelCallout("2026-10-31", "09:00", now, null);
    expect(unknown.startsWith("Cancelling a job you committed to counts as a reliability strike: ")).toBe(true);
    expect(unknown).not.toContain("\u2014");
    expect(helperCancelCallout("2026-11-05", "09:00", now, 0)).toMatch(/isn't a strike/);
  });
});

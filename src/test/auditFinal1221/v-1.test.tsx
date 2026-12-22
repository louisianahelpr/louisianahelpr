/**
 * Final audit pass 12-21, lane v-1.
 *
 * V-051: the landing's jobs say who runs the app, right under the first real jobs.
 *
 * @mutate src/components/landing/LiveJobsSection.tsx | data-landing-built-here="" | data-x=""
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rows = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } } }));
vi.mock("@/lib/jobColumns", () => ({ readJobsAheadOfDb: () => Promise.resolve({ data: rows.data, error: null }) }));

import { LiveJobsSection, forgetRecentLiveJobs } from "@/components/landing/LiveJobsSection";

class SeeAll {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() { this.cb([{ isIntersecting: true }]); }
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", SeeAll);
  forgetRecentLiveJobs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("V-051: the landing says it is built in Louisiana, by the jobs", () => {
  it("shows the line after the list of jobs", async () => {
    rows.data = [1, 2, 3].map((n) => ({
      id: `j${n}`, title: `Job ${n}`, budget: 50, date_needed: null, parish: "Iberia", category: null,
      pricing_mode: "fixed", urgent_fee: 0, helpers_needed: 1, is_group_job: false, helper_fee_flat_cents: null, helper_fee_percent: null,
    }));
    render(<MemoryRouter><LiveJobsSection /></MemoryRouter>);
    const job = await screen.findByText("Job 1");
    const line = document.querySelector("[data-landing-built-here]");
    expect(line?.textContent).toBe("Built and run in Delcambre, Louisiana.");
    expect(job.compareDocumentPosition(line as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

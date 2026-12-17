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

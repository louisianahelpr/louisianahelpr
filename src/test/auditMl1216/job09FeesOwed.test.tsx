// @mutate src/components/money/FeesOwedLine.tsx | d.kind === "fault" && d.jobId && inRouter | false
/** JOB-361: the "owed from your next payout" line says who decided, in plain words, and opens the job. */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

let owedRows: { id: string; kind: "fault" | "seller"; cents: number; jobTitle?: string | null; jobId?: string | null }[] = [];
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/components/money/payoutProblems", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/money/payoutProblems")>();
  return { ...real, useFeesOwed: () => ({ data: owedRows }) };
});

import { FeesOwedLine } from "@/components/money/FeesOwedLine";

describe("JOB-361: the job fee owed line", () => {
  it("names the job, says our team decided (no 'ruling'), and links to it", () => {
    owedRows = [{ id: "a", kind: "fault", cents: 310, jobTitle: "Move a couch", jobId: "job-1" }];
    const { container, getByRole } = render(<MemoryRouter><FeesOwedLine /></MemoryRouter>);
    expect(container.textContent).not.toMatch(/ruling/i);
    const link = getByRole("link", { name: 'Card cost from "Move a couch", after our team\'s decision' });
    expect(link).toHaveAttribute("href", "/jobs/job-1");
  });
});

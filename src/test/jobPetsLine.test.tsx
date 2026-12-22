/**
 * FTU-0361: a pet care job says which pets it is about before anyone applies, on the browse sheet and the job page.
 *
 * @mutate src/components/jobs/JobPetsLine.tsx | enabled: signedIn && job.category === "pet_care" | enabled: false
 * @mutate src/components/jobs/JobPetsLine.tsx | details.join("; ") | details.join(", ")
 * @mutate src/pages/jobs/jobPage/openJobFacts.tsx | <JobPetsLine job={job} signedIn> | <JobPetsLine job={job} signedIn={false}>
 * @mutate src/components/dashboard/JobDetailDialog.tsx | <JobPetsLine job={job} signedIn={!!viewerUserId}> | <JobPetsLine job={job} signedIn={false}>
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { JobPetsLine, petsSummaryText } from "@/components/jobs/JobPetsLine";
import { OpenJobFacts } from "@/pages/jobs/jobPage/openJobFacts";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";

const PETS = [
  { species: "cat", breed: null, weight_lbs: null },
  { species: "dog", breed: "Lab", weight_lbs: 70 },
  { species: "dog", breed: "Beagle", weight_lbs: 25 },
];
const WORDS = "2 dogs (Lab, 70 lb; Beagle, 25 lb) · 1 cat";
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe("FTU-0361: the pets on a pet care job", () => {
  beforeEach(() => rpc.mockReset().mockResolvedValue({ data: PETS, error: null }));

  it("says how many of each, with breed and weight where known", () => {
    expect(petsSummaryText(PETS)).toBe(WORDS);
    expect(petsSummaryText([{ species: "ferret", breed: "", weight_lbs: null }])).toBe("1 other pet");
  });

  it("is a row of the open job page", async () => {
    const job = { id: "job-1", category: "pet_care", status: "open" } as unknown as JobPageRow;
    const { container } = wrap(<dl><OpenJobFacts job={job} /></dl>);
    await waitFor(() => expect(container.querySelector("[data-job-pets]")?.textContent).toBe(WORDS));
    expect(rpc).toHaveBeenCalledWith("get_job_pet_summary", { p_job_id: "job-1" });
  });

  it("asks nothing for other kinds of job or with no account", () => {
    wrap(<><JobPetsLine job={{ id: "a", category: "yard" }} signedIn>{(p) => <p>{p}</p>}</JobPetsLine>
      <JobPetsLine job={{ id: "b", category: "pet_care" }} signedIn={false}>{(p) => <p>{p}</p>}</JobPetsLine></>);
    expect(rpc).not.toHaveBeenCalled();
    expect(screen.queryByText(/dog/)).toBeNull();
  });

  it("is on the browse sheet, for a signed-in reader", () => {
    const sheet = readFileSync("src/components/dashboard/JobDetailDialog.tsx", "utf8");
    expect(sheet).toContain("<JobPetsLine job={job} signedIn={!!viewerUserId}>");
  });
});

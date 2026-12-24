/**
 * JOB-146 (Jobs deep audit 12-03): a stranger opening /jobs/:id from a shared link waited for the jobs read (which
 * always misses for them) before open_jobs_browse was even asked, and myApplication waited for both. Now the two job
 * reads start together and myApplication is enabled from the id alone.
 *
 * Red on the old code: open_jobs_browse was not asked until the jobs read answered, and myApplication's enabled
 * line needed job.data.
 * @mutate src/pages/jobs/jobPage/useJobPage.ts | enabled: !!id && !isPoster && !!userId, | enabled: !!job.data && !isPoster && !!userId,
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const asked: string[] = [];
let releaseJobs: () => void = () => {};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            asked.push(table);
            if (table === "jobs") return new Promise((res) => { releaseJobs = () => res({ data: null, error: null, status: 200 }); });
            return Promise.resolve({ data: { id: "j1", title: "Yard", budget: 50, status: "open", expires_at: null }, error: null, status: 200 });
          },
        }),
      }),
    }),
    rpc: () => { throw new Error("no fallback rpc is needed when the browse row answers"); },
  },
}));

import { fetchJobPage } from "@/pages/jobs/jobPage/useJobPage";

describe("JOB-146: the job page's reads run together", () => {
  it("open_jobs_browse is asked before the jobs read answers, and the browse row is used", async () => {
    const p = fetchJobPage("3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b");
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toEqual(["jobs", "open_jobs_browse"]);
    releaseJobs();
    const out = await p;
    expect(out?.party).toBe(false);
    expect(out?.job.title).toBe("Yard");
  });

  it("myApplication does not wait for the job read", () => {
    const src = readFileSync("src/pages/jobs/jobPage/useJobPage.ts", "utf8");
    const block = src.slice(src.indexOf("const myApplication = useQuery("), src.indexOf("const tracking = useQuery("));
    expect(block).toMatch(/enabled: !!id && !isPoster && !!userId,/);
    expect(block).not.toMatch(/enabled: !!job\.data/);
  });
});

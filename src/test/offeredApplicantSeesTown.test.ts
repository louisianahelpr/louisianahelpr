/**
 * FTU-0327: an application-offer Helpr (not yet accepted) can't read the jobs row, so the page falls back to
 * get_jobs_for_my_applications, which nulled `location`: the page that opens from "New job offer" showed no place at
 * all. It keeps the RPC's masked town now ("Lafayette, LA"), never a street.
 *
 * @mutate src/pages/jobs/jobPage/useJobPage.ts | location: appliedTown(applied.location) }), party: false }; | location: null }), party: false };
 */
import { describe, expect, it, vi } from "vitest";

const ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    rpc: async () => ({ data: [{ id: ID, title: "Rake leaves", budget: 40, status: "open", location: "Lafayette, LA", helper_id: "me", helper_confirmed_at: null }], error: null }),
  },
}));

import { appliedTown, fetchJobPage } from "@/pages/jobs/jobPage/useJobPage";

describe("FTU-0327: an offered applicant's job page knows the town", () => {
  it("keeps the masked town from the applications RPC", async () => {
    const page = await fetchJobPage(ID);
    expect(page?.party).toBe(false);
    expect(page?.job.location).toBe("Lafayette, LA");
  });

  it("never passes a street through", () => {
    expect(appliedTown("123 Main St, Lafayette, LA 70501")).toBe("Lafayette, LA");
    expect(appliedTown("123 Main St, Lafayette")).toBeNull();
    expect(appliedTown(null)).toBeNull();
    expect(appliedTown("")).toBeNull();
  });
});

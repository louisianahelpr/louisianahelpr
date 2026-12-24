/**
 * JOB-018: a new poster who opens Browse to check their job went live scrolls the whole feed, never finds it (Browse
 * leaves out the viewer's own jobs) and may post again. The end of the list now carries OwnOpenJobsNote, which says
 * where it is ("Your own open job doesn't show here. See it under Posted") and hides at 0.
 * @mutate src/components/dashboard/OwnOpenJobsNote.tsx | if (count <= 0) return null; |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const own = vi.hoisted(() => ({ count: 1 }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.then = (res: (v: unknown) => void) => res({ data: null, error: null, count: own.count });
  return { supabase: { from: () => chain } };
});

import { JobsEndCard } from "@/components/dashboard/JobsEndCard";

afterEach(cleanup);

const show = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <JobsEndCard userId="u1" nearby={false} narrowed={false} onAlerts={async () => {}} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
};

describe("the Jobs end card points a poster to their own open job (JOB-018)", () => {
  it("says the own job doesn't show here and links to Posted", async () => {
    own.count = 1;
    show();
    await waitFor(() => expect(screen.getByText(/Your own open job doesn't show here\./)).toBeTruthy());
    expect(screen.getByRole("link", { name: "See it under Posted" }).getAttribute("href")).toBe("/jobs?tab=posted");
  });

  it("says nothing when the viewer has no open jobs", async () => {
    own.count = 0;
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/show here/)).toBeNull();
  });
});

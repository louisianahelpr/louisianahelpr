/**
 * Working draws a card for each application it is given. Every other test of AppliedJobCard renders the card alone, so
 * a tab that stopped mounting it, or handed it the wrong job, stayed green (the vacuity gate's "tested only in isolation").
 *
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |     const card = drawAppliedCard(app); |     const card = null;
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "is", "or", "order", "limit", "maybeSingle", "single"]) chain[m] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return {
    supabase: {
      from: () => chain,
      rpc: () => Promise.resolve({ data: [], error: null }),
      auth: {
        getSession: () => Promise.resolve({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});

import { AppliedJobsTab } from "@/pages/jobs/AppliedJobsTab";

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const application = (n: number, title: string) => ({
  id: `app-${n}`, job_id: `job-${n}`, helper_id: "helpr-1", status: "pending", closed_reason: null, message: null, attachment_urls: [],
  created_at: inDays(-1), posterName: "Ann B.",
  job: {
    id: `job-${n}`, title, status: "open", payment_status: "escrow", customer_id: "poster-1", helper_id: null, photos: [],
    created_at: inDays(-2), date_needed: inDays(3).slice(0, 10), start_time: null, budget: 80, category: "yard_work",
  },
});

const noop = () => {};
function renderTab(groupByStatus: boolean) {
  const props = {
    apps: [application(1, "Rake the yard"), application(2, "Paint a fence")], groupByStatus,
    expandedJobIds: new Set<string>(), toggleExpandedJobId: noop, helperReviewedJobIds: new Set<string>(),
    latestTracking: {}, userId: "helpr-1", onHelperResponse: noop, respondingHelperAppId: null, onComplete: noop,
    completingJobId: null, onResolveRevision: noop, onHelperReview: noop, onDispute: noop, onViewDispute: noop, onRefresh: noop,
  } as unknown as Parameters<typeof AppliedJobsTab>[0];
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/jobs"]}><AppliedJobsTab {...props} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Working draws its cards", () => {
  it.each([["one list", false], ["grouped", true]])("%s: each application's job is on the screen", (_name, grouped) => {
    renderTab(grouped);
    expect(screen.getAllByText("Rake the yard").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Paint a fence").length).toBeGreaterThan(0);
  });
});

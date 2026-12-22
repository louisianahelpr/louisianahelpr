/**
 * JOB-161: a waiting applicant whose poster wrote first gets "Message <name>" on the pending card and the job page,
 * opening that thread. Nobody wrote: no button (an applicant never writes first).
 * @mutate src/hooks/usePosterWroteFirst.ts | return (rows ?? []).length > 0; | return true;
 * @mutate src/pages/jobs/appliedJobCard/HelperPendingActions.tsx | {isExpanded && job.customer_id && app.helper_id && ( | {false && job.customer_id && app.helper_id && (
 * @mutate src/pages/jobs/jobPage/ViewerPrimaryBar.tsx | {waitingOn && <MessagePosterBack | {false && <MessagePosterBack
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ComponentProps, ReactNode } from "react";

const h = vi.hoisted(() => ({ rows: [] as { id: string }[], filters: {} as Record<string, string>, reads: 0 }));
vi.mock("@/integrations/supabase/client", () => {
  const q = {
    select: () => q,
    eq: (k: string, v: string) => { h.filters[k] = v; return q; },
    limit: () => { h.reads += 1; return Promise.resolve({ data: h.rows, error: null }); },
  };
  return { supabase: { from: () => q } };
});

const { HelperPendingActions } = await import("@/pages/jobs/appliedJobCard/HelperPendingActions");
const { ViewerPrimaryBar } = await import("@/pages/jobs/jobPage/ViewerPrimaryBar");

const Where = () => { const l = useLocation(); return <output data-testid="at">{l.pathname + l.search}</output>; };
const show = (ui: ReactNode) => {
  cleanup();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}<Where /></MemoryRouter></QueryClientProvider>);
};
type P = ComponentProps<typeof HelperPendingActions>;
const card = {
  app: { id: "a1", job_id: "j1", helper_id: "h1", message: "hi", status: "pending", posterName: "Dana Test" },
  job: { id: "j1", title: "SEED Mow", customer_id: "p1" },
  viewedApp: { id: "a1", job_id: "j1", poster_viewed_at: null },
  isMinimalCard: false, isPending: true, isExpanded: true, editingMessageAppId: null,
  toggleExpandedJobId: () => {}, setEditingMessageAppId: () => {}, setEditMessageText: () => {}, withdrawingAppId: null, setWithdrawTarget: () => {},
} as unknown as P;
const page = <ViewerPrimaryBar primary={{ label: "View application", go: () => {} }} waitingOn={{ jobId: "j1", posterId: "p1", viewerId: "h1", posterFirst: "Dana" }} />;

beforeEach(() => { h.rows = []; h.filters = {}; h.reads = 0; });

describe("JOB-161: the way back to a poster who wrote first", () => {
  it.each([["pending card", <HelperPendingActions key="c" {...card} />], ["job page", page]])("%s: the button opens that thread", async (_n, ui) => {
    h.rows = [{ id: "m1" }];
    show(ui);
    fireEvent.click(await screen.findByRole("button", { name: "Message Dana" }));
    expect(screen.getByTestId("at").textContent).toBe("/messages?jobId=j1&userId=p1");
    expect(h.filters).toEqual({ job_id: "j1", sender_id: "p1", receiver_id: "h1" });
  });
  it.each([["pending card", <HelperPendingActions key="c" {...card} />], ["job page", page]])("%s: no message from them, no button", async (_n, ui) => {
    show(ui);
    await waitFor(() => expect(h.reads).toBe(1));
    expect(screen.queryByRole("button", { name: /^Message/ })).toBeNull();
  });
});

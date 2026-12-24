/**
 * Jobs audit 12-03:
 *   JOB-584: the ID review copy contradicted the ID rules ("They can now send offers and get paid"), and bulk Approve
 *   approved everyone ticked in one tap with no confirm (the single Approve asks first).
 *   JOB-587: the screen spoke only to Helprs, but posters land in it too since ID moved to the offer.
 *
 * @mutate src/components/admin/AdminIDVReview.tsx | onClick={() => setBulkConfirm(true)} | onClick={() => void approveSelected()}
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const invoke = vi.hoisted(() => vi.fn(async () => ({ data: { ok: true }, error: null })));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = [
    { user_id: "u1", full_name: "Pat Poster", email: "p@example.com", idv_status: "manual_review", idv_session_id: null, idv_attempt_count: 1, idv_attempted_at: "2026-12-01T00:00:00Z", idv_failure_reason: null, created_at: "2026-11-01T00:00:00Z", is_seed: false },
  ];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "in", "eq", "order", "limit"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok);
  return { supabase: { from: () => q, functions: { invoke }, auth: { getUser: async () => ({ data: { user: { id: "admin" } } }) } } };
});

import AdminIDVReview from "@/components/admin/AdminIDVReview";

const renderIt = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><AdminIDVReview /></MemoryRouter>
  </QueryClientProvider>,
);

describe("JOB-584 / JOB-587: identity review", () => {
  it("bulk Approve asks first and approves nobody until confirmed", async () => {
    renderIt();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Select Pat Poster/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve 1" }));
    expect(await screen.findByText(/Only approve people whose ID you've checked in Stripe/)).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Approve 1" }).slice(-1)[0]!);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  });

  it("the copy states the ID rules and addresses everyone, never only Helprs", () => {
    const src = readFileSync("src/components/admin/AdminIDVReview.tsx", "utf8");
    expect(src).toContain("Posters need ID to send an offer; Helprs need it to be hired.");
    expect(src).toContain('"Approved. They can send offers and be hired now."');
    expect(src).not.toContain("send offers and get paid");
    expect(src).not.toMatch(/"Helprs (Stripe|land)/);
    expect(src).not.toContain('"this Helpr"');
  });
});

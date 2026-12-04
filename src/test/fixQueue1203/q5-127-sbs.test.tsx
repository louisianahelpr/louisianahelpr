/**
 * Fix queue 2026-12-03, Q5-127 FTU-1494 (review pass): the Shop Small review panel on /admin/sponsors. The sign-up is
 * still live and approved listings still show on /gift-guides/25-days-sponsors#louisiana-shops, so with nothing waiting
 * but some listings reviewed the panel keeps a one-line "Show reviewed (n)" in reach (it used to vanish, leaving no way
 * to un-approve a live listing). With no requests at all it stays hidden.
 *
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx |   const compact = q.isSuccess && pending.length === 0 && !showDone; |   const compact = false;
 * @mutate src/pages/admin/sponsors/SbsReviewPanel.tsx |   if (q.isPending \|\| (q.isSuccess && rows.length === 0)) return null; |   if (q.isPending \|\| (q.isSuccess && pending.length === 0)) return null;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const base = { town: "Lafayette", category: "Gifts", deal: null, link: null, contact_email: "a@example.com", has_logo: false, created_at: "2026-11-21T12:00:00Z", reviewed_at: "2026-11-22T12:00:00Z" };
let rows: Record<string, unknown>[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (fn: string) => Promise.resolve(fn === "sbs_admin_list" ? { data: rows, error: null } : { data: null, error: null }) },
}));
import { SbsReviewPanel } from "@/pages/admin/sponsors/SbsReviewPanel";

const mount = () => render(<QueryClientProvider client={new QueryClient()}><SbsReviewPanel /></QueryClientProvider>);

afterEach(cleanup);

describe("FTU-1494: Shop Small panel with nothing waiting", () => {
  it("keeps a one-line 'Show reviewed (n)' that opens the reviewed list with Reject on an approved listing", async () => {
    rows = [{ ...base, id: "a1", business_name: "Cajun Candles", status: "approved" }, { ...base, id: "r1", business_name: "Bayou Soap", status: "rejected" }];
    const { container } = mount();
    const btn = await screen.findByRole("button", { name: "Show reviewed (2)" });
    expect(container.querySelector("[data-admin-sbs-compact]")).not.toBeNull();
    expect(screen.queryByText("Cajun Candles")).toBeNull();
    fireEvent.click(btn);
    await screen.findByText("Cajun Candles");
    expect(container.querySelector("[data-admin-sbs-compact]")).toBeNull();
    expect(container.textContent).toContain("Approved ones show on 25 Days sponsors, Louisiana shops.");
    expect(container.querySelector('a[href="/gift-guides/25-days-sponsors#louisiana-shops"]')).not.toBeNull();
    expect(screen.getAllByRole("button", { name: "Reject" }).length).toBe(1);
    expect(screen.getByRole("button", { name: "Show waiting only" })).toBeTruthy();
  });

  it("stays hidden when there are no requests at all", async () => {
    rows = [];
    const { container } = mount();
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-admin-sbs-review]")).toBeNull();
  });
});

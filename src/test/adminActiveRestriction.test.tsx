/**
 * JOB-579: an admin could not see or lift an application restriction (helper_shadowbans). User detail > Actions now
 * shows the active one (end date, reason, who set it) and End restriction, behind a confirm, calls
 * admin_lift_helper_restriction; nothing shows when none is active.
 * @mutate src/components/admin/userDetail/ActiveRestriction.tsx | .gt("expires_at", new Date().toISOString()) |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
  filters: [] as unknown[][],
  rpc: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: h.success, error: h.error }) }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: (...a: unknown[]) => { h.filters.push(["eq", ...a]); return chain; },
    gt: (...a: unknown[]) => { h.filters.push(["gt", ...a]); return chain; },
    order: () => Promise.resolve({ data: h.rows, error: null }),
  };
  return { supabase: { from: () => chain, rpc: (...a: unknown[]) => h.rpc(...a) } };
});

import { ActiveRestriction } from "@/components/admin/userDetail/ActiveRestriction";

const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ActiveRestriction userId="u-1" name="Sam" />
  </QueryClientProvider>,
);

beforeEach(() => {
  h.rows = [];
  h.filters = [];
  h.rpc.mockReset();
  h.success.mockReset();
  h.error.mockReset();
});

describe("JOB-579: active application restriction", () => {
  it("shows nothing when the member has no active restriction", async () => {
    mount();
    await waitFor(() => expect(h.filters.length).toBeGreaterThan(0));
    expect(screen.queryByTestId("active-restriction")).toBeNull();
    expect(h.filters).toContainEqual(["eq", "helper_id", "u-1"]);
    expect(h.filters.some((f) => f[0] === "gt" && f[1] === "expires_at")).toBe(true);
  });

  it("shows the active one and lifts it only after the confirm", async () => {
    h.rows = [{ id: "r1", reason: "Spam applications", expires_at: "2026-12-30T00:00:00Z", started_at: "2026-12-15T00:00:00Z", created_by: "00000000-0000-0000-0000-000000000001" }];
    h.rpc.mockResolvedValue({ data: 1, error: null });
    mount();
    expect(await screen.findByText(/Reason: Spam applications/)).toBeTruthy();
    expect(screen.getByTestId("active-restriction").textContent).toMatch(/Can't apply to jobs until .+set by an admin/);
    fireEvent.click(screen.getByRole("button", { name: "End restriction" }));
    expect(await screen.findByText("Lift this restriction?")).toBeTruthy();
    expect(h.rpc).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole("button", { name: "End restriction" });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("admin_lift_helper_restriction", { p_helper_id: "u-1" }));
    await waitFor(() => expect(h.success).toHaveBeenCalledWith("Restriction lifted. Sam can apply to jobs again.", undefined));
  });

  it("a refused lift says why in plain words", async () => {
    h.rows = [{ id: "r1", reason: "x", expires_at: "2026-12-30T00:00:00Z", started_at: "2026-12-15T00:00:00Z", created_by: "system" }];
    h.rpc.mockResolvedValue({ data: null, error: { message: "restriction_not_found", code: "P0001" } });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "End restriction" }));
    const buttons = await screen.findAllByRole("button", { name: "End restriction" });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(h.error).toHaveBeenCalledWith(expect.stringMatching(/no active restriction/)));
  });
});

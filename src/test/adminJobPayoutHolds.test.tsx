/**
 * JOB-577: job payout holds (job_payout_holds) had no admin screen, yet payout errors told the admin to release them.
 * Admin > Payouts now lists them (admin_job_payout_holds) and releases one behind a confirm
 * (admin_release_job_payout_hold). Test jobs' holds stay hidden.
 * @mutate src/components/admin/adminPayoutBatches/JobPayoutHolds.tsx | .filter((h) => !h.is_seed) |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ rpc: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: h.success, error: h.error }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => h.rpc(...a) } }));

import { JobPayoutHolds } from "@/components/admin/adminPayoutBatches/JobPayoutHolds";

const HOLDS = [
  { job_id: "j1", title: "Fence repair", budget: 120.5, reason: "gift difference underfunded", held_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), held_by_system: true, is_seed: false },
  { job_id: "j2", title: "Seed job", budget: 10, reason: "test", held_at: new Date().toISOString(), held_by_system: true, is_seed: true },
];
const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><JobPayoutHolds /></QueryClientProvider>,
);

beforeEach(() => { h.rpc.mockReset(); h.success.mockReset(); h.error.mockReset(); });

describe("JOB-577: job payout holds card", () => {
  it("lists real holds with title, amount, reason and age; hides test jobs", async () => {
    h.rpc.mockResolvedValue({ data: HOLDS, error: null });
    mount();
    expect(await screen.findByText(/Fence repair · \$120\.50/)).toBeTruthy();
    expect(screen.getByText("gift difference underfunded")).toBeTruthy();
    expect(screen.getByText(/Held 2 days ago by the app/)).toBeTruthy();
    expect(screen.queryByText(/Seed job/)).toBeNull();
    expect(screen.getAllByTestId("job-payout-hold")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Open in Jobs" }).getAttribute("href")).toBe("/admin?view=jobs&job=j1");
  });

  it("releases only after the confirm, then says so", async () => {
    h.rpc.mockImplementation(async (fn: string) => (fn === "admin_job_payout_holds" ? { data: HOLDS, error: null } : { data: true, error: null }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Release Hold/ }));
    expect(await screen.findByText("Release this job's payout hold?")).toBeTruthy();
    expect(h.rpc).not.toHaveBeenCalledWith("admin_release_job_payout_hold", expect.anything());
    const buttons = screen.getAllByRole("button", { name: /Release Hold/ });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("admin_release_job_payout_hold", { p_job_id: "j1" }));
    await waitFor(() => expect(h.success).toHaveBeenCalledWith("Hold released. This job's payout can run now.", undefined));
  });

  it("shows nothing when there are no holds, and an error when the read fails", async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    const { container, unmount } = mount();
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(container.textContent).toBe("");
    unmount();
    h.rpc.mockResolvedValue({ data: null, error: { message: "boom", code: "XX000" } });
    mount();
    expect(await screen.findByText("Couldn't load job payout holds.")).toBeTruthy();
  });
});

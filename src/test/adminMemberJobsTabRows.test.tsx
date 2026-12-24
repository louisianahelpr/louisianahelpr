/**
 * JOB-588: in a member's admin Jobs tab, rows did not open the job, and a cancelled or refunded job showed money as
 * earned or spent ("+$90.00"). Each row now opens /admin?view=jobs&job=<id>, and only a completed job whose pay went
 * out (or is going out) carries a signed amount, and counts toward Earned.
 *
 * @mutate src/components/admin/userDetail/JobsTab.tsx | j.status === "completed" && ["released", "payout_pending"].includes(j.payment_status ?? ""); | j.status === "completed";
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { Tabs } from "@/components/ui/tabs";
import { JobsTab } from "@/components/admin/userDetail/JobsTab";
import type { Profile } from "@/components/admin/adminUserHelpers";
import type { AdminProfileJob } from "@/components/admin/adminusers/useOpenProfile";

const ME = "u-helpr";
const row = (over: Partial<AdminProfileJob>): AdminProfileJob => ({
  id: "j", title: "Job", status: "completed", payment_status: "released", budget: 100, helper_fee_percent: 10,
  helper_fee_flat_cents: null, platform_fee_amount: null, urgent_fee: null, is_group_job: false, helpers_needed: 1,
  helper_id: ME, customer_id: "u-poster", created_at: "2026-12-01T00:00:00Z", parish: null,
  poster_completed_at: null, helper_completed_at: null, stripe_payment_intent_id: "pi_1",
  ...over,
} as AdminProfileJob);

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

const renderTab = (jobs: AdminProfileJob[]) => render(
  <MemoryRouter initialEntries={["/admin?view=people"]}>
    <Routes>
      <Route path="*" element={<>
        <Tabs value="jobs"><JobsTab viewProfile={{ user_id: ME, stripe_account_id: null } as unknown as Profile} profileJobs={jobs} /></Tabs>
        <Where />
      </>} />
    </Routes>
  </MemoryRouter>,
);

describe("JOB-588: a member's admin Jobs tab", () => {
  it("a row opens the job in Admin > Jobs", () => {
    renderTab([row({ id: "job-7", title: "Fence repair" })]);
    fireEvent.click(screen.getByRole("button", { name: "Open Fence repair in Jobs" }));
    expect(screen.getByTestId("where").textContent).toBe("/admin?view=jobs&job=job-7");
  });

  it("a cancelled or refunded job shows no earned amount; a paid one does", () => {
    renderTab([
      row({ id: "a", title: "Paid job" }),
      row({ id: "b", title: "Refunded job", payment_status: "refunded" }),
      row({ id: "c", title: "Cancelled job", status: "cancelled", payment_status: "refunded" }),
    ]);
    const amountIn = (title: string) => screen.getByRole("button", { name: `Open ${title} in Jobs` }).textContent ?? "";
    expect(amountIn("Paid job")).toMatch(/\+\$\d/);
    expect(amountIn("Refunded job")).not.toMatch(/[+-]\$\d/);
    expect(amountIn("Cancelled job")).not.toMatch(/[+-]\$\d/);
    // Earned counts the paid job only.
    expect(screen.getByText("1 completed")).toBeTruthy();
  });
});

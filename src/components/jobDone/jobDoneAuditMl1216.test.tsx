/**
 * Audit ml-1216 (job-08) on the Job done summary:
 *  - JOB-312: a reversal-held payout says why it is held, in the notice's words.
 *  - JOB-315: the progress row reads Approved · Sent · To your bank (no "Confirmed").
 *  - JOB-316: the poster's line names the payout DAY in Louisiana time, never an exact minute.
 * @mutate src/components/jobDone/JobDoneSummary.tsx | { label: "To your bank", done: false }, | { label: "In your bank", done: false },
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
const base = {
  title: "Mow a front lawn", helper_id: "h", budget: 25, status: "completed", payment_status: "payout_pending", is_group_job: false,
  helpers_needed: 1, urgent_fee: null, helper_fee_flat_cents: 70, helper_fee_percent: 5, platform_fee_amount: null, disputed_at: null,
  dispute_status: null as string | null, payout_scheduled_at: at, proof_before_urls: [], proof_after_urls: [],
};
const state = { job: { ...base } };
vi.mock("@/integrations/supabase/client", () => {
  const chain = (rows: () => unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) c[m] = () => c;
    c.maybeSingle = async () => ({ data: rows(), error: null });
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return c;
  };
  return { supabase: { from: (t: string) => chain(() => (t === "jobs" ? state.job : [])), rpc: async () => ({ data: null, error: null }) } };
});
vi.mock("@/lib/payoutSetupQueries", () => ({ fetchPayoutStatus: async () => ({ payouts_enabled: true, connected: true }), payoutStatusQueryOptions: {} }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: vi.fn(), gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useHelprTakesTips", () => ({ useHelprPayoutWaitsOnBank: () => null, paidWaitsOnBankLine: () => "" }));

import { JobDoneSummary, formatPayoutDay, PAY_HELD_REASON } from "./JobDoneSummary";

const mount = (side: "helper" | "poster") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><JobDoneSummary jobId="j" side={side} otherName="Erin E." viewerId={side === "helper" ? "h" : "p"} /></MemoryRouter></QueryClientProvider>);
};

describe("Job done summary (audit ml-1216)", () => {
  beforeEach(() => { cleanup(); state.job = { ...base }; });

  it("JOB-315: the payout progress reads Approved, Sent, To your bank", async () => {
    mount("helper");
    const list = await screen.findByRole("list", { name: "Payout progress" });
    expect(list.textContent).toContain("Approved");
    expect(list.textContent).toContain("To your bank");
    expect(list.textContent).not.toMatch(/Confirmed|In your bank/);
  });

  it("JOB-312: a reversal hold explains itself", async () => {
    state.job = { ...base, dispute_status: "reversal_hold" };
    mount("helper");
    expect(await screen.findByText("Your pay for this job is on hold")).toBeTruthy();
    expect(screen.getByText(PAY_HELD_REASON)).toBeTruthy();
    expect(PAY_HELD_REASON).toMatch(/taken back, so our team is checking it/);
  });

  it("JOB-316: the poster reads the payout day, with no clock time", async () => {
    mount("poster");
    const line = await screen.findByText(/^Erin's pay goes out on (Sun|Mon|Tue|Wed|Thu|Fri|Sat), /);
    expect(line.textContent).not.toMatch(/\d:\d\d|AM|PM|scheduled/);
  });

  it("JOB-316: the day is Louisiana's, not the device's", () => {
    // 2026-12-07T03:30Z is Sun, Dec 6 at 9:30 PM in Louisiana (Mon in UTC).
    expect(formatPayoutDay("2026-12-07T03:30:00Z", new Date("2026-12-01T12:00:00Z"))).toBe("on Sun, Dec 6");
    expect(formatPayoutDay("2026-12-06T15:00:00Z", new Date("2026-12-06T20:00:00Z"))).toBe("today");
    expect(formatPayoutDay("2026-12-01T15:00:00Z", new Date("2026-12-06T20:00:00Z"))).toBe("with the next payout");
  });
});

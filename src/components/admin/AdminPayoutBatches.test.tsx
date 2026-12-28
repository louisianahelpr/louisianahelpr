import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminPayoutBatches from "./AdminPayoutBatches";

/**
 * THE BIOMETRIC GATE IN FRONT OF A REAL STRIPE TRANSFER.
 *
 * Two gates live on this screen and both push money out of the platform
 * balance irreversibly: one per batch ("Send Payout") and one for the whole
 * selection ("Bulk Approve"). The bulk one is deliberately a SINGLE prompt
 * before the loop — per-helper prompts on a 40-batch run would train admins to
 * blow through them — which makes that one prompt the only thing between an
 * unlocked admin phone and every selected transfer.
 *
 * Neither was observable. `requireBiometric()` opens with
 * `if (!isNativePlatform) return true;`, so the real module passes
 * unconditionally under vitest and both `if (!ok) return;` lines were deletable
 * with the suite green. Mocked here with a handle, defaulted to `true`, and
 * driven to `false` in the two refusal cases — which assert the edge function
 * was invoked ZERO times.
 */
const requireBiometricMock = vi.fn<(reason: string, options?: unknown) => Promise<boolean>>();
vi.mock("@/lib/biometricGate", () => ({
  requireBiometric: (...args: unknown[]) =>
    (requireBiometricMock as unknown as (...a: unknown[]) => Promise<boolean>)(...args),
}));

const HELPER_ID = "helper-1";
const JOB_ID = "job-1";

const batch = {
  helper_id: HELPER_ID,
  helper_name: "Eli Trahan",
  helper_email: "eli@example.com",
  stripe_account_id: "acct_123",
  job_count: 2,
  total_payout: 310.5,
  oldest_completed_at: "2026-09-10T12:00:00Z",
};

const invokeMock = vi.fn();
const rpcMock = vi.fn();
let holdsResult: { data: unknown; error: unknown } = { data: [], error: null };
/** Rows the Q233 seed read returns (`profiles ... .eq("is_seed", true)`). */
let seedProfiles: Array<{ user_id: string }> = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // DEC-586: the test-account read (fetchSeedUserIds) asks admin_test_user_ids; it answers the same seed rows.
    rpc: (...args: unknown[]) =>
      args[0] === "admin_test_user_ids"
        ? Promise.resolve({ data: seedProfiles.map((p) => p.user_id), error: null })
        : rpcMock(...args),
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    from: (table: string) => {
      if (table === "payout_transfers") {
        return {
          select: () => ({
            order: () => ({ limit: async () => ({ data: [], error: null }) }),
          }),
        };
      }
      if (table === "payout_holds") {
        // Q764: the server-side hold list every admin reads.
        return { select: async () => holdsResult };
      }
      if (table === "profiles") {
        // Thenable for the name read; `.eq("is_seed", true)` for the Q233 seed read.
        return {
          select: () => ({
            in: () => Object.assign(Promise.resolve({ data: [], error: null }), { eq: async () => ({ data: seedProfiles, error: null }) }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  },
}));

vi.mock("@/hooks/useAuthReady", () => ({
  useAuthReady: () => ({ user: { id: "admin-1" }, ready: true, session: null, loading: false }),
}));

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
    warning: vi.fn(),
    message: vi.fn(),
  }),
}));

const logAdminActionMock = vi.fn();
vi.mock("@/lib/adminAudit", () => ({ logAdminAction: (...a: unknown[]) => logAdminActionMock(...a) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

/** Every edge-function call that actually moves money. */
const transferCalls = () =>
  invokeMock.mock.calls.filter(([fn]) => fn === "release-payout" || fn === "stripe-payouts");

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <AdminPayoutBatches />
    </QueryClientProvider>,
  );
}

/** Render, wait for the queue, open the per-batch confirm, land on Send Payout. */
async function reachSendPayout() {
  renderScreen();
  fireEvent.click(await screen.findByRole("button", { name: /Pay Out/i }));
  return await screen.findByRole("button", { name: /^Send Payout$/ });
}

/** Render, select the batch, open the bulk confirm, land on its primary. */
async function reachBulkSend() {
  renderScreen();
  fireEvent.click(await screen.findByRole("checkbox", { name: /for bulk payout/i }));
  fireEvent.click(await screen.findByRole("button", { name: /Bulk Approve/i }));
  return await screen.findByRole("button", { name: /^Send 1$/ });
}

beforeEach(() => {
  rpcMock.mockReset();
  rpcMock.mockImplementation(async (fn: string) =>
    fn === "get_payout_batches"
      ? { data: [batch], error: null }
      : fn === "admin_job_payout_holds" // JOB-577's card: no job holds in these tests
        ? { data: [], error: null }
        : { data: [{ job_id: JOB_ID }], error: null },
  );
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { transfer_id: "tr_1" }, error: null });
  toastError.mockReset();
  toastSuccess.mockReset();
  logAdminActionMock.mockReset();
  requireBiometricMock.mockReset();
  // Default PASS — the happy paths must read as they would with no gate.
  requireBiometricMock.mockResolvedValue(true);
  window.localStorage.clear();
  holdsResult = { data: [], error: null };
});

/**
 * Q764: holds are SERVER state. A hold another admin placed (a row in
 * payout_holds) keeps the batch out of Ready, out of Select All and away from
 * Pay Out on this screen too; placing one writes through the admin RPC, not
 * localStorage; and a hold list that cannot be read offers nothing for payout.
 *
 * @mutate src/components/admin/AdminPayoutBatches.tsx | const readyBatches = holdsKnown ? batches.filter((b) => !holds[b.helper_id]) : []; | const readyBatches = batches;
 * @mutate src/components/admin/adminPayoutBatches/usePayoutHolds.ts | const row = unwrap(await supabase.rpc("admin_set_payout_hold", { p_helper_id: helperId, p_reason: reason })); | const row = { helper_id: helperId };
 * @mutate src/components/admin/AdminPayoutBatches.tsx | ) : isError \|\| holdsError ? ( | ) : isError ? (
 */
describe("AdminPayoutBatches — server-side payout holds (Q764)", () => {
  it("a hold placed by ANOTHER admin keeps the batch out of Ready and away from Pay Out", async () => {
    holdsResult = {
      data: [{ helper_id: HELPER_ID, reason: "fraud review", held_at: "2026-10-03T00:00:00Z", held_by: "admin-2", denied_at: null, denied_reason: null }],
      error: null,
    };
    renderScreen();
    expect(await screen.findByRole("tab", { name: /Ready.*\(0\)/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pay Out/i })).toBeNull();
    expect(screen.queryByText(/this device/i)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Hold for Review/ }));
    expect(await screen.findByText(/fraud review/)).toBeInTheDocument();
  });

  it("placing a hold writes it through admin_set_payout_hold", async () => {
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch], error: null }
        : fn === "admin_set_payout_hold"
          ? { data: { helper_id: HELPER_ID, reason: "check the photos" }, error: null }
          : { data: [{ job_id: JOB_ID }], error: null },
    );
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /^Hold$/ }));
    fireEvent.change(await screen.findByLabelText("Hold reason"), { target: { value: "check the photos" } });
    fireEvent.click(screen.getByRole("button", { name: /^Hold for Review$/ }));
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith("admin_set_payout_hold", { p_helper_id: HELPER_ID, p_reason: "check the photos" }),
    );
    // The RPC writes the audit row itself; the client must not log a second one.
    expect(logAdminActionMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("helpr.admin_payout_holds.v1")).toBeNull();
  });

  /**
   * Q1221: the hold also freezes the Helpr's Stripe automatic payouts. The
   * screen asks payout-hold-stripe-sync right after the hold write and tells
   * the admin plainly when Stripe did not take it (the sweep retries; ops is
   * paged).
   *
   * @mutate src/components/admin/adminPayoutBatches/usePayoutHolds.ts | if (ok) await syncStripeFreeze(helperId, false); |
   * @mutate src/components/admin/adminPayoutBatches/usePayoutHolds.ts | if (ok) await syncStripeFreeze(helperId, true); |
   * @mutate src/components/admin/adminPayoutBatches/usePayoutHolds.ts | ok = !error && (data as { ok?: unknown } \| null)?.ok === true; | ok = !error;
   */
  it("placing a hold asks Stripe to pause the Helpr's automatic payouts", async () => {
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch], error: null }
        : fn === "admin_set_payout_hold"
          ? { data: { helper_id: HELPER_ID, reason: "check the photos" }, error: null }
          : { data: [{ job_id: JOB_ID }], error: null },
    );
    invokeMock.mockResolvedValue({ data: { ok: true, results: [] }, error: null });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /^Hold$/ }));
    fireEvent.change(await screen.findByLabelText("Hold reason"), { target: { value: "check the photos" } });
    fireEvent.click(screen.getByRole("button", { name: /^Hold for Review$/ }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("payout-hold-stripe-sync", { body: { helper_id: HELPER_ID } }),
    );
    expect(toastError).not.toHaveBeenCalled();
  });

  it("a pause Stripe did not take is told to the admin, and the hold stays", async () => {
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch], error: null }
        : fn === "admin_set_payout_hold"
          ? { data: { helper_id: HELPER_ID, reason: "check the photos" }, error: null }
          : { data: [{ job_id: JOB_ID }], error: null },
    );
    invokeMock.mockResolvedValue({ data: { ok: false, results: [{ kind: "failed" }] }, error: null });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /^Hold$/ }));
    fireEvent.change(await screen.findByLabelText("Hold reason"), { target: { value: "check the photos" } });
    fireEvent.click(screen.getByRole("button", { name: /^Hold for Review$/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/could not be paused/)));
    expect(rpcMock).not.toHaveBeenCalledWith("admin_release_payout_hold", expect.anything());
  });

  it("releasing a hold asks Stripe to put the automatic payouts back", async () => {
    holdsResult = {
      data: [{ helper_id: HELPER_ID, reason: "fraud review", held_at: "2026-10-03T00:00:00Z", held_by: "admin-2", denied_at: null, denied_reason: null }],
      error: null,
    };
    invokeMock.mockResolvedValue({ data: { ok: true, results: [] }, error: null });
    renderScreen();
    fireEvent.click(await screen.findByRole("tab", { name: /Hold for Review/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Release/ }));
    // JOB-586: Release asks first; nothing is released until the admin confirms.
    expect(await screen.findByText("Release this hold?")).toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalledWith("admin_release_payout_hold", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Release Hold" }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("admin_release_payout_hold", { p_helper_id: HELPER_ID }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("payout-hold-stripe-sync", { body: { helper_id: HELPER_ID } }),
    );
    // JOB-586: and says it worked.
    await waitFor(() => expect(toastSuccess.mock.calls.some(([m]) => /^Hold released\. Payouts to .+ start again at the next run\.$/.test(String(m)))).toBe(true));
  });

  it("an unreadable hold list offers nothing for payout", async () => {
    holdsResult = { data: null, error: { message: "permission denied", code: "42501" } };
    renderScreen();
    expect(await screen.findByText(/couldn't load payout holds/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pay Out/i })).toBeNull();
  });
});

describe("AdminPayoutBatches — the per-batch payout", () => {
  it("a passed confirmation releases the batch's jobs", async () => {
    const send = await reachSendPayout();
    fireEvent.click(send);

    await waitFor(() => expect(transferCalls()).toHaveLength(1));
    expect(requireBiometricMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("release-payout", { body: { job_id: JOB_ID } });
    // JOB-586: a payout that went through says so, with the amount and the Helpr.
    await waitFor(() => expect(toastSuccess.mock.calls.some(([m]) => /^Sent \$[\d,.]+ to .+ \(1 job\)\.$/.test(String(m)))).toBe(true));
  });

  it("a refused Face ID prompt sends nothing — zero edge calls, the batch stays queued", async () => {
    requireBiometricMock.mockResolvedValue(false);
    const send = await reachSendPayout();
    fireEvent.click(send);

    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalledTimes(1));
    // Drain whatever the handler could still have queued — "not called" the
    // instant the gate resolves passes even with the guard deleted.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // THE ACTION DID NOT HAPPEN. Not even the job-id lookup ran, and no audit
    // row claims a payout that no Stripe transfer backs.
    expect(transferCalls()).toHaveLength(0);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalledWith("get_payout_batch_job_ids", expect.anything());
    expect(logAdminActionMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    // …and the batch is still in the queue with a live Pay Out button, not
    // stuck on "Sending…".
    expect(await screen.findByRole("button", { name: /Pay Out/i })).toBeInTheDocument();
  });
});

describe("AdminPayoutBatches — the bulk payout run", () => {
  it("a passed confirmation fires the selected transfers", async () => {
    const send = await reachBulkSend();
    fireEvent.click(send);

    await waitFor(() => expect(transferCalls()).toHaveLength(1));
    // ONE prompt for the whole run, before the loop — never one per helper.
    expect(requireBiometricMock).toHaveBeenCalledTimes(1);
  });

  it("Q758: the bulk run pays through release-payout per job — never any other function", async () => {
    // The bulk run used to invoke `stripe-payouts` with { helper_id }: a
    // Connect BALANCE read that never creates a transfer, so every bulk batch
    // failed. It must take the per-batch path: job ids, then release-payout
    // once per job.
    const jobs = ["job-a", "job-b"];
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch], error: null }
        : { data: jobs.map((job_id) => ({ job_id })), error: null },
    );
    const send = await reachBulkSend();
    fireEvent.click(send);

    await waitFor(() =>
      expect(invokeMock.mock.calls.filter(([fn]) => fn === "release-payout")).toHaveLength(jobs.length),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const invoked = invokeMock.mock.calls.map(([fn]) => fn as string);
    // Floor: the run made real calls, so "every call is release-payout" is not vacuous.
    expect(invoked.length).toBeGreaterThan(1);
    expect(invoked.filter((fn) => fn !== "release-payout")).toEqual([]);
    for (const job_id of jobs) {
      expect(invokeMock).toHaveBeenCalledWith("release-payout", { body: { job_id } });
    }
    expect(rpcMock).toHaveBeenCalledWith("get_payout_batch_job_ids", { p_helper_id: HELPER_ID });
    expect(requireBiometricMock).toHaveBeenCalledTimes(1);
    // The audit row records what moved, flagged as a bulk run.
    expect(logAdminActionMock).toHaveBeenCalledWith(
      "trigger_payout",
      "user",
      HELPER_ID,
      expect.objectContaining({ jobs_paid: 2, jobs_failed: 0, bulk: true }),
    );
    expect(toastError).not.toHaveBeenCalled();
  });

  it("a refused Face ID prompt cancels the WHOLE run — zero transfers, not one", async () => {
    // The bulk gate is a single prompt in front of every selected transfer, so
    // a refusal that leaked even one through would be the worst kind of
    // half-applied money movement.
    requireBiometricMock.mockResolvedValue(false);
    const send = await reachBulkSend();
    fireEvent.click(send);

    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // THE ACTION DID NOT HAPPEN.
    expect(transferCalls()).toHaveLength(0);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(logAdminActionMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    // The selection survives, so the admin can retry deliberately.
    expect(await screen.findByRole("button", { name: /Bulk Approve/i })).toBeInTheDocument();
  });
});

// Two gates, two registrations. Each `if (!ok) return;` is the whole
// confirmation: without it a refused, cancelled or locked-out prompt still
// fires the Stripe transfer(s). The real module returns true on web, so only
// the mocked refusals above can see either line go missing.
// @mutate src/components/admin/AdminPayoutBatches.tsx | if (!ok) return;\n    setPaying(batch.helper_id); | setPaying(batch.helper_id);
// @mutate src/components/admin/AdminPayoutBatches.tsx | if (!ok) return;\n    setBulkPaying(true); | setBulkPaying(true);
// Q758: the bulk run must pay through release-payout, not the stripe-payouts balance read.
// @mutate src/components/admin/AdminPayoutBatches.tsx | const { jobIds, failures, sentDollars } = await releaseBatchJobs(batch.helper_id);\n        const paid | await supabase.functions.invoke("stripe-payouts", { body: { helper_id: batch.helper_id } });\n        const jobIds = [batch.helper_id]; const failures: string[] = []; const sentDollars = 0;\n        const paid
// ADM-19: a part-paid batch logged the full amount as sent, and stayed on screen with it.
// @mutate src/components/admin/AdminPayoutBatches.tsx |           total_payout: sentDollars, // ADM-19 |           total_payout: batch.total_payout, // ADM-19
// @mutate src/components/admin/AdminPayoutBatches.tsx |       qc.invalidateQueries({ queryKey });\n    }\n  };\n\n  // Until the holds |     }\n  };\n\n  // Until the holds
// @mutate src/components/admin/adminPayoutBatches/releaseBatchJobs.ts | said?.already_paid === true ? 0 : | said?.already_paid === true ? null :
describe("ADM-19: a payout that only partly goes through", () => {
  it("logs what was really sent, and reads the queue again", async () => {
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches" ? { data: [batch], error: null }
        : fn === "admin_job_payout_holds" ? { data: [], error: null }
          : { data: [{ job_id: "j1" }, { job_id: "j2" }, { job_id: "j3" }], error: null });
    invokeMock.mockImplementation(async (_fn: string, opts: { body: { job_id: string } }) =>
      opts.body.job_id === "j1" ? { data: { success: true, amount_cents: 8800 }, error: null }
        : opts.body.job_id === "j2" ? { data: { success: true, already_paid: true }, error: null }
          : { data: null, error: { message: "refused" } });
    const send = await reachSendPayout();
    const reads = () => rpcMock.mock.calls.filter(([fn]) => fn === "get_payout_batches").length;
    const before = reads();
    fireEvent.click(send);
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(logAdminActionMock).toHaveBeenCalledWith("trigger_payout", "user", HELPER_ID,
      expect.objectContaining({ jobs_paid: 2, jobs_failed: 1, total_payout: 88, batch_total: 310.5 }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});

/**
 * Owner 2026-10-12, "Test mode for test accounts": a test account's batch pays
 * out on the Stripe TEST key, so it stays listed but never adds to the queued
 * dollars (an admin money total).
 *
 * The three tiles count one set (Q237, 2026-10-17): "Helprs awaiting" counted
 * every batch, so a lone test batch read "1 · 0 jobs · $0".
 *
 * @mutate src/components/admin/AdminPayoutBatches.tsx | const realReadyBatches = readyBatches.filter((b) => !isTestMoney(b)); | const realReadyBatches = readyBatches;
 * @mutate src/components/admin/AdminPayoutBatches.tsx | const grandTotal = realReadyBatches.reduce( | const grandTotal = readyBatches.reduce(
 * @mutate src/components/admin/AdminPayoutBatches.tsx | const totalJobs = realReadyBatches.reduce( | const totalJobs = readyBatches.reduce(
 * @mutate src/components/admin/AdminPayoutBatches.tsx | const helprsAwaiting = realReadyBatches.length; | const helprsAwaiting = batches.length;
 * @mutate src/components/admin/AdminPayoutBatches.tsx | const helprsAwaiting = realReadyBatches.length; | const helprsAwaiting = batches.filter((b) => !b.is_seed).length;
 */
describe("AdminPayoutBatches: a test account's batch is not real money", () => {
  beforeEach(() => {
    seedProfiles = [];
  });

  it("Total queued counts the real batch only", async () => {
    seedProfiles = [{ user_id: "helper-seed" }];
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch, { ...batch, helper_id: "helper-seed", helper_name: "Test Helpr", total_payout: 999 }, { ...batch, helper_id: "helper-held", helper_name: "Held Helpr", total_payout: 555 }], error: null }
        : { data: [{ job_id: JOB_ID }], error: null },
    );
    // A real batch on hold sits in its own tab and counts in no tile.
    holdsResult = { data: [{ helper_id: "helper-held", reason: "fraud review", held_at: "2026-10-03T00:00:00Z", held_by: "admin-2", denied_at: null, denied_reason: null }], error: null };
    renderScreen();
    const label = await screen.findByText("Total queued");
    // Owner 2026-10-27: the test account's batch is not listed at all.
    await waitFor(() => expect(screen.getAllByRole("checkbox", { name: /for bulk payout/i })).toHaveLength(1));
    expect(screen.queryByText("Test Helpr")).toBeNull();
    expect(label.nextElementSibling?.textContent).toBe("$310.50");
    expect(screen.getByText("Total jobs").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("Helprs awaiting").nextElementSibling?.textContent).toBe("1");
  });

  /**
   * Q2088: the tiles count what release-payout pays LIVE. A listed (non-seed) Helpr's batch whose every job pays in
   * test mode (admin_payout_batch_money_modes says 'test') is not real money, so no tile counts it.
   */
  it("Q2088: a listed batch that pays in test mode counts in no money tile", async () => {
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch, { ...batch, helper_id: "helper-enrolled", helper_name: "Enrolled Helpr", total_payout: 999 }], error: null }
        : fn === "admin_payout_batch_money_modes"
          ? { data: [{ helper_id: HELPER_ID, money_mode: "live" }, { helper_id: "helper-enrolled", money_mode: "test" }], error: null }
          : { data: [{ job_id: JOB_ID }], error: null },
    );
    renderScreen();
    const label = await screen.findByText("Total queued");
    await waitFor(() => expect(screen.getAllByRole("checkbox", { name: /for bulk payout/i })).toHaveLength(2));
    expect(label.nextElementSibling?.textContent).toBe("$310.50");
    // The one test batch that IS listed, so only here can it reach the job count.
    expect(screen.getByText("Total jobs").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("Helprs awaiting").nextElementSibling?.textContent).toBe("1");
  });

  /**
   * Q1760, superseded 2026-10-27 (owner: admin never shows test rows): a test
   * account's batch cannot be ticked at all, so a bulk payout only ever names
   * real batches.
   *
   * @mutate src/components/admin/seedRows.ts |   return rows.filter((r) => !r.is_seed); |   return rows;
   */
  it("Q1760: a test batch is never listed, so it can never be ticked for a bulk payout", async () => {
    seedProfiles = [{ user_id: "helper-seed" }];
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches"
        ? { data: [batch, { ...batch, helper_id: "helper-seed", helper_name: "Test Helpr", total_payout: 999 }], error: null }
        : { data: [{ job_id: JOB_ID }], error: null },
    );
    renderScreen();
    await waitFor(() => expect(screen.getAllByRole("checkbox", { name: /for bulk payout/i })).toHaveLength(1));
    expect(screen.queryByText("Test Helpr")).toBeNull();
    // Q237: amounts read like the tiles ($999, $1,874.50), so match with or without cents.
    expect(screen.queryByText(/\$999(?:\.00)?\b/)).toBeNull();
  });
});

/**
 * Q237 (bulk-approve bar at 375, Builder 28 2026-11-02, mocked-harness shots
 * ~/.lh-shots/b28-1102/shots/{before,after}-bulkbar-end-375-*.png): with two
 * batches ticked the money line takes the whole row, Clear stayed on it and
 * Bulk Approve wrapped alone to the LEFT; scrolled to the end, the fixed bar
 * covered the Held for review section because the room sat under the batch
 * list instead of under the page.
 *
 * @mutate src/components/admin/AdminPayoutBatches.tsx | <div data-bulk-actions className="ml-auto flex items-center gap-2"> | <div data-bulk-actions className="contents">
 * @mutate src/components/admin/AdminPayoutBatches.tsx | <HeldForReview />\n      {/* Q237 | {/* Q237
 * @mutate src/components/admin/AdminPayoutBatches.tsx | {selected.size} Helpr{selected.size > 1 ? "s" : ""} selected | {selected.size} helper{selected.size > 1 ? "s" : ""} selected
 * @mutate src/components/admin/AdminPayoutBatches.tsx | ${formatPriceExact(selectedMoney.real)} real money | ${selectedMoney.real.toFixed(2)} real money
 * @mutate src/components/admin/adminPayoutBatches/BatchRow.tsx | ${formatPriceExact(Number(batch.total_payout))} | ${Number(batch.total_payout).toFixed(2)}
 */
describe("AdminPayoutBatches: the bulk-approve bar (Q237)", () => {
  it("keeps Clear and Bulk Approve in one right-pushed group, Bulk Approve last; copy says Helprs; amounts match the tiles", async () => {
    const big = { ...batch, helper_id: "helper-2", helper_name: "Ann Guidry", total_payout: 1874.5 };
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_payout_batches" ? { data: [batch, big], error: null } : { data: [{ job_id: JOB_ID }], error: null },
    );
    const { container } = renderScreen();
    const boxes = await screen.findAllByRole("checkbox", { name: /for bulk payout/i });
    expect(boxes).toHaveLength(2);
    for (const b of boxes) fireEvent.click(b);

    const approve = await screen.findByRole("button", { name: /Bulk Approve/i });
    const group = approve.closest("[data-bulk-actions]") as HTMLElement | null;
    expect(group, "Bulk Approve sits in the action group").not.toBeNull();
    expect(group!.className).toMatch(/\bml-auto\b/);
    expect(group!.className).toMatch(/\bflex\b/);
    const buttons = [...group!.querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(buttons).toEqual(["Clear", "Bulk Approve"]);

    expect(screen.getByText("2 Helprs selected")).toBeInTheDocument();
    expect(screen.getByText(/^\$2,185 real money/)).toBeInTheDocument();
    expect(screen.getByText("$1,874.50")).toBeInTheDocument();

    // The room for the fixed bar comes AFTER the last section of the page.
    const room = container.querySelector("[data-bulk-bar-room]");
    expect(room, "room under the page while the bar shows").not.toBeNull();
    const held = screen.getByRole("heading", { name: "Held for review" });
    expect(held.compareDocumentPosition(room!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

/**
 * Fix queue 12-03, packet Q3-06, reviewer's round.
 *
 * JOB-176 (+FTU-0317, FTU-1435): payout setup is the bank only, so a hired Helpr who still needs the app's ID check
 *   (Stripe Identity: a photo ID and a selfie) now sees that step right after the hire: its own line and Verify
 *   button in "You're hired. Set up payouts", and its own step in the "You're hired" what-next sheet. Before, they
 *   first heard of it when "I'm on my way" was refused on the job day.
 * FTU-0431: the one-time "approve finished jobs for you" toast's "Turn it on" moves in the app (navigate), never a
 *   full page load.
 * Spanish: the new After a job, toast and payouts CSV words have Spanish keys.
 * Nit: the Money menu's plain CSV item names its year beside last year's.
 *
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx |   const showIdStep = !delivery && needsIdentityCheck(me); |   const showIdStep = false;
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | onClick={() => { openIdentityCheckOrSay("accept"); onOpenChange(false); }} | onClick={() => undefined}
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | onClick={() => { openIdentityCheckOrSay("accept"); onOpenChange(false); }} | onClick={() => { openIdentityCheckOrSay("accept"); }}
 * @mutate src/components/job-card/PaymentHeldDialog.tsx |     ...(needsId |     ...(false
 * @mutate src/components/job-card/activityActions/useLifecycleHandlers.ts |                     if (deps.navigate) deps.navigate(AFTER_A_JOB_PATH); |                     if (false) deps.navigate?.(AFTER_A_JOB_PATH);
 * @mutate src/components/profile/earningsTab/EarningsToolsMenu.tsx | {thisYear != null ? t("mny.tools.csvYear", { year: thisYear }) : t("mny.tools.csv")} | {t("mny.tools.csv")}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, renderHook, act, waitFor, fireEvent } from "@testing-library/react";

const S = vi.hoisted(() => ({
  needsId: true,
  openId: vi.fn(),
  invoke: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

vi.mock("@/lib/identityCheck", () => ({
  needsIdentityCheck: () => S.needsId,
  useMyIdentityProfile: () => ({ idv_status: S.needsId ? null : "verified", is_seed: false }),
  openIdentityCheckOrSay: (...a: unknown[]) => S.openId(...a),
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({ usePayoutSetupHireStatus: () => ({ settled: true }) }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: vi.fn(), loading: false }) }));

function chain() {
  const self: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "or", "in", "neq", "order", "limit", "update"]) self[m] = () => self;
  self.maybeSingle = () => Promise.resolve({ data: { auto_release_on_complete: false }, error: null });
  self.single = () => Promise.resolve({ data: null, error: null });
  self.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null, count: 2 });
  return self;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => chain(),
    functions: { invoke: (...a: unknown[]) => S.invoke(...a) },
    rpc: async () => ({ data: null, error: null }),
    auth: { getUser: async () => ({ data: { user: null } }) },
  },
}));
vi.mock("sonner", () => ({ toast: S.toast }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/successMoment", () => ({ fireSuccessMoment: vi.fn(), SUCCESS_MOMENT_LIFETIME_MS: 0 }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/lib/pushPermissionNudge", () => ({ usePushPermissionNudge: () => vi.fn() }));
vi.mock("@/hooks/useStripeConnectCheck", () => ({
  useStripeConnectCheck: () => ({ checkHelperAwardEligibility: async () => ({ ok: true }) }),
}));
vi.mock("@/components/job-card/activityActions/useOptimisticJobCache", () => ({
  useOptimisticJobCache: () => ({ optimisticallyPatchJob: () => undefined, rollbackActivity: vi.fn() }),
}));

vi.mock("@/components/job-card/activityActions/useApplicantsState", () => ({
  useApplicantsState: () => ({
    selectedJob: null, setSelectedJob: vi.fn(),
    applications: [], setApplications: vi.fn(),
    applicationsLoading: false, applicationsError: null,
    inlineApplicants: {}, setInlineApplicants: vi.fn(),
    loadingApplicants: {}, applicantErrors: {},
    loadApplications: vi.fn(), loadInlineApplicants: vi.fn(),
  }),
}));

import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { PaymentHeldDialog } from "@/components/job-card/PaymentHeldDialog";
import { useActivityActions } from "@/components/job-card/useActivityActions";
import type { Job } from "@/components/job-card/activityConstants";
import { EarningsToolsMenu } from "@/components/profile/earningsTab/EarningsToolsMenu";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { safeStorage } from "@/lib/safeStorage";

const ID_LINE = "Before you head out, Stripe also checks a photo ID and a selfie. It takes about 2 minutes, once.";

describe("Q3-06 review: JOB-176 / FTU-0317 / FTU-1435, the ID step after a job hire", () => {
  beforeEach(() => {
    S.needsId = true;
    S.openId.mockReset();
  });

  it("JOB-176: You're hired names the ID step with its own Verify, which opens the ID check, then closes the dialog", () => {
    const order: string[] = [];
    const onOpenChange = vi.fn((o: boolean) => { order.push(`open:${o}`); });
    S.openId.mockImplementation(() => { order.push("id"); });
    render(<HiredPayoutSetupDialog open onOpenChange={onOpenChange} />);
    expect(screen.getByText(ID_LINE)).toBeTruthy();
    // The bank button is still the main one; Verify is its own.
    expect(screen.getByRole("button", { name: /Finish payout setup/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Verify my ID" }));
    expect(S.openId).toHaveBeenCalledWith("accept");
    // Q3-06 review 2: the ID sheet is open before the dialog closes, so the host's close handler sees it and holds
    // the "You're hired" steps until it is closed (q3-06-review2.test.tsx renders the two together).
    expect(order).toEqual(["id", "open:false"]);
  });

  it("FTU-0317: a verified Helpr sees no ID step", () => {
    S.needsId = false;
    render(<HiredPayoutSetupDialog open onOpenChange={vi.fn()} />);
    expect(screen.queryByText(ID_LINE)).toBeNull();
    expect(screen.queryByRole("button", { name: "Verify my ID" })).toBeNull();
  });

  it("FTU-1435: a delivery keeps its own words (its gate asks for the ID at the take)", () => {
    render(<HiredPayoutSetupDialog open kind="delivery" onOpenChange={vi.fn()} />);
    expect(screen.queryByText(ID_LINE)).toBeNull();
  });

  it("JOB-176: the You're hired steps list the ID check before I'm on my way, only when still needed", () => {
    const { unmount } = render(<PaymentHeldDialog side="helpr" onClose={vi.fn()} />);
    const id = screen.getByText("Verify your ID with Stripe");
    const otw = screen.getByText("Tap \"I'm on my way\" when you leave");
    expect(id.compareDocumentPosition(otw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    S.needsId = false;
    render(<PaymentHeldDialog side="helpr" onClose={vi.fn()} />);
    expect(screen.queryByText("Verify your ID with Stripe")).toBeNull();
  });

  it("JOB-176: the new ID words have Spanish", () => {
    for (const k of ["dpo.hiredId.line", "dpo.hiredId.verify", "dpo.hiredId.step", "dpo.hiredId.stepDetail"] as const) {
      expect(esDeclPayout[k], k).toBeTruthy();
      expect(esDeclPayout[k], k).not.toBe(enDeclPayout[k]);
    }
    expect(enDeclPayout["dpo.hiredId.line"]).toBe(ID_LINE);
  });
});

describe("Q3-06 review: FTU-0431, Turn it on moves in the app", () => {
  it("the one-time toast's action calls navigate('/profile?tab=auto_tip'), never a page load", async () => {
    safeStorage.removeItem("helpr_instant_release_offered");
    S.invoke.mockResolvedValue({ data: { success: true, bothDone: false }, error: null });
    const navigate = vi.fn();
    const { result } = renderHook(() =>
      useActivityActions({
        user: { id: "poster-1" } as unknown as Parameters<typeof useActivityActions>[0]["user"],
        postedJobs: [{ id: "job-1", helper_id: "helper-1", customer_id: "poster-1" } as unknown as Job],
        appliedApps: [],
        refresh: async () => undefined,
        setStatusFilter: vi.fn(),
        navigate,
      }),
    );
    await act(async () => { await result.current.completeJob("job-1"); });
    await waitFor(() => expect(S.toast).toHaveBeenCalledWith("Want us to approve finished jobs for you?", expect.anything()));
    const opts = S.toast.mock.calls.find((c) => c[0] === "Want us to approve finished jobs for you?")?.[1] as {
      action: { label: string; onClick: () => void };
    };
    expect(opts.action.label).toBe("Turn it on");
    opts.action.onClick();
    // navigate and the page-load fallback are an if/else: navigate called means no reload.
    expect(navigate).toHaveBeenCalledWith("/profile?tab=auto_tip");
  });
});

describe("Q3-06 review: Spanish for the new money words, and the CSV year", () => {
  it("After a job, the toast and the payouts CSV error have Spanish keys", () => {
    const keys = [
      "mny.at.notSaved", "mny.at.saveTip", "mny.at.savePercent", "mny.at.saveFixed", "mny.at.instantTitle",
      "mny.at.instantDesc", "mny.at.toastTitle", "mny.at.toastBody", "mny.at.toastAction", "mny.csv.failTitle", "mny.csv.failBody",
    ] as const;
    for (const k of keys) {
      expect(esMoneyPages[k], k).toBeTruthy();
      expect(esMoneyPages[k], `${k} still English`).not.toBe(enMoneyPages[k]);
      expect((esMoneyPages[k].match(/\{\w+\}/g) ?? []).sort(), k).toEqual((enMoneyPages[k].match(/\{\w+\}/g) ?? []).sort());
    }
  });

  it("the plain CSV item names its year beside last year's", async () => {
    render(
      <EarningsToolsMenu onExportPdf={vi.fn()} onExportCsv={vi.fn()} onExportCsvLastYear={vi.fn()} lastYear={2025} thisYear={2026} onNavigatePayment={vi.fn()} hasExportable />,
    );
    const gear = screen.getByRole("button", { name: "Money tools" });
    await act(async () => { fireEvent.keyDown(gear, { key: "Enter" }); });
    expect(await screen.findByText("Download 2026 payouts (CSV)")).toBeTruthy();
    expect(screen.getByText("Download 2025 payouts (CSV)")).toBeTruthy();
    expect(screen.queryByText("Download payouts (CSV)")).toBeNull();
  });
});

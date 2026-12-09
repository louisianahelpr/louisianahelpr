/**
 * Fix queue 12-03, packet Q3-06, reviewer's second round.
 *
 * JOB-176 (+FTU-0317, FTU-1435): "Verify my ID" on "You're hired. Set up payouts" closed the dialog first, and
 *   closing it opened the "You're hired" steps sheet in the same tick, so the steps sheet sat on top of the ID
 *   sheet. Verify now opens the ID sheet first, and the steps sheet (and the one-time phone ask) wait until the ID
 *   sheet is closed.
 * V-333 / FTU-0431: the After a job setting and its one-time toast promised the Helpr Guarantee on every job. The
 *   terms give it on a one-Helpr job, so both say so, with the window from GUARANTEE_RULES.claimWindowHours.
 * Review note: after "Show older", a refresh that brings in a new payout moved the newest-20 page, and the old 20th
 *   payout showed in neither list. The older rows start over when the newest page changes.
 *
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | onClick={() => { openIdentityCheckOrSay("accept"); onOpenChange(false); }} | onClick={() => { onOpenChange(false); openIdentityCheckOrSay("accept"); }}
 * @mutate src/components/job-card/ActivityOfferDialogs.tsx | whenIdentitySheetClosed(() => actions.setPaymentHeldSide("helpr")); | actions.setPaymentHeldSide("helpr");
 * @mutate src/components/job-card/ActivityOfferDialogs.tsx | !actions.hiredPayout?.open && !idSheet.open && ( | !actions.hiredPayout?.open && (
 * @mutate src/pages/profile/PayoutHistory.tsx |     setOlder(null);\n    setOlderState("idle"); |     void 0;
 * @mutate src/pages/profile/PayoutHistory.tsx |       if (pageKeyRef.current !== at) return;\n      setOlder( |       setOlder(
 * @mutate src/lib/i18n/enMoneyPages.ts | "mny.at.toastBody": "When your Helpr marks a job done with photo proof, we approve it for you right away. On a one-Helpr job, you | "mny.at.toastBody": "When your Helpr marks a job done with photo proof, we approve it for you right away. You
 * @mutate src/lib/i18n/esMoneyPages.ts | "mny.at.instantDesc": "Cuando su Helpr marca el trabajo como hecho con fotos de prueba, lo aprobamos por usted enseguida. En un trabajo de un solo Helpr, todavía | "mny.at.instantDesc": "Cuando su Helpr marca el trabajo como hecho con fotos de prueba, lo aprobamos por usted enseguida. Todavía
 * @mutate src/lib/guarantee/rules.ts |   claimWindowHours: 48, |   claimWindowHours: 72,
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import type { StripePayout, StripePayoutData } from "@/components/profile/earningsTab/types";

const S = vi.hoisted(() => ({
  older: vi.fn(),
  earnings: { stripeData: null as StripePayoutData | null },
}));

vi.mock("@/lib/identityCheck", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  needsIdentityCheck: () => true,
  useMyIdentityProfile: () => ({ idv_status: null, is_seed: false }),
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: vi.fn(), loading: false }) }));
vi.mock("@/components/notificationPreferences/SmsPhonePrompt", () => ({ SmsPhonePrompt: () => <div data-testid="sms-prompt" /> }));
vi.mock("@/components/whatNext/HelperDoneWhatNext", () => ({ HelperDoneWhatNextHost: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, loading: false }) }));
vi.mock("@/components/profile/earningsTab/useEarningsData", () => ({
  useEarningsData: () => ({ stripeData: S.earnings.stripeData, stripeLoading: false, stripeError: null, refreshing: false, handleRefresh: vi.fn() }),
}));
vi.mock("@/components/profile/earningsTab/payoutPagesRead", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchOlderPayouts: (...a: unknown[]) => S.older(...a),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.then = (resolveFn: (v: unknown) => void) => resolveFn({ data: [], error: null });
  return { supabase: { from: () => chain, rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) } } };
});

const { ActivityOfferDialogs } = await import("@/components/job-card/ActivityOfferDialogs");
const { closeIdentityCheck, useIdentityCheckSheet } = await import("@/lib/identityCheck");
const { setIdentityCheckOn } = await import("@/lib/identityCheckSwitch");
const { default: PayoutHistory } = await import("@/pages/profile/PayoutHistory");
const { enMoneyPages } = await import("@/lib/i18n/enMoneyPages");
const { esMoneyPages } = await import("@/lib/i18n/esMoneyPages");
const { GUARANTEE_RULES } = await import("@/lib/guarantee/rules");
const { GUARANTEE_PROMISE_BODY } = await import("@/lib/guarantee/promiseCopy");

type Actions = Parameters<typeof ActivityOfferDialogs>[0]["actions"];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

function IdSheetProbe() {
  return useIdentityCheckSheet().open ? <div data-testid="id-sheet" /> : null;
}

function Harness({ sides }: { sides: (string | null)[] }) {
  const [side, setSide] = useState<"helpr" | "poster" | null>(null);
  const [hired, setHired] = useState(true);
  const actions = {
    awardBlockReason: null,
    paymentHeldSide: side,
    paymentHeldWho: { name: null, dateNeeded: null, jobId: "j1" },
    setPaymentHeldSide: (s: "helpr" | "poster" | null) => { sides.push(s); setSide(s); },
    hiredPayout: { open: hired, close: () => setHired(false), offer: vi.fn() },
  } as unknown as Actions;
  return (
    <>
      <ActivityOfferDialogs actions={actions} />
      <IdSheetProbe />
    </>
  );
}

afterEach(() => { cleanup(); closeIdentityCheck(); setIdentityCheckOn(false); });

describe("JOB-176 / FTU-0317 / FTU-1435: Verify never stacks the ID sheet with the You're hired steps", () => {
  it("Verify opens the ID sheet alone; the steps sheet opens once the ID sheet is closed", async () => {
    setIdentityCheckOn(true);
    const sides: (string | null)[] = [];
    render(<MemoryRouter><Harness sides={sides} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Verify my ID" }));
    await settle();
    expect(screen.getByTestId("id-sheet")).toBeTruthy();
    // The hired dialog is gone, and neither the steps sheet nor the phone ask sits on the ID sheet.
    expect(screen.queryByRole("button", { name: "Verify my ID" })).toBeNull();
    expect(screen.queryByTestId("what-next-sheet")).toBeNull();
    expect(screen.queryByTestId("sms-prompt")).toBeNull();
    expect(sides).toEqual([]);
    act(() => { closeIdentityCheck(); });
    await settle();
    expect(screen.queryByTestId("id-sheet")).toBeNull();
    expect(sides).toEqual(["helpr"]);
    expect(screen.getByTestId("what-next-sheet")).toBeTruthy();
  });

  it("Later still opens the steps sheet at once (no ID sheet open)", async () => {
    setIdentityCheckOn(true);
    const sides: (string | null)[] = [];
    render(<MemoryRouter><Harness sides={sides} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Later" }));
    await settle();
    expect(sides).toEqual(["helpr"]);
    expect(screen.getByTestId("what-next-sheet")).toBeTruthy();
    expect(screen.queryByTestId("id-sheet")).toBeNull();
  });
});

describe("V-333 / FTU-0431: the After a job words promise the guarantee only where the terms give it", () => {
  const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
  it("both English sentences scope it to a one-Helpr job and take the window from GUARANTEE_RULES", () => {
    // The terms' own promise is one-Helpr jobs only; these words may not say more.
    expect(GUARANTEE_PROMISE_BODY).toContain("If a one-Helpr job");
    const keys = ["mny.at.instantDesc", "mny.at.toastBody"] as const;
    expect(keys.length).toBeGreaterThan(1);
    for (const k of keys) {
      expect(enMoneyPages[k], k).toContain("On a one-Helpr job, you still have {hours} hours to tell us if something wasn't done right. That's the Helpr Guarantee.");
      expect(esMoneyPages[k], k).toContain("En un trabajo de un solo Helpr, todavía tiene {hours} horas");
      expect(`${enMoneyPages[k]} ${esMoneyPages[k]}`, k).not.toMatch(/\b48\b/);
    }
    for (const f of ["src/pages/profile/AutoTip.tsx", "src/components/job-card/activityActions/useLifecycleHandlers.ts"]) {
      const src = code(f);
      expect(src, f).toContain("On a one-Helpr job, you still have ${GUARANTEE_RULES.claimWindowHours} hours to tell us if something wasn't done right. That's the Helpr Guarantee.");
      expect(src, f).toContain("{ hours: GUARANTEE_RULES.claimWindowHours }");
      expect(src, f).not.toMatch(/\b48 hours\b/);
    }
    expect(GUARANTEE_RULES.claimWindowHours).toBe(48);
  });
});

describe("Review note: Payout history after Show older and a refresh", () => {
  const p = (n: number): StripePayout => ({
    id: `po_${n}`, amount: 1000 + n, currency: "usd", status: "paid", arrival_date: 1_790_000_000 + n * 86_400, method: "standard", created: 1_790_000_000 + n * 86_400, description: null,
  });
  const page = (from: number) => Array.from({ length: 20 }, (_, i) => p(from - i));
  const wrap = () => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile?tab=payout_history"]}><PayoutHistory /></MemoryRouter>
    </QueryClientProvider>
  );
  const ids = () => Array.from(document.querySelectorAll("[data-payout-item]")).map((e) => e.getAttribute("data-payout-item"));
  beforeEach(() => { S.older.mockReset(); });

  it("a new payout after Show older starts the older rows over, so no payout goes missing", async () => {
    S.earnings.stripeData = { connected: true, payouts_enabled: true, available: [], pending: [], payouts: page(40), has_more: true };
    S.older.mockResolvedValue({ payouts: page(20), hasMore: true });
    const r = render(wrap());
    fireEvent.click(screen.getByRole("button", { name: /Show older/ }));
    await waitFor(() => expect(ids()).toHaveLength(40));
    expect(S.older).toHaveBeenCalledWith("po_21");
    // Pull to refresh: payout 41 arrives, so the newest 20 are now 41..22 and payout 21 falls off that page.
    S.earnings.stripeData = { ...S.earnings.stripeData, payouts: page(41) };
    r.rerender(wrap());
    await settle();
    const shown = ids();
    expect(shown).toHaveLength(20);
    expect(shown[0]).toBe("po_41");
    // Show older again reads from the new page's last row, so payout 21 comes back.
    S.older.mockResolvedValue({ payouts: page(21), hasMore: true });
    fireEvent.click(screen.getByRole("button", { name: /Show older/ }));
    await waitFor(() => expect(ids()).toContain("po_21"));
    expect(S.older).toHaveBeenLastCalledWith("po_22");
  });

  it("an older page that lands after the newest page changed is dropped", async () => {
    S.earnings.stripeData = { connected: true, payouts_enabled: true, available: [], pending: [], payouts: page(40), has_more: true };
    let land: (v: { payouts: StripePayout[]; hasMore: boolean }) => void = () => {};
    S.older.mockImplementation(() => new Promise((r) => { land = r; }));
    const r = render(wrap());
    fireEvent.click(screen.getByRole("button", { name: /Show older/ }));
    S.earnings.stripeData = { ...S.earnings.stripeData, payouts: page(41) };
    r.rerender(wrap());
    await settle();
    await act(async () => { land({ payouts: page(20), hasMore: true }); });
    await settle();
    expect(ids()).toHaveLength(20);
    expect(ids()).not.toContain("po_20");
  });
});

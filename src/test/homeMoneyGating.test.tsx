/**
 * Home's money tiles show a number or nothing (spec v2 §1.5, §5.3): no tile
 * while a read is loading, when it FAILED (a failed read is not $0), at $0,
 * and no "Coming to you" until the one-time setup fee is known (else the
 * figure flashes $2 too high). The data hooks are stubbed here; the money
 * rules themselves are proven on real rows in homeMoneyTiles.test.tsx.
 *
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   if (profile && feeKnown && earnings.data && !earnings.isError) { |   if (profile && earnings.data) {
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   if (spend.data && !spend.isError) { |   if (spend.data) {
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |     if (h.cents > 0) held = { ...h, only: null }; |     held = { ...h, only: null };
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |     if (c.cents > 0) coming = { |     coming = {
 * @mutate src/hooks/useFirstPayoutFee.ts |   return profile.onboarding_fee_paid === true \|\| fee.isSuccess; |   return profile.onboarding_fee_paid === true \|\| !fee.isPending;
 * @mutate src/hooks/useOnboardingFee.ts |       const data = unwrap(res); |       const data = res.error ? null : res.data;
 * @mutate src/pages/home/homeDashboard/homeMoney.ts | hasPayoutAccount: !!profile.stripe_account_id, payoutsOff | hasPayoutAccount: true, payoutsOff
 * @mutate src/pages/home/homeDashboard/homeMoney.ts | payoutsOff: !!profile.stripe_account_id && profile.stripe_payouts_enabled !== true | payoutsOff: false
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   const failed = !!uid && (spend.isError \|\| earnings.isError); |   const failed = false;
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |     if (st.waitingCents > 0 \|\| st.disputeCents > 0 \|\| st.inProgressCents > 0) stack = st; |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const state = vi.hoisted(() => ({
  profile: { subscription_tier: "free", subscription_expires_at: null, onboarding_fee_paid: true } as Record<string, unknown> | null,
  earnings: { data: undefined as unknown, isError: false },
  spend: { data: undefined as unknown, isError: false },
  feePending: false,
  feeFailed: false,
}));
// The held tile reads the Helpr's name with its own small query (get_safe_profiles); not what this test is about.
vi.mock("@tanstack/react-query", async (orig) => ({ ...(await orig<object>()), useQuery: () => ({ data: undefined }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u" }, profile: state.profile }) }));
vi.mock("@/hooks/useProfileTabData", () => ({ useProfileEarnings: () => state.earnings }));
vi.mock("@/components/profile/earningsTab/usePosterSpendData", () => ({ usePosterSpendData: () => state.spend }));
vi.mock("@/hooks/useOnboardingFee", () => ({
  useOnboardingFeeCents: () => (state.feePending || state.feeFailed ? null : 200),
  useOnboardingFeeQuery: () => ({
    isPending: state.feePending,
    isSuccess: !state.feePending && !state.feeFailed,
    isError: state.feeFailed,
    data: state.feePending || state.feeFailed ? undefined : 200,
  }),
}));

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import type { User } from "@supabase/supabase-js";

const user = { id: "u" } as User;
// A payout date still ahead of the clock (a fixed date became the past at 15:00Z on 2026-10-23 and turned
// this red: the tile only shows dates still ahead).
const AHEAD = new Date(Date.now() + 3 * 864e5).toISOString();
const approved = { id: "a", status: "completed", payment_status: "payout_pending", budget: 50, payout_scheduled_at: AHEAD };
const hired = { id: "p", status: "accepted", payment_status: "escrow", stripe_payment_intent_id: "pi", budget: 40, customer_fee_amount: 1.5 };
const spendOf = (jobs: unknown[]) => ({ jobs, refunds: [], gifts: [], tips: [], blockFees: [] });

beforeEach(() => {
  state.profile = { subscription_tier: "free", subscription_expires_at: null, onboarding_fee_paid: true, stripe_account_id: "acct_x", stripe_payouts_enabled: true };
  state.earnings = { data: { jobs: [approved], tips: [] }, isError: false };
  state.spend = { data: spendOf([hired]), isError: false };
  state.feePending = false;
  state.feeFailed = false;
});

describe("F266a: the Money page's stack comes from the same earnings read", () => {
  it("a job waiting for approval and one in a dispute fill the stack; none leaves it out", () => {
    const waiting = { id: "w", status: "in_progress", payment_status: "escrow", budget: 100, helper_fee_percent: 10, helper_completed_at: "2026-11-10T18:00:00Z", poster_completed_at: null };
    const disputed = { id: "d", status: "disputed", payment_status: "escrow", budget: 200, helper_fee_percent: 10 };
    state.earnings = { data: { jobs: [approved, waiting, disputed], tips: [] }, isError: false };
    expect(renderHook(() => useHomeMoney(user)).result.current.stack).toEqual({ waitingCents: 8800, disputeCents: 17600, inProgressCents: 0 }); // priced as On its way is (the viewer's tier fee)
    state.earnings = { data: { jobs: [approved], tips: [] }, isError: false };
    expect(renderHook(() => useHomeMoney(user)).result.current.stack).toBeUndefined();
  });
});

describe("Home money tiles: a real number or no tile", () => {
  it("both reads in: both tiles", () => {
    const m = renderHook(() => useHomeMoney(user)).result.current;
    expect(m.coming?.cents).toBeGreaterThan(0);
    expect(m.coming?.at).toBe(AHEAD);
    expect(m.held).toEqual({ cents: 4150, jobs: 1, only: null });
  });

  it("loading: no tiles", () => {
    state.earnings = { data: undefined, isError: false };
    state.spend = { data: undefined, isError: false };
    expect(renderHook(() => useHomeMoney(user)).result.current).toEqual({ coming: null, held: null, pending: true, failed: false }); // still loading: Home holds the strip's room (Q2706)
  });

  it("a failed read (even with old data cached) is not $0 and not a stale figure: no tile", () => {
    state.earnings = { data: { jobs: [approved], tips: [] }, isError: true };
    state.spend = { data: spendOf([hired]), isError: true };
    expect(renderHook(() => useHomeMoney(user)).result.current).toEqual({ coming: null, held: null, pending: false, failed: true }); // a failed read is an answer: nothing held
  });

  it("$0: no tile", () => {
    state.earnings = { data: { jobs: [{ ...approved, payment_status: "released" }], tips: [] }, isError: false };
    state.spend = { data: spendOf([{ ...hired, status: "open" }]), isError: false };
    expect(renderHook(() => useHomeMoney(user)).result.current).toEqual({ coming: null, held: null, pending: false, failed: false });
  });

  it("setup fee still owed and its amount not loaded yet: no Coming to you (it would read $2 high)", () => {
    state.profile = { subscription_tier: "free", subscription_expires_at: null, onboarding_fee_paid: false, stripe_account_id: "acct_x", stripe_payouts_enabled: true };
    state.feePending = true;
    expect(renderHook(() => useHomeMoney(user)).result.current.coming).toBeNull();
    state.feePending = false;
    // Known now: the fee comes off once ($44 - $2).
    expect(renderHook(() => useHomeMoney(user)).result.current.coming?.cents).toBe(4200);
  });

  it("the setup-fee read FAILED: not an answer, so still no Coming to you (lh-money-escrow, 2026-10-20)", () => {
    state.profile = { subscription_tier: "free", subscription_expires_at: null, onboarding_fee_paid: false, stripe_account_id: "acct_x", stripe_payouts_enabled: true };
    state.feeFailed = true;
    expect(renderHook(() => useHomeMoney(user)).result.current.coming).toBeNull();
  });

  it("the fee read THROWS on failure, so a failed read is isError, never a success with no fee", () => {
    const feeSrc = blankComments(readFileSync(resolve(__dirname, "../hooks/useOnboardingFee.ts"), "utf8"));
    expect(feeSrc).toMatch(/export function useOnboardingFeeQuery\((?:enabled = true)?\)/);
    expect(feeSrc).toMatch(/const res = await supabase\.rpc\("get_public_platform_settings"\);\s*if \(res\.error\) report\([^;]*\);\s*const data = unwrap\(res\);/);
  });

  it("no payout account: the tile knows, so it never names a wallet date", () => {
    state.profile = { subscription_tier: "free", subscription_expires_at: null, onboarding_fee_paid: true, stripe_account_id: null };
    expect(renderHook(() => useHomeMoney(user)).result.current.coming?.hasPayoutAccount).toBe(false);
  });

  it("JOB-332: an account with payouts off is flagged, so the tile names no wallet date", () => {
    state.profile = { subscription_tier: "free", subscription_expires_at: null, onboarding_fee_paid: true, stripe_account_id: "acct_x", stripe_payouts_enabled: false };
    const c = renderHook(() => useHomeMoney(user)).result.current.coming;
    expect(c?.hasPayoutAccount).toBe(true);
    expect(c?.payoutsOff).toBe(true);
    state.profile = { ...state.profile, stripe_payouts_enabled: true };
    expect(renderHook(() => useHomeMoney(user)).result.current.coming?.payoutsOff).toBe(false);
  });
});

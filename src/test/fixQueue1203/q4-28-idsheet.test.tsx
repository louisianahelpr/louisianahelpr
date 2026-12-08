/**
 * Fix queue 1203, packet Q4-28 (ID sheet half), FTU-0746 (same problem FTU-1458).
 *
 * Back from Stripe (?idv=complete) before the webhook lands, the profile still says 'pending' and the sheet said
 * "Finish your ID check" with Continue. Now a 'pending' check on Stripe's return reads as "Stripe is checking your ID",
 * the open sheet re-reads every 3 s while Stripe is checking, and the server's { processing: true } answer shows the
 * checking view.
 *
 * @mutate src/components/identity/IdentityCheckSheet.tsx |       setBackFromStripe(true); |
 * @mutate src/components/identity/IdentityCheckSheet.tsx |       void refresh();\n      if (ticks >= IDV_POLL_TICKS) | \n      if (ticks >= IDV_POLL_TICKS)
 * @mutate src/components/identity/IdentityCheckSheet.tsx |       if (data?.processing) { |       if (false) {
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";

const state = {
  profile: { idv_status: "pending" as string | null, updated_at: null as string | null },
  invoke: vi.fn(),
  refresh: vi.fn(async () => {}),
};

vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return {
    supabase: {
      from: () => chain,
      functions: { invoke: (...a: unknown[]) => state.invoke(...a) },
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    },
  };
});
const stableUser = { id: "u1" };
const stableRefresh = () => state.refresh();
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: stableUser, profile: state.profile, refresh: stableRefresh }),
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { IdentityCheckHost } from "@/components/identity/IdentityCheckSheet";
import { closeIdentityCheck, openIdentityCheck } from "@/lib/identityCheck";

const CHECKING = "Stripe is checking your ID";
const CONTINUE = "Finish your ID check";

beforeEach(() => {
  setIdentityCheckOn(true);
  state.invoke.mockReset();
  state.refresh.mockClear();
  state.profile = { idv_status: "pending", updated_at: null };
});
afterEach(() => {
  act(() => closeIdentityCheck());
  setIdentityCheckOn(false);
  vi.useRealTimers();
});

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <IdentityCheckHost />
    </MemoryRouter>,
  );
}

describe("FTU-0746 / FTU-1458: the ID sheet right after Stripe", () => {
  it("FTU-0746: back from Stripe with the profile still 'pending', the sheet says Stripe is checking, not Finish", async () => {
    renderAt("/jobs?idv=complete");
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(CHECKING)).toBeTruthy();
    expect(screen.queryByText(CONTINUE)).toBeNull();
  });

  it("FTU-0746: opened any other way, a 'pending' check is still one to finish (the override is only for the return)", async () => {
    renderAt("/jobs");
    act(() => { openIdentityCheck("general"); });
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(CONTINUE)).toBeTruthy();
  });

  it("FTU-0746: while Stripe is checking, the open sheet re-reads every 3 s and stops after a minute", async () => {
    vi.useFakeTimers();
    state.profile = { idv_status: "processing", updated_at: null };
    renderAt("/jobs");
    act(() => { openIdentityCheck("general"); });
    const before = state.refresh.mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(9_000); });
    expect(state.refresh.mock.calls.length - before).toBe(3);
    await act(async () => { vi.advanceTimersByTime(120_000); });
    expect(state.refresh.mock.calls.length - before).toBe(20);
  });

  it("FTU-0746: Continue that the server answers with processing shows the checking view", async () => {
    state.invoke.mockResolvedValue({ data: { processing: true }, error: null });
    renderAt("/jobs");
    act(() => { openIdentityCheck("general"); });
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole("button", { name: "Continue with Stripe" }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByText(CHECKING)).toBeTruthy();
  });
});

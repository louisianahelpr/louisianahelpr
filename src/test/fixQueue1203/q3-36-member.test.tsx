/**
 * Fix queue 12-03, packet Q3-36 (review round), FTU-1633, the member's side.
 *
 * While a ban-review case is open, sweep_expired_auto_bans holds the
 * restriction by moving profiles.auto_suspended_until out one day on every run.
 * Showing that column would promise a new "tomorrow" every day. So a member
 * with an open case (my_ban_review_is_open() = true) reads "Our team is still
 * looking at your account" in the red banner and "Our team is reviewing your
 * account" on /account-banned, and no date. Without a case the date shows as before.
 *
 * @mutate src/pages/auth/AccountBanned.tsx |         {isTemp && !reviewOpen && formattedUntil && ( |         {isTemp && formattedUntil && (
 * @mutate src/components/StrikeBanner.tsx |               {reviewOpen\n | {false\n
 * @mutate src/hooks/useMyBanReviewOpen.ts |         if (live) setOpen({ userId, open: data === true }); |         if (live) setOpen({ userId, open: false });
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { rpcMock, currentUser } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  currentUser: {
    user: { id: "u-held", email: "held@example.com", identities: [{ provider: "email" }] },
    profile: { user_id: "u-held", ban_status: "temp_banned", auto_suspended_until: "" as string | null },
    isLoading: false,
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpcMock(...a),
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    functions: { invoke: vi.fn() },
    // user_bans (maybeSingle) and user_violations (awaited list, none here: the
    // hook alone says the case is open).
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () =>
              Object.assign(Promise.resolve({ data: [], error: null }), {
                maybeSingle: async () => ({ data: { ban_type: "temporary", reason: "Spam", expires_at: null }, error: null }),
              }),
          }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => currentUser }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import AccountBanned from "@/pages/auth/AccountBanned";
import StrikeBanner from "@/components/StrikeBanner";

const STILL_LOOKING = "Our team is still looking at your account. We’ll message you when it’s decided.";
// /account-banned draws the open-review line from accountBanned/banHistory (FTU-1632), with no "by <date>".
const REVIEW_NO_DATE = "Our team is reviewing your account. This can end in a permanent ban. If you think this is a mistake, contact support now.";

beforeEach(() => {
  rpcMock.mockReset();
  // The held date: the sweep set it to "tomorrow".
  currentUser.profile = {
    user_id: "u-held",
    ban_status: "temp_banned",
    auto_suspended_until: new Date(Date.now() + 86_400_000).toISOString(),
  };
});
afterEach(() => {
  cleanup();
  window.history.pushState({}, "", "/");
});

const renderBanned = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/account-banned"]}>
        <AccountBanned />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const renderBanner = () => {
  window.history.pushState({}, "", "/home");
  return render(
    <MemoryRouter initialEntries={["/home"]}>
      <StrikeBanner />
    </MemoryRouter>,
  );
};

describe("FTU-1633 a held member sees no moving date", () => {
  it("FTU-1633: /account-banned says the team is still deciding, with no 'Suspended until' date", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    renderBanned();
    expect(await screen.findByText(REVIEW_NO_DATE)).toBeInTheDocument();
    expect(screen.queryByText(/will decide by/)).toBeNull();
    expect(screen.queryByText("Suspended until")).toBeNull();
    expect(screen.queryByText(/regain access once the suspension period ends/)).toBeNull();
    expect(rpcMock).toHaveBeenCalledWith("my_ban_review_is_open");
  });

  it("FTU-1633 control: with no open case the date shows as before", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    renderBanned();
    expect(await screen.findByText("Suspended until")).toBeInTheDocument();
    expect(screen.queryByText(REVIEW_NO_DATE)).toBeNull();
  });

  it("FTU-1633: the red banner names no date for a held member", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    renderBanner();
    await waitFor(() => expect(document.querySelector(".strike-banner")?.textContent).toContain(STILL_LOOKING));
    expect(document.querySelector(".strike-banner")?.textContent).not.toMatch(/until /);
  });

  it("FTU-1633 control: the banner keeps its date when there is no open case", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    renderBanner();
    await waitFor(() => expect(rpcMock).toHaveBeenCalled());
    expect(document.querySelector(".strike-banner")?.textContent).toMatch(/until .+You can’t use your account until then\./);
  });

  it("FTU-1633: nobody but a temp-banned member is asked (no extra request on every page)", async () => {
    currentUser.profile = { user_id: "u-held", ban_status: "final_warning", auto_suspended_until: null };
    renderBanner();
    await new Promise((r) => setTimeout(r, 0));
    expect(rpcMock).not.toHaveBeenCalledWith("my_ban_review_is_open");
  });
});

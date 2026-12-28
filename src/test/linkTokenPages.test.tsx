/**
 * SEQ-01 (security audit 12-27): the pages behind emailed links still work once the token is held in memory and not in
 * the address (src/lib/linkSecrets.ts): opened, refreshed, and with a second link arriving while the page is on screen
 * (the iPhone app hands a link to the running app).
 *
 * @mutate src/pages/profile/giftCards/useGiftClaimAndReturn.ts |     const claimToken = new URLSearchParams(heldClaim ?? "").get("claim") ?? searchParams.get("claim"); |     const claimToken = searchParams.get("claim");
 * @mutate src/pages/auth/ResetPassword.tsx |   return <ResetPasswordForm key={tokenHash ?? "none"} linkToken={tokenHash} />; |   return <ResetPasswordForm linkToken={tokenHash} />;
 * @mutate src/pages/auth/ResetPassword.tsx |   const tokenHash = recoveryTokenHash(link ?? window.location.search); |   const tokenHash = recoveryTokenHash(window.location.search);
 * @mutate src/pages/auth/ResetPassword.tsx |     if (error && isAuthNetworkFailure(error)) { |     if (false) {
 * @mutate src/pages/auth/Unsubscribe.tsx |       spendLinkSecret("unsub"); | 
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtp = vi.fn();
const invoke = vi.fn();
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      verifyOtp: (...a: unknown[]) => verifyOtp(...a),
    },
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}));

import ResetPassword from "@/pages/auth/ResetPassword";
import Unsubscribe from "@/pages/auth/Unsubscribe";
import { GIFT_CLAIM_NOTICE, loginNotice } from "@/pages/auth/loginNotice";
import { useGiftClaimAndReturn } from "@/pages/profile/giftCards/useGiftClaimAndReturn";
import { cleanLandingAddress, heldLinkSecret, holdLinkSecrets, reloadLinkSecretsForTests } from "@/lib/linkSecrets";

const land = (address: string) => {
  window.history.replaceState(null, "", address);
  cleanLandingAddress();
  expect(window.location.search).not.toContain("tok-");
};
const reset = () => render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPassword /></MemoryRouter>);
const CONTINUE = { name: "Continue to set a new password" };

beforeEach(() => {
  verifyOtp.mockReset();
  invoke.mockReset();
  sessionStorage.clear();
  reloadLinkSecretsForTests();
});

describe("password reset", () => {
  it("the tap spends the held token, once; a refresh before it still works", async () => {
    verifyOtp.mockResolvedValue({ data: { session: { user: { email: "a@example.com" } } }, error: null });
    land("/reset-password?token_hash=tok-one-abc&type=recovery");
    reset().unmount();
    reloadLinkSecretsForTests(); // a refresh
    reset();
    fireEvent.click(await screen.findByRole("button", CONTINUE));
    await waitFor(() => expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "tok-one-abc", type: "recovery" }));
    expect(await screen.findByLabelText("New password")).toBeTruthy();
    expect(heldLinkSecret("auth")).toBeFalsy();
  });

  it("a dead link shows its message, then a newer link opened in the app starts over", async () => {
    verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { message: "Email link is invalid or has expired" } });
    land("/reset-password?token_hash=tok-one-abc&type=recovery");
    reset();
    fireEvent.click(await screen.findByRole("button", CONTINUE));
    expect(await screen.findByText(/This password-reset link has expired/)).toBeTruthy();
    act(() => { expect(holdLinkSecrets("/reset-password?token_hash=tok-two-abc&type=recovery")).toBe("/reset-password"); });
    verifyOtp.mockResolvedValueOnce({ data: { session: { user: { email: "a@example.com" } } }, error: null });
    fireEvent.click(await screen.findByRole("button", CONTINUE));
    await waitFor(() => expect(verifyOtp).toHaveBeenLastCalledWith({ token_hash: "tok-two-abc", type: "recovery" }));
  });

  it("a tap that never reached the server keeps the link", async () => {
    verifyOtp.mockResolvedValue({ data: { session: null }, error: { name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 } });
    land("/reset-password?token_hash=tok-one-abc&type=recovery");
    reset();
    fireEvent.click(await screen.findByRole("button", CONTINUE));
    await waitFor(() => expect(verifyOtp).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", CONTINUE)).toBeTruthy();
    expect(heldLinkSecret("auth")).toContain("tok-one-abc");
  });
});

describe("gift card claim", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/profile?tab=gift_card"]}>{children}</MemoryRouter></QueryClientProvider>
  );
  it("waits for the sign-in, then claims the held gift exactly once", async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    land("/profile?tab=gift_card&claim=tok-gift-1");
    const { rerender } = renderHook(({ userId }: { userId?: string }) => useGiftClaimAndReturn({ authLoading: !userId, userId }), { wrapper, initialProps: {} });
    expect(invoke).not.toHaveBeenCalled();
    rerender({ userId: "u1" });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("claim-gift-card", { body: { claim_token: "tok-gift-1" } }));
    await waitFor(() => expect(heldLinkSecret("gift")).toBeFalsy());
    rerender({ userId: "u1" });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("Log in still says a gift is waiting", () => {
    land(`/login?redirect=${encodeURIComponent("/profile?tab=gift_card&claim=tok-gift-1")}`);
    const redirect = new URLSearchParams(window.location.search).get("redirect");
    expect(redirect).toBe("/profile?tab=gift_card");
    const o = { oauthError: null, connect: null, signedOutForInactivity: false, arrivedFromSignup: false, bouncedFromGatedRoute: true, redirect };
    expect(loginNotice(o).notice).toBe(GIFT_CLAIM_NOTICE);
  });
});

describe("unsubscribe", () => {
  const e = btoa("nobody@example.com").replace(/=+$/, "");
  it("names the address after a refresh too", async () => {
    land(`/unsubscribe?e=${e}&sig=tok-sig-1&list=job_matches`);
    const page = <MemoryRouter initialEntries={["/unsubscribe"]}><Unsubscribe /></MemoryRouter>;
    render(page).unmount();
    reloadLinkSecretsForTests();
    render(page);
    expect((await screen.findAllByText(/nobody@example\.com/)).length).toBeGreaterThan(0);
  });
  it("forgets the signed link once a choice is made, and still offers Undo", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ status: "unsubscribed" }), { status: 200 }));
    try {
      land(`/unsubscribe?e=${e}&sig=tok-sig-1&list=job_matches`);
      render(<MemoryRouter initialEntries={["/unsubscribe"]}><Unsubscribe /></MemoryRouter>);
      fireEvent.click(await screen.findByRole("button", { name: "Turn off new-job emails" }));
      await waitFor(() => expect(heldLinkSecret("unsub")).toBeFalsy());
      expect((await screen.findAllByText(/nobody@example\.com/)).length).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/**
 * Fix queue 1203, Q1-20, FTU-0002 (app half): the AASA now opens /signup-pending?token_hash= in the iOS app, so the
 * "Confirm my email" tap can run INSIDE the app. The toast it shows used to say "Started in the Louisiana Helpr app or
 * another window? Open it and tap Log in.", which is nonsense in the app itself. In the app it now says only that the
 * email is confirmed and the person is logged in; in a browser the old words stay.
 *
 * @mutate src/pages/auth/SignupPending.tsx | confirmConsequential(isInNativeApp() ? | confirmConsequential(false ?
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));
const verifyOtpMock = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resend: vi.fn(),
      verifyOtp: (...a: unknown[]) => verifyOtpMock(...a),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
const navigateMock = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

import SignupPending from "@/pages/auth/SignupPending";

const LINK = "?token_hash=pkce_abc123&type=signup&from=app";
const renderLink = () =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/signup-pending", search: LINK }]}>
      <SignupPending />
    </MemoryRouter>,
  );
const setNative = (on: boolean) => {
  const w = window as { Capacitor?: { isNativePlatform: () => boolean } };
  if (on) w.Capacitor = { isNativePlatform: () => true };
  else delete w.Capacitor;
};

beforeEach(() => {
  toastFn.success.mockReset();
  navigateMock.mockReset();
  verifyOtpMock.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => {
  setNative(false);
  cleanup();
});

describe("FTU-0002: confirming inside the app", () => {
  it("FTU-0002: in the app the tap spends the token in the app's client, says 'logged in' and goes on into the app", async () => {
    setNative(true);
    renderLink();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm my email" }));
    await vi.waitFor(() => expect(toastFn.success).toHaveBeenCalled());
    expect(verifyOtpMock).toHaveBeenCalledWith({ token_hash: "pkce_abc123", type: "signup" });
    expect(toastFn.success.mock.calls[0][0]).toBe("Email confirmed. You’re logged in.");
    // No "Go back to the app" card inside the app: it navigates on.
    expect(navigateMock).toHaveBeenCalledWith("/home", { replace: true });
    expect(screen.queryByTestId("signup-pending-back-to-app")).toBeNull();
  });

  it("FTU-0002: in a browser the toast still names the app and the other window", async () => {
    renderLink();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm my email" }));
    await vi.waitFor(() => expect(toastFn.success).toHaveBeenCalled());
    expect(toastFn.success.mock.calls[0][0]).toMatch(/Started in the Louisiana Helpr app or another window\?/);
  });
});

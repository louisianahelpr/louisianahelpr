/**
 * SEC-05 (audit 12-25): after the right password, the 6-digit code is asked for on every page, and the two places that
 * start or need a fresh sign-in (Reset password, Delete my account) ask for it too, so nobody with two-step on is stuck.
 *
 * @mutate src/components/TwoStepGate.tsx |   return to ? <Navigate to={to} replace /> : <>{children}</>; |   return <>{children}</>;
 * @mutate src/pages/auth/ResetPassword.tsx |       const codeError = await giveTwoStepCode(code); |       const codeError = null as Error \| null;
 * @mutate src/components/profile/DeleteAccountReauth.tsx |     const res = twoStep ? await reauthWithTwoStep(code) : mode === "password" |     const res = mode === "password"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const token = (aal: string) => `h.${btoa(JSON.stringify({ aal }))}.s`;
const session = (aal: string, two: boolean) => ({ access_token: token(aal), user: { id: "me", email: "me@example.test", identities: [{ provider: "email" }], factors: two ? [{ id: "f1", status: "verified" }] : [] } });

const h = vi.hoisted(() => ({
  session: null as unknown,
  emit: [] as ((event: string, s: unknown) => void)[],
  verify: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: h.session }, error: null }),
      onAuthStateChange: (cb: (event: string, s: unknown) => void) => { h.emit.push(cb); return { data: { subscription: { unsubscribe: () => {} } } }; },
      updateUser: h.updateUser,
      signInWithPassword: h.signInWithPassword,
      signOut: async () => ({ error: null }),
      mfa: { listFactors: async () => ({ data: { totp: [{ id: "f1", status: "verified" }] }, error: null }), challengeAndVerify: h.verify },
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: (h.session as { user: unknown }).user }) }));
vi.mock("@/hooks/useCaptcha", () => ({ useCaptcha: () => ({ ref: { current: null }, run: (f: (t?: string) => unknown) => f() }) }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));

import { TwoStepGate } from "./TwoStepGate";
import ResetPassword from "@/pages/auth/ResetPassword";
import { useDeleteReauth } from "@/components/profile/DeleteAccountReauth";

const Where = () => { const l = useLocation(); return <p data-testid="at">{l.pathname + l.search}</p>; };
async function open(path: string, s: unknown) {
  h.session = s;
  for (const cb of h.emit) cb("SIGNED_IN", s); // the auth state is the page's, kept from one test to the next
  render(<MemoryRouter initialEntries={[path]}><TwoStepGate><Routes><Route path="*" element={<Where />} /></Routes></TwoStepGate><Where /></MemoryRouter>);
  await waitFor(() => expect(h.emit.length).toBeGreaterThan(0));
  await act(async () => { for (const cb of h.emit) cb("SIGNED_IN", s); });
}

beforeEach(() => { h.verify.mockReset().mockResolvedValue({ error: null }); h.updateUser.mockReset().mockResolvedValue({ error: null }); h.signInWithPassword.mockReset(); });
afterEach(cleanup);
const spot = () => screen.getAllByTestId("at").pop()!.textContent;

describe("TwoStepGate", () => {
  it("a session that owes the code is sent to Log in from any page, and the page is remembered", async () => {
    await open("/profile?tab=payouts", session("aal1", true));
    await waitFor(() => expect(spot()).toBe("/login?redirect=%2Fprofile%3Ftab%3Dpayouts"));
  });

  it("the code given, no two-step, and a guest all stay where they are", async () => {
    for (const s of [session("aal2", true), session("aal1", false), null]) {
      await open("/home", s);
      expect(spot()).toBe("/home");
      cleanup();
    }
  });
});

describe("the two forms that need the code themselves", () => {
  it("Reset password asks for the code, gives it first, then saves the password", async () => {
    h.session = session("aal1", true);
    window.history.replaceState(null, "", "/reset-password#type=recovery");
    render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPassword /></MemoryRouter>);
    const code = await screen.findByLabelText("Authentication code");
    const PASSWORD = "Qa#Helpr2026!x";
    fireEvent.change(screen.getByLabelText(/New password/i), { target: { value: PASSWORD } });
    fireEvent.change(screen.getByLabelText(/Confirm password/i), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: /Update password/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("6-digit code");
    expect(h.updateUser).not.toHaveBeenCalled();
    fireEvent.change(code, { target: { value: "123456" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Update password/i })); });
    expect(h.verify).toHaveBeenCalledWith({ factorId: "f1", code: "123456" });
    expect(h.updateUser).toHaveBeenCalledWith({ password: PASSWORD });
    window.history.replaceState(null, "", "/");
  });

  it("Delete my account takes the authenticator code, never a password that would start a new unfinished sign-in", async () => {
    h.session = session("aal2", true);
    let confirm: () => Promise<boolean> = async () => false;
    const Form = () => { const r = useDeleteReauth(false); confirm = r.confirm; return <>{r.fields}<p data-testid="ready">{String(r.ready)}</p></>; };
    render(<Form />);
    expect(screen.queryByLabelText("Your password")).toBeNull();
    fireEvent.change(screen.getByLabelText(/6-digit code/), { target: { value: "654321" } });
    expect(screen.getByTestId("ready").textContent).toBe("true");
    await act(async () => { expect(await confirm()).toBe(true); });
    expect(h.verify).toHaveBeenCalledWith({ factorId: "f1", code: "654321" });
    expect(h.signInWithPassword).not.toHaveBeenCalled();
    h.verify.mockResolvedValue({ error: new Error("Invalid TOTP code entered") });
    await act(async () => { expect(await confirm()).toBe(false); });
    expect(screen.getByRole("alert").textContent).toContain("That code didn");
  });

  it("a member without two-step still types a password there", () => {
    h.session = session("aal1", false);
    const Form = () => <>{useDeleteReauth(false).fields}</>;
    render(<Form />);
    expect(screen.getByLabelText("Your password")).toBeTruthy();
    expect(screen.queryByLabelText(/6-digit code/)).toBeNull();
  });
});

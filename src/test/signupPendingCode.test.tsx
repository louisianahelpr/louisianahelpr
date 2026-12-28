/**
 * GRO-04 (audit 2026-12-27): the sign-up email held only a link, which opens in another browser than Facebook's, where most
 * people sign up; 1 in 3 new email accounts was never confirmed. The email now shows the code Supabase makes with the
 * link, and "Check your email" takes it, so the person finishes where they are.
 *
 * @mutate src/pages/auth/signupPending/PendingCodeBox.tsx | token: code, type: "email" | token: "", type: "email"
 * @mutate src/pages/auth/signupPending/PendingCodeBox.tsx |   const closed = wrong >= MAX_TRIES; |   const closed = false;
 * @mutate src/pages/auth/signupPending/PendingCodeBox.tsx |       if (error.status === 429) setTrouble("limited"); |       if (false) setTrouble("limited");
 * @mutate src/pages/auth/SignupPending.tsx |   }, [navigate, codeDone]); |   }, [navigate]);
 * @mutate src/pages/auth/SignupPending.tsx | key={`${prefillEmail}:${sends}`} | key={prefillEmail}
 * @mutate supabase/functions/_shared/email-templates/signup.tsx | <Text className="e-h1" style={{ ...codeStyle, margin: '0 0 8px' }}>{token}</Text> |
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { SIGNUP_WORDS } from "../../supabase/functions/_shared/email-templates/authEmailWords";
import { blankComments } from "./helpers/blankNonCode";

const h = vi.hoisted(() => ({ verify: vi.fn(), resend: vi.fn(), session: null as unknown }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: false, error: null }),
    auth: {
      verifyOtp: (...a: unknown[]) => h.verify(...a),
      resend: (...a: unknown[]) => h.resend(...a),
      getSession: async () => ({ data: { session: h.session }, error: null }),
      refreshSession: async () => ({ data: {}, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));

import SignupPending from "@/pages/auth/SignupPending";

const EMAIL = "ann@example.com";
const WRONG = { error: { code: "otp_expired", status: 403, message: "Token has expired or is invalid" } };
const open = () =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/signup-pending", state: { email: EMAIL } }]}>
      <Routes>
        <Route path="/signup-pending" element={<SignupPending />} />
        <Route path="/home" element={<p>HOME</p>} />
      </Routes>
    </MemoryRouter>,
  );
const type = (code: string) => {
  fireEvent.change(screen.getByLabelText("Or type the code from the email"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
};

describe("GRO-04: the code from the email confirms the account on this page", () => {
  beforeEach(() => {
    h.session = null;
    h.verify.mockReset().mockResolvedValue(WRONG);
    h.resend.mockReset().mockResolvedValue({ error: null });
    localStorage.clear();
    sessionStorage.clear();
    setLang("en");
  });
  afterEach(cleanup);

  it("the right code goes to Supabase with the address, and the person is taken in at once", async () => {
    h.verify.mockImplementation(async () => {
      h.session = { user: { email: EMAIL, email_confirmed_at: "2026-12-28T00:00:00Z" } };
      return { error: null };
    });
    open();
    type("123 456"); // a pasted space is dropped
    // Well under the page's own 5-second check.
    expect(await screen.findByText("HOME", undefined, { timeout: 3000 })).toBeTruthy();
    expect(h.verify).toHaveBeenCalledWith({ email: EMAIL, token: "123456", type: "email" });
  });

  it("a wrong code says so; after 5 the box closes, and a new email opens it again", async () => {
    open();
    for (let n = 1; n <= 5; n++) {
      type("000000");
      await waitFor(() => expect(h.verify).toHaveBeenCalledTimes(n));
      if (n < 5) expect(await screen.findByText(/That code didn’t work\./)).toBeTruthy();
      if (n < 5) await waitFor(() => expect((screen.getByLabelText("Or type the code from the email") as HTMLInputElement).disabled).toBe(false));
    }
    expect(await screen.findByText(/too many tries/)).toBeTruthy();
    // Tapping the link spends the code too, so the way in is offered beside "that code didn't work".
    expect(document.querySelector("[data-pending-code-login]")?.getAttribute("href")).toBe("/login");
    expect(screen.getByText(/Already tapped the link\?/)).toBeTruthy();
    expect(screen.queryByLabelText("Or type the code from the email")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Resend" })); });
    expect(await screen.findByLabelText("Or type the code from the email")).toBeTruthy();
    expect(screen.queryByText(/too many tries/)).toBeNull();
  });

  it("Supabase's own limit, and a lost connection, are not called a wrong code", async () => {
    h.verify.mockResolvedValue({ error: { status: 429, message: "Request rate limit reached" } });
    open();
    type("123456");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/didn’t work/)).toBeNull();
    cleanup();
    h.verify.mockRejectedValue(new TypeError("Failed to fetch"));
    open();
    type("123456");
    expect(await screen.findByText(/Check your connection/)).toBeTruthy();
    expect(document.querySelector("[data-pending-code-login]")).toBeNull();
  });

  it("nothing is sent for a half-typed code, and the words are in Spanish too", async () => {
    open();
    type("12");
    expect(h.verify).not.toHaveBeenCalled();
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    open();
    expect(await screen.findByLabelText("O escriba el código del correo")).toBeTruthy();
  });

  it("the email shows the code the hook is given, and leaves the line out when there is none", () => {
    const tpl = blankComments(readFileSync("supabase/functions/_shared/email-templates/signup.tsx", "utf8"));
    expect(tpl).toMatch(/\{token && \([\s\S]*?\{w\.codeLead\}[\s\S]*?\{\{ \.\.\.codeStyle, margin: '0 0 8px' \}\}>\{token\}<\/Text>[\s\S]*?\{w\.codeSafe\}/);
    // An app that has not updated has no box yet, so the words say "if"; the button works everywhere.
    expect(SIGNUP_WORDS.en.codeLead).toMatch(/^If the page where you signed up has a box/);
    expect(SIGNUP_WORDS.es.codeLead).toMatch(/^Si la página/);
    expect(SIGNUP_WORDS.en.codeSafe).toBe("Never share this code. Nobody from Louisiana Helpr will call or text you for it.");
    expect(SIGNUP_WORDS.es.codeSafe).toMatch(/^Nunca comparta este código\./);
    const hook = blankComments(readFileSync("supabase/functions/auth-email-hook/index.ts", "utf8"));
    expect(hook).toContain("token: emailData.token,");
    expect(hook).not.toMatch(/console\.\w+\([^)]*emailData\.token\b/);
  });
});

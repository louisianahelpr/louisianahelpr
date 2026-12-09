/**
 * Fix queue 1203, Q1-20, the Sign up page itself (driven for real; only the network, toasts and analytics are stubbed).
 *
 * FTU-0140: a guest job sign-up (/signup?redirect=/jobs/<id>, never ?job=) put no job in the confirm link, so a link
 *   opened in another browser (Facebook's in-app browser to Safari) lost the job. The link now carries ?job=<id>.
 * FTU-1680: an email that already has a confirmed account got GoTrue's anti-enumeration answer (no error, a made-up
 *   user with no identities); complete-signup then said 401 "Invalid user", the raw words were toasted and the page
 *   said an email was sent. Nothing was sent. Both shapes now take the quiet path to Log in, the email carried.
 *
 * @mutate src/pages/auth/Signup.tsx | getSignupConfirmRedirect(peekJobIntent() ?? peekSignupRedirectJob(), | getSignupConfirmRedirect(peekJobIntent(),
 * @mutate src/pages/auth/Signup.tsx |       if (Array.isArray(identities) && identities.length === 0) { |       if (false) {
 * @mutate src/pages/auth/Signup.tsx |         if (isSignupUnknownAccount(completionErr)) { |         if (false) {
 *
 * Exec review 12-07 E11: the page said nothing about the confirm email until after "Create account". One line under
 *   the button now says a confirm link comes next (email sign-up only; it sits above "or" and the Apple/Google buttons).
 *
 * @mutate src/pages/auth/signup/SignupStep1.tsx | data-testid="signup-next-step">{t("signup.nextStep")}</p> | data-testid="signup-next-step"></p>
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const h = vi.hoisted(() => {
  const signUps: Array<{ email: string; options?: { emailRedirectTo?: string } }> = [];
  const completions: Array<Record<string, unknown>> = [];
  const mode = { identities: [{ id: "email" }] as unknown[] | undefined, completion: "ok" as "ok" | "invalid-user" };
  function chain(): unknown {
    const result = { data: [], error: null, count: 0 };
    const proxy: unknown = new Proxy({}, {
      get(_t, prop) {
        if (prop === "then") return (res: (v: unknown) => unknown) => Promise.resolve(result).then(res);
        if (prop === "single" || prop === "maybeSingle") return () => Promise.resolve({ data: null, error: null });
        if (typeof prop === "symbol") return undefined;
        return () => proxy;
      },
    });
    return proxy;
  }
  const supabase = {
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signUp: async (args: { email: string; options?: { emailRedirectTo?: string } }) => {
        signUps.push({ email: args.email, options: args.options });
        return { data: { user: { id: "10000000-0000-4000-8000-0000000000ee", identities: mode.identities }, session: null }, error: null };
      },
    },
    from: () => chain(),
    rpc: async () => ({ data: null, error: null }),
    functions: {
      invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
        if (name === "complete-signup") completions.push(opts.body);
        if (mode.completion === "invalid-user") {
          // supabase-js's FunctionsHttpError: the function's own body is on `context`.
          return { data: null, error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code", context: { json: async () => ({ error: "Invalid user" }) } } };
        }
        return { data: { success: true, referralRecorded: false }, error: null };
      },
    },
    storage: { from: () => ({ upload: async () => ({ data: { path: "p" }, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    channel: () => { const ch = { on: () => ch, subscribe: () => ch, unsubscribe: () => {} }; return ch; },
    removeChannel: () => {},
  };
  return { signUps, completions, mode, supabase };
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: h.supabase }));
vi.mock("@/lib/hibpCheck", () => ({ checkPasswordPwned: async () => 0 }));
vi.mock("@/lib/posthog", () => ({ captureEvent: vi.fn(), initPostHog: vi.fn() }));
vi.mock("@/lib/restInsert", () => ({ postRows: async () => 201 }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/signupLead", async (orig) => ({ ...(await orig<typeof import("@/lib/signupLead")>()), useSignupLeadCapture: () => () => {} }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: () => {} }));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
  Toaster: () => null,
}));

import Signup from "@/pages/auth/Signup";
import { clearPendingSignup, readPendingSignup } from "@/lib/pendingSignup";
import { toast } from "sonner";

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearPendingSignup();
  h.signUps.length = 0;
  h.completions.length = 0;
  h.mode.identities = [{ id: "email" }];
  h.mode.completion = "ok";
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.info).mockClear();
});

const PASSWORD = ["xupbav", "6tycqo", "hibmEd"].join("-");
const JOB = "3f1c2b9e-1111-4a2b-9c3d-0123456789ab";

function Landed() {
  const loc = useLocation();
  return <div data-testid="landed">{`${loc.pathname} ${JSON.stringify(loc.state)}`}</div>;
}

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/signup" element={<Signup />} />
        <Route path="/signup-pending" element={<Landed />} />
        <Route path="/login" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  );
}

const field = (id: string) => document.getElementById(id) as HTMLInputElement;
function fillAndSubmit() {
  fireEvent.change(field("firstName"), { target: { value: "Kay" } });
  fireEvent.change(field("lastName"), { target: { value: "Chain" } });
  fireEvent.change(field("email"), { target: { value: "kay.test@example.com" } });
  fireEvent.input(field("password"), { target: { value: PASSWORD } });
  fireEvent.click(field("policies"));
  fireEvent.click(screen.getByRole("button", { name: /^create account$/i }));
}

describe("FTU-0140: a guest job sign-up puts the job in the confirm link", () => {
  it("FTU-0140: /signup?redirect=/jobs/<uuid> sends emailRedirectTo with ?job=<uuid>", async () => {
    renderAt(`/signup?redirect=${encodeURIComponent(`/jobs/${JOB}`)}`);
    fillAndSubmit();
    expect((await screen.findByTestId("landed", undefined, { timeout: 4000 })).textContent).toContain("/signup-pending");
    expect(h.signUps).toHaveLength(1);
    const link = new URL(h.signUps[0].options!.emailRedirectTo!);
    expect(link.pathname).toBe("/signup-pending");
    expect(link.searchParams.get("job")).toBe(JOB);
  });

  it("FTU-0140: a sign-up with no job pending carries no ?job= (inventory floor)", async () => {
    renderAt("/signup");
    fillAndSubmit();
    await screen.findByTestId("landed", undefined, { timeout: 4000 });
    expect(new URL(h.signUps[0].options!.emailRedirectTo!).searchParams.get("job")).toBeNull();
  });
});

describe("FTU-1680: an email that already has an account goes to Log in, never a false 'Check your email'", () => {
  it("FTU-1680: signUp's anti-enumeration answer (no identities) -> /login with the email, no completion, no toast", async () => {
    h.mode.identities = [];
    renderAt("/signup");
    fillAndSubmit();
    const landed = await screen.findByTestId("landed", undefined, { timeout: 4000 });
    expect(landed.textContent).toBe('/login {"email":"kay.test@example.com"}');
    expect(h.completions).toHaveLength(0);
    expect(readPendingSignup()).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("helpr_signup_redirect")).toBe("1"); // Log in's neutral note
  });

  it("FTU-1680: complete-signup's 401 'Invalid user' -> /login, and the raw words are never shown", async () => {
    h.mode.completion = "invalid-user";
    renderAt("/signup");
    fillAndSubmit();
    const landed = await screen.findByTestId("landed", undefined, { timeout: 4000 });
    expect(landed.textContent).toBe('/login {"email":"kay.test@example.com"}');
    expect(h.completions).toHaveLength(1);
    expect(readPendingSignup()).toBeNull();
    const shown = [...vi.mocked(toast.error).mock.calls, ...vi.mocked(toast.info).mock.calls].flat().map(String).join(" ");
    expect(shown).not.toContain("Invalid user");
  });

  it("FTU-1680: a real new account (with its email identity) still reaches Check your email (inventory floor)", async () => {
    renderAt("/signup");
    fillAndSubmit();
    expect((await screen.findByTestId("landed", undefined, { timeout: 4000 })).textContent).toContain("/signup-pending");
    expect(h.completions).toHaveLength(1);
  });
});

describe("Exec review 12-07 E11: Sign up says what happens next before Create account", () => {
  it("E11: the confirm-email line shows under Create account, before anything is typed", () => {
    renderAt("/signup");
    const line = screen.getByTestId("signup-next-step");
    expect(line.textContent).toBe("Next, we’ll email you a link to confirm your address.");
    const button = screen.getByTestId("signup-create-account");
    // It follows the email button (DOCUMENT_POSITION_FOLLOWING = 4), so it reads as that button's next step.
    expect(button.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelectorAll('[data-testid="signup-next-step"]').length).toBeGreaterThan(0);
  });
});

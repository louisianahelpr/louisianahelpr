/**
 * HSU-01 (audit 12-27): the sign-up and Reset password pages called a long plain password "Strong" and "long enough"
 * while the server refused it, and the refusal listed four things without saying which were missing. It happened to the
 * one person who signed up and the one who reset a password on 2026-12-27 and 2026-12-28.
 *
 * Held here, in English and Spanish, with the server's own words:
 *  1. After a refusal the page judges by the server's rules too: no "Strong", no "long enough", and the red line names
 *     only what THIS password lacks. The next try is stopped by the page, not by the server.
 *  2. A refusal the page cannot turn into a rule (a leaked password) still takes "Strong" and "long enough" away.
 *     A refusal for both reasons at once teaches only the characters, not the letters of its second sentence.
 *  4. Supabase's 72-byte limit is named on the page, never found out from the server.
 * @mutate src/pages/auth/signup/signupHelpers.ts | ?.[1].split(". Password ")[0]; | ?.[1];
 * @mutate src/pages/auth/signup/signupHelpers.ts | [...passwordRules(), MAX_RULE] | [...passwordRules()]
 *  3. The hourly live check goes red when the server's setting and the page's rule differ.
 *
 * @mutate src/pages/auth/Signup.tsx |         learnPasswordRules(err); |         void err;
 * @mutate src/pages/auth/ResetPassword.tsx |         learnPasswordRules(error); |         void error;
 * @mutate src/components/auth/PasswordRuleList.tsx | ) : refused ? null : ( | ) : (
 * @mutate src/components/auth/PasswordStrengthMeter.tsx | if (!password \|\| refused) | if (!password)
 * @mutate scripts/check-auth-password-policy.mjs | if (config.password_required_characters) { | if (false) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

const REFUSAL = {
  name: "AuthWeakPasswordError",
  code: "weak_password",
  status: 422,
  reasons: ["characters"],
  message:
    "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789, !@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~.",
};
const PWNED = { ...REFUSAL, reasons: ["pwned"], message: "Password is known to be weak and easy to guess, please choose a different one." };

const auth = vi.hoisted(() => ({ signUp: vi.fn(), updateUser: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signUp: auth.signUp,
      updateUser: auth.updateUser,
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: { user: { id: "u1", email: "ann@example.com" } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/hooks/useCaptcha", () => ({
  useCaptcha: () => ({ ref: { current: null }, run: <T,>(fn: (token: string | undefined) => Promise<T>) => fn(undefined) }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/lib/hibpCheck", () => ({ checkPasswordPwned: async () => null }));
vi.mock("@/lib/signupLead", () => ({ useSignupLeadCapture: () => () => {} }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: () => {} }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticSuccess: () => {}, hapticError: () => {}, hapticLight: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));

const PLAIN = "three little words";
const MIXED = "Three little words 9!";

/** Fresh modules each time: what the server taught one test must not reach the next. */
async function openSignup() {
  const { default: Signup } = await import("@/pages/auth/Signup");
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/signup"]}><Signup /></MemoryRouter>
    </QueryClientProvider>,
  );
  const type = (id: string, value: string) => fireEvent.change(view.container.querySelector(`#${id}`)!, { target: { value } });
  type("firstName", "Ann"); type("lastName", "Lee"); type("email", "ann@example.com"); type("password", PLAIN);
  fireEvent.click(view.container.querySelector("#policies")!);
  const submit = () => act(async () => { fireEvent.click(screen.getByTestId("signup-create-account")); });
  return { ...view, type, submit };
}

const WORDS = {
  en: { long: "Your password still needs 72 characters or fewer (accents and emoji count extra).", strong: "Strong", enough: "Your password is long enough.", lacks: "Your password still needs a capital letter, a number and a symbol like ! or #.", number: "Your password still needs a number and a symbol like ! or #.", pwned: "That password has shown up in a data breach. Pick a different one." },
  es: { long: "Su contraseña todavía necesita 72 caracteres o menos (los acentos y emojis cuentan más).", strong: "Fuerte", enough: "Su contraseña es lo bastante larga.", lacks: "Su contraseña todavía necesita una mayúscula, un número y un símbolo como ! o #.", number: "Su contraseña todavía necesita un número y un símbolo como ! o #.", pwned: "Esa contraseña apareció en una filtración de datos. Elija otra." },
} as const;

describe.each(["en", "es"] as const)("the page and the server judge a password by one rule (%s)", (lang) => {
  const w = WORDS[lang];
  beforeEach(async () => {
    cleanup();
    vi.resetModules();
    auth.signUp.mockReset();
    auth.updateUser.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    setLang(lang);
    await ensureLangLoaded();
    const fresh = await import("@/lib/i18n/language");
    fresh.setLang(lang);
    await fresh.ensureLangLoaded();
  });

  it("sign-up: the refusal says exactly what is missing, and the next try is judged here first", async () => {
    auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error: REFUSAL });
    const { container, type, submit } = await openSignup();
    await submit();
    await waitFor(() => expect(document.getElementById("signup-password-error")?.textContent).toBe(w.lacks));
    expect(container.textContent).not.toContain(w.strong);
    expect(container.textContent).not.toContain(w.enough);
    expect(container.querySelectorAll("[data-password-rules] li")).toHaveLength(3);

    // Half fixed: the page itself names the rest, and nothing is sent.
    type("password", "Three little words");
    expect(container.textContent).not.toContain(w.strong);
    await submit();
    expect(auth.signUp).toHaveBeenCalledTimes(1);
    expect(document.getElementById("signup-password-error")?.textContent).toBe(w.number);

    type("password", MIXED);
    expect(container.textContent).toContain(w.strong);
    await submit();
    expect(auth.signUp).toHaveBeenCalledTimes(2);
  });

  it("sign-up: a leaked password is never called Strong or long enough under its refusal", async () => {
    auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error: PWNED });
    const { container, submit } = await openSignup();
    expect(container.textContent).toContain(w.strong);
    await submit();
    await waitFor(() => expect(document.getElementById("signup-password-error")?.textContent).toBe(w.pwned));
    expect(container.textContent).not.toContain(w.strong);
    expect(container.textContent).not.toContain(w.enough);
  });

  it("a refusal for missing characters AND a leaked password teaches only the characters", async () => {
    auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error: { ...REFUSAL, reasons: ["characters", "pwned"], message: `${REFUSAL.message} ${PWNED.message}` } });
    const { container, type, submit } = await openSignup();
    await submit();
    await waitFor(() => expect(document.getElementById("signup-password-error")?.textContent).toBe(w.lacks));
    type("password", "Passwordpassword1");
    expect(container.textContent).not.toContain(w.strong);
    expect(container.querySelectorAll("[data-password-rules] li")).toHaveLength(1);
    await submit();
    expect(auth.signUp).toHaveBeenCalledTimes(1);
  });

  it("more than Supabase's 72 bytes is stopped here, accents counted, and never listed before it matters", async () => {
    const { container, type, submit } = await openSignup();
    type("password", "");
    expect(container.textContent).not.toContain("72");
    type("password", "a".repeat(72));
    expect(container.textContent).toContain(w.strong);
    for (const long of ["a".repeat(73), "ñ".repeat(37)]) {
      type("password", long);
      expect(container.textContent).not.toContain(w.strong);
      await submit();
      expect(document.getElementById("signup-password-error")?.textContent).toBe(w.long);
    }
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("Reset password stops a too-long password as well", async () => {
    const { default: ResetPassword } = await import("@/pages/auth/ResetPassword");
    const { container } = render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPassword /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("#password")).not.toBeNull());
    for (const id of ["password", "confirm"]) fireEvent.change(container.querySelector(`#${id}`)!, { target: { value: "a".repeat(73) } });
    await act(async () => { fireEvent.submit(container.querySelector("form")!); });
    expect(container.textContent).toContain(w.long);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("Reset password does the same", async () => {
    auth.updateUser.mockResolvedValue({ error: REFUSAL });
    const { default: ResetPassword } = await import("@/pages/auth/ResetPassword");
    const { container } = render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPassword /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("#password")).not.toBeNull());
    for (const id of ["password", "confirm"]) fireEvent.change(container.querySelector(`#${id}`)!, { target: { value: PLAIN } });
    await act(async () => { fireEvent.submit(container.querySelector("form")!); });
    await waitFor(() => expect(container.textContent).toContain(w.lacks));
    expect(container.textContent).not.toContain(w.strong);
    expect(container.textContent).not.toContain(w.enough);
  });
});

describe("check-auth-password-policy.mjs", () => {
  async function check(config: unknown): Promise<{ code: number; out: string }> {
    const server = createServer((_req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(config)); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
    try {
      return await new Promise((done) => {
        execFile(process.execPath, ["scripts/check-auth-password-policy.mjs"],
          { env: { PATH: process.env.PATH, SUPABASE_ACCESS_TOKEN: "stub", SUPABASE_PROJECT_REF: "stub", LH_SUPABASE_API_BASE: base }, timeout: 30_000 },
          (err, stdout, stderr) => done({ code: err ? Number((err as NodeJS.ErrnoException).code ?? 1) : 0, out: `${stdout}\n${stderr}` }));
      });
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }
  it("is green on 12 characters and nothing else", async () => {
    expect((await check({ password_min_length: 12, password_required_characters: "" })).code).toBe(0);
    expect((await check({ password_min_length: 12, password_required_characters: null })).code).toBe(0);
  });
  it("is red while the server asks for kinds of characters, or another length", async () => {
    const kinds = await check({ password_min_length: 12, password_required_characters: "abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789" });
    expect(kinds.code).toBe(1);
    expect(kinds.out).toMatch(/the server also asks for certain kinds of characters/);
    expect((await check({ password_min_length: 8, password_required_characters: "" })).code).toBe(1);
  });
  it("cannot call a renamed setting clean", async () => {
    expect((await check({ password_min_length: 12 })).code).toBe(2);
  });
  it("runs hourly", () => {
    expect(readFileSync(".github/workflows/prod-errors.yml", "utf8")).toContain("run: node scripts/check-auth-password-policy.mjs");
  });
});

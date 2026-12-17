/**
 * Whole-app audit 11-10, Builder 2:
 *   F259g /login: after a wrong email or password, the nudge was a second small "Forgot password?" link squeezed
 *         between the error words and the one on the Password row. It sits on its own line (still /forgot-password,
 *         still carrying the email). Audit 11-30 Medium #12: a 14px green "Reset your password" link with a 44px tap
 *         row (the red-outlined button read as a second error), and only for a wrong email or password.
 *   F232 /help: "Report a bug" was an 88x19 text link; it is a full-width outline button (44px tap box).
 *
 * @mutate src/pages/auth/loginForgotNudge.tsx |       state={state}\n | \n
 * @mutate src/pages/auth/loginForgotNudge.tsx | className="basis-full inline-flex items-center min-h-11 text-ds-14 font-semibold underline underline-offset-4" | className="mt-1 text-ds-13"
 * @mutate src/lib/i18n/enScreens.ts |   "login.forgotNudge": "Reset your password", |   "login.forgotNudge": "Forgot password?",
 * @mutate src/pages/info/HelpCenter.tsx |             <Button asChild variant="outline" size="md" className="w-full"> |             <Button asChild variant="outline" size="md" className="w-auto">
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useCaptcha", () => ({
  useCaptcha: () => ({ ref: { current: null }, run: <T,>(fn: (token: string | undefined) => Promise<T>) => fn(undefined) }),
}));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/lib/loginTransport", () => ({
  signInWithTimeout: async () => ({ data: { session: null }, error: new Error("Invalid login credentials") }),
  isTransportFailure: () => false,
}));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticSuccess: () => {}, hapticError: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));

import Login from "@/pages/auth/Login";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

afterEach(() => cleanup());

const NUDGE = "Reset your password";

describe("F259g + audit 11-30 #12: the wrong-password nudge is a green Reset your password link on its own line", () => {
  it("renders the nudge as a 14px green link under the words, linking to /forgot-password with the typed email", async () => {
    localStorage.clear();
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/login"]}>
          <Login />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.change(container.querySelector("#email")!, { target: { value: "dana@example.com" } });
    fireEvent.change(container.querySelector("#password")!, { target: { value: "not-the-password" } });
    fireEvent.submit(container.querySelector("form")!);
    const alert = await waitFor(() => {
      const el = container.querySelector("[data-login-cred-error]") as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    const nudge = alert.querySelector("a[data-login-forgot-nudge]") as HTMLAnchorElement | null;
    expect(nudge).not.toBeNull();
    expect(nudge!.textContent).toBe(NUDGE);
    expect(nudge!.getAttribute("href")).toBe("/forgot-password");
    // Its own full line, a 44px tap row, 14px, the olive link colour (never the red of the error words around it).
    expect(nudge!.className).toContain("basis-full");
    expect(nudge!.className).toContain("min-h-11");
    expect(nudge!.className).toContain("text-ds-14");
    expect(nudge!.className).not.toContain("border");
    expect(nudge!.style.color).toBe("hsl(var(--bark))");
    // One nudge, not two "Forgot password?" links in the error. Signup-confusion 11-19: the only other link is the
    // Create an account button above it (signupConfusion1119.test.tsx).
    expect(alert.querySelectorAll('a[href="/forgot-password"]').length).toBe(1);
    expect(alert.querySelectorAll("a").length).toBe(2);
    expect(alert.querySelector("a[data-login-no-match-signup]")).not.toBeNull();
    expect(alert.textContent).not.toMatch(/Forgot password\?/);
  });

  it("the Password-row link keeps the short 'Forgot password?' and the nudge carries the typed email in router state", () => {
    expect(blankComments(readFileSync("src/pages/auth/Login.tsx", "utf8"))).toMatch(/<LoginForgotNudge state=\{forgotState\} \/>/);
    const src = blankComments(readFileSync("src/pages/auth/loginForgotNudge.tsx", "utf8"));
    expect(src).toMatch(/<Link\s+to="\/forgot-password"\s+state=\{state\}\s+data-login-forgot-nudge=""[^>]*>\s*\{t\("login\.forgotNudge"\)\}/);
    expect(enScreens["login.forgot"]).toBe("Forgot password?");
    expect(enScreens["login.forgotNudge"]).toBe(NUDGE);
    expect(es["login.forgotNudge"]).toBe("Restablecer su contraseña");
  });
});

describe("F232: the help centre's Report a bug is a full-width button", () => {
  it("wraps the /support?topic=report link in a w-full outline Button", () => {
    const src = blankComments(readFileSync("src/pages/info/HelpCenter.tsx", "utf8"));
    const m = src.match(/<Button asChild variant="outline" size="md" className="([^"]*)">\s*<Link to="\/support\?topic=report" data-help-report-bug="">(?:Report a bug|\{wl\("fd\.help\.reportBug", "Report a bug"\)\})<\/Link>/);
    expect(m).not.toBeNull();
    expect(m![1].split(/\s+/)).toContain("w-full");
    // The old inline text link is gone.
    expect(src).not.toMatch(/Something not working\?\{" "\}/);
    // V-644 (audit 12-03): its "Something not working?" line sits on the column's left edge, not centred.
    const line = src.match(/<p className="([^"]*)"[^>]*data-help-not-working="">/);
    expect(line).not.toBeNull();
    expect(line![1].split(/\s+/)).not.toContain("text-center");
  });
});

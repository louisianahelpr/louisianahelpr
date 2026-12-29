/**
 * Audit 12-27, the sign-up and log-in forms:
 *  HSU-09 a friend's referral code and the typed names survived neither a look at Log in nor the way back.
 *  HSU-10 /reset-password opened its form for whoever held an unlocked phone, with no emailed link.
 *  HSU-12 lines that stayed English in Spanish; one of them said "Your account is created" twice.
 *  HSU-14 "agree to the Terms" sat under the optional email box, and only on a second tap.
 *
 * @mutate src/pages/auth/Signup.tsx | (searchParams.get("ref") \|\| readPendingReferral()) | (searchParams.get("ref") \|\| "")
 * @mutate src/components/auth/AuthModeTabs.tsx | lastName: arrived?.lastName, ...names }) | lastName: undefined })
 * @mutate src/lib/recoveryLink.ts | a.method !== "password" && | true \|\|
 * @mutate src/pages/auth/ResetPassword.tsx | !claimPendingRef.current && cameFromEmailLink(session.access_token)) { | !claimPendingRef.current && (!noLink \|\| cameFromEmailLink(session.access_token))) {
 * @mutate src/pages/auth/signup/SignupStep1.tsx | if (!agreed) setNudgeKey((k) => k + 1); | void agreed;
 *  HSU-16 someone with two-step on and no phone had no way on from the code screen.
 * @mutate src/pages/auth/Login.tsx |               <LoginLostPhone />\n | \n
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { completeSignupErrorCopy, isSignupResumedOldAccount } from "@/pages/auth/signup/completeSignupError";
import { loginNotice } from "@/pages/auth/loginNotice";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { LoginLostPhone } from "@/pages/auth/loginAbout";
import { cameFromEmailLink } from "@/lib/recoveryLink";
import { AuthModeTabs } from "@/components/auth/AuthModeTabs";

const token = (amr: unknown) => `h.${btoa(JSON.stringify({ amr })).replace(/=+$/, "")}.s`;
const session = vi.hoisted(() => ({ token: "" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: session.token ? { access_token: session.token, user: { id: "u1", email: "ann@example.com" } } : null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/hooks/useCaptcha", () => ({ useCaptcha: () => ({ ref: { current: null }, run: vi.fn() }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/lib/signupLead", () => ({ useSignupLeadCapture: () => () => {} }));

import Signup from "@/pages/auth/Signup";
import ResetPassword from "@/pages/auth/ResetPassword";

const app = (start: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[start]}>
        <Routes>
          <Route path="/signup" element={<Signup />} />
          <Route path="/login" element={<AuthModeTabs active="login" email="ann@example.com" />} />
          <Route path="/reset-password" element={<ResetPassword />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(async () => {
  window.history.replaceState(null, "", "/");
  localStorage.clear();
  sessionStorage.clear();
  session.token = "";
  setLang("en");
  await ensureLangLoaded();
});

describe("HSU-09: Log in and back keeps what the person brought and typed", () => {
  it("the referral code, the names and the email are all still there", async () => {
    window.history.replaceState(null, "", "/signup?ref=ABC12"); // the code is kept from the real address
    const { container } = app("/signup?ref=ABC12");
    const field = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
    expect(field("referralCode").value).toBe("ABC12");
    fireEvent.change(field("firstName"), { target: { value: "Ann" } });
    fireEvent.change(field("lastName"), { target: { value: "Lee" } });
    fireEvent.change(field("email"), { target: { value: "ann@example.com" } });
    fireEvent.click(screen.getByRole("tab", { name: "Log in" }));
    await waitFor(() => { expect(screen.getByRole("tab", { name: "Log in" }).getAttribute("aria-selected")).toBe("true"); expect(field("firstName")).toBeNull(); });
    fireEvent.click(screen.getByRole("tab", { name: "Create account" }));
    await waitFor(() => expect(field("firstName")).not.toBeNull());
    expect([field("firstName").value, field("lastName").value, field("email").value]).toEqual(["Ann", "Lee", "ann@example.com"]);
    expect(field("referralCode").value).toBe("ABC12");
  });
});

describe("HSU-14: the Terms line names itself", () => {
  it("on the first tap, right under its own box and above the optional one", async () => {
    const { container } = app("/signup");
    await act(async () => { fireEvent.click(screen.getByTestId("signup-create-account")); });
    const error = container.querySelector("[data-consent-error]")!;
    expect(error.textContent).not.toBe("");
    expect(error.className).not.toContain("sr-only");
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(container.querySelector("#policies")!, error)).toBe(true);
    expect(follows(error, container.querySelector("#marketing-consent")!)).toBe(true);
  });
});

describe("HSU-10: a new password needs an emailed link", () => {
  const now = Math.floor(Date.now() / 1000);
  it("a plain log-in is not one; a link used in the last hour is; an unreadable token never locks anyone out", () => {
    expect(cameFromEmailLink(token([{ method: "password", timestamp: now }]))).toBe(false);
    expect(cameFromEmailLink(token([{ method: "oauth", timestamp: now }]))).toBe(false);
    expect(cameFromEmailLink(token([{ method: "otp", timestamp: now - 60 }]))).toBe(true);
    expect(cameFromEmailLink(token([{ method: "otp", timestamp: now - 2 * 3600 }]))).toBe(false);
    expect(cameFromEmailLink(undefined)).toBe(true);
    expect(cameFromEmailLink("nonsense")).toBe(true);
  });
  it("logged in with no link: the page asks for the email instead of a new password", async () => {
    session.token = token([{ method: "password", timestamp: now }]);
    const { container } = app("/reset-password");
    await waitFor(() => expect(container.querySelector("input[type='email']")).not.toBeNull());
    expect(container.querySelector("#password")).toBeNull();
  });
  it.each(["#x", "?code=x"])("typing %s after the address does not stand in for a link", async (extra) => {
    window.history.replaceState(null, "", `/reset-password${extra}`);
    session.token = token([{ method: "password", timestamp: now }]);
    const { container } = app("/reset-password");
    await waitFor(() => expect(container.querySelector("a[href='/forgot-password']")).not.toBeNull());
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(container.querySelector("#password")).toBeNull();
  });
  it.each(["", "#access_token=x&type=recovery", "?code=x"])("just came from the link (%s): the form opens", async (extra) => {
    window.history.replaceState(null, "", `/reset-password${extra}`);
    session.token = token([{ method: "otp", timestamp: now }]);
    const { container } = app("/reset-password");
    await waitFor(() => expect(container.querySelector("#password")).not.toBeNull());
  });
});

describe("HSU-16: a lost phone has a way on from the code screen", () => {
  it("the code step offers support, on the log-in topic", () => {
    render(<MemoryRouter><LoginLostPhone /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe("/support?topic=login");
    expect(document.querySelector("[data-login-lost-phone]")?.textContent).toContain("Lost your phone?");
    const login = blankComments(readFileSync("src/pages/auth/Login.tsx", "utf8"));
    expect(login.length, "the real page was read").toBeGreaterThan(5_000);
    const step = login.slice(login.indexOf("{mfaChallenge ? ("), login.indexOf("<form onSubmit={handleLogin}"));
    expect(step).toContain("<LoginLostPhone />");
  });
});

describe("HSU-12: Spanish readers get Spanish", () => {
  beforeEach(async () => { setLang("es"); await ensureLangLoaded(); });
  const refusal = (error: string) => ({ name: "FunctionsHttpError", context: { json: async () => ({ error }) } });

  it("the details-not-saved line, and the steering answers still work", async () => {
    expect(await completeSignupErrorCopy(refusal("Failed to update profile"))).toBe("Su cuenta ya está creada, pero algunos de sus datos no se guardaron. Confirme su correo y luego inicie sesión para terminar.");
    expect(await completeSignupErrorCopy({ name: "FunctionsFetchError" })).toBe("Su cuenta ya está creada, pero se cortó la conexión y algunos de sus datos no se guardaron. Confirme su correo y luego inicie sesión para terminar.");
    const expired = await completeSignupErrorCopy(refusal("Signup completion window expired. Please log in to finish your profile."));
    expect(isSignupResumedOldAccount(new Error(expired))).toBe(true);
  });
  it("the connect line", () => {
    const { notice } = loginNotice({ oauthError: null, connect: "google", signedOutForInactivity: false, arrivedFromSignup: false, bouncedFromGatedRoute: false });
    expect(notice).toMatch(/^Inicie sesión en la cuenta que ya tiene\. Después conectará Google/);
  });
});

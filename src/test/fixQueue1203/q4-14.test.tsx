/**
 * Fix queue 12-03, Q4-14 (front door: landing, sign-up, guest). One test per finding, named by its id.
 *
 * @mutate src/pages/auth/Login.tsx | state={{ email: email.trim(), resend: true }} | state={{ email: email.trim() }}
 * @mutate src/pages/auth/Login.tsx | ) : credLocked ? ( | ) : false ? (
 * @mutate src/pages/auth/Login.tsx | if (isEmailNotConfirmedError(error)) { | if (false) {
 * @mutate src/pages/auth/Login.tsx | const returningHere = hadSessionOnThisBrowser(); | const returningHere = false;
 * @mutate src/components/auth/AuthModeTabs.tsx | tone="quiet" | tone="solid"
 * @mutate src/pages/auth/Signup.tsx | \|\| isAuthNetworkFailure(authError) \|\| isWeakPasswordError(authError)) | )
 * @mutate src/lib/pendingSignup.ts | sessionStorage.removeItem(PENDING_SIGNUP_EMAIL_SESSION_KEY); | void 0;
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx |   void claimPendingReferral(t); |   void 0;
 * @mutate src/components/auth/AuthCardHead.tsx | <HelprMark to={null} size="lg" emblemOnly lockup /> | <HelprMark to="/" size="lg" emblemOnly lockup />
 * @mutate src/lib/jobIntent.ts | ? "&reason=apply" : ""; | ? "" : "";
 * @mutate src/components/profile/profileLanding/YouMenu.tsx | adminBadge={isAdmin ? <YouAdminCount /> : null} | adminBadge={null}
 * @mutate src/components/profile/profileLanding/YouMenu.tsx |   if (count <= 0) return null; |   return null;
 * @mutate src/pages/jobs/JobDetail.tsx |     <PublicHeaderPage\n      phoneAppChrome\n      title={headingText} |     <PublicHeaderPage\n      title={headingText}
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));
vi.mock("@/hooks/useCaptcha", () => ({
  useCaptcha: () => ({ ref: { current: null }, run: <T,>(fn: (token: string | undefined) => Promise<T>) => fn(undefined) }),
}));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
const signInMessage = vi.hoisted(() => ({ value: "Invalid login credentials" }));
vi.mock("@/lib/loginTransport", () => ({
  signInWithTimeout: async () => ({ data: { session: null }, error: new Error(signInMessage.value) }),
  isTransportFailure: () => false,
}));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticSuccess: () => {}, hapticError: () => {}, hapticLight: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
const rpcMock = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
const reportMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorLogger", () => ({ report: (...a: unknown[]) => reportMock(...a) }));

import Login from "@/pages/auth/Login";
import { readAttemptState, writeAttemptState } from "@/pages/auth/loginAttempts";
import { HAD_SESSION_KEY } from "@/lib/hadSession";
import { AuthModeTabs } from "@/components/auth/AuthModeTabs";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { forgetPendingAddress, PENDING_SIGNUP_EMAIL_SESSION_KEY, readPendingSignup, rememberPendingSignup } from "@/lib/pendingSignup";
import { claimPendingReferral } from "@/pages/auth/completeProfile/ConsentStep";
import { PENDING_REF_KEY } from "@/lib/pendingReferral";
import { loginUrlFor } from "@/lib/jobIntent";
import { gatedPageNotice } from "@/pages/auth/loginNotice";
import { YouAdminCountPill, YouMenuList } from "@/components/profile/profileLanding/YouMenu";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";
import { t } from "@/lib/i18n/language";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const JOB = "/jobs/0b7c3f1e-2a4d-4c8e-9f10-1234567890ab";

function StateProbe() {
  const loc = useLocation();
  return <pre data-testid="probe">{JSON.stringify({ path: loc.pathname, state: loc.state })}</pre>;
}

function renderLogin() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<StateProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function tryLogin(container: HTMLElement) {
  fireEvent.change(container.querySelector("#email")!, { target: { value: "dana@example.com" } });
  fireEvent.change(container.querySelector("#password")!, { target: { value: "a-password-here" } });
  fireEvent.submit(container.querySelector("form")!);
  return waitFor(() => {
    const el = container.querySelector("[data-login-cred-error]") as HTMLElement | null;
    expect(el).not.toBeNull();
    return el!;
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  signInMessage.value = "Invalid login credentials";
  rpcMock.mockReset();
  reportMock.mockReset();
  toastFn.mockClear();
  toastFn.success.mockClear();
});
afterEach(() => cleanup());

describe("Q4-14 Log in", () => {
  it("FTU-0006: 'Send the email again' asks /signup-pending to send a new link (resend: true)", async () => {
    signInMessage.value = "Email not confirmed";
    const { container } = renderLogin();
    const alert = await tryLogin(container);
    fireEvent.click(alert.querySelector("[data-login-resend-verify]")!);
    const probe = JSON.parse(screen.getByTestId("probe").textContent!);
    expect(probe).toEqual({ path: "/signup-pending", state: { email: "dana@example.com", resend: true } });
  });

  it("FTU-0007: the lockout offers the reset link, and an unconfirmed email never counts toward it", async () => {
    writeAttemptState({ attempts: [], lockedUntil: Date.now() + 4 * 60 * 1000 });
    const { container, unmount } = renderLogin();
    const alert = await tryLogin(container);
    expect(alert).toHaveTextContent("Too many tries. Wait 4 min, or reset your password now.");
    expect(alert.querySelector('a[href="/forgot-password"][data-login-forgot-nudge]')).not.toBeNull();
    unmount();

    localStorage.clear();
    signInMessage.value = "Email not confirmed";
    const second = renderLogin();
    for (let i = 0; i < 6; i++) {
      const box = await tryLogin(second.container);
      expect(box).toHaveTextContent("Confirm your email first");
    }
    expect(readAttemptState().attempts).toHaveLength(0);
    expect(readAttemptState().lockedUntil).toBeNull();
  });

  it("FTU-0008: a returning browser gets Reset first and a text link to sign up; everyone hears about Apple/Google", async () => {
    // A first-time browser: the Create account button stays, and the Apple/Google line shows.
    const first = renderLogin();
    const fresh = await tryLogin(first.container);
    expect(fresh.querySelector("[data-login-social-hint]")).toHaveTextContent("Signed up with Apple or Google? Use those buttons below.");
    expect(fresh.querySelector("[data-login-no-match-reset]")).toBeNull();
    first.unmount();

    localStorage.setItem(HAD_SESSION_KEY, "1");
    const { container } = renderLogin();
    const alert = await tryLogin(container);
    expect(alert.querySelector("[data-login-social-hint]")).not.toBeNull();
    const reset = alert.querySelector("[data-login-no-match-reset]") as HTMLElement;
    expect(reset.getAttribute("href")).toBe("/forgot-password");
    expect(reset.className).toMatch(/rounded-full/);
    const signup = alert.querySelector("[data-login-no-match-signup]") as HTMLElement;
    expect(signup).toHaveTextContent("New here? Create an account");
    expect(signup.className).toMatch(/underline/);
    // Reset comes before the sign-up link.
    expect(reset.compareDocumentPosition(signup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("Q4-14 auth switch", () => {
  it("V-061 V-066: the chosen Log in / Create account side is the quiet segment, never the solid olive pill", () => {
    for (const active of ["login", "signup"] as const) {
      render(<MemoryRouter><AuthModeTabs active={active} /></MemoryRouter>);
      const tabs = screen.getAllByRole("tab");
      const chosen = tabs.find((b) => b.getAttribute("aria-selected") === "true")!;
      expect(chosen.className).toContain("segmented-option-quiet-selected");
      expect(chosen.className).not.toContain("btn-grad-primary");
      for (const b of tabs) expect(b.className).not.toContain("btn-grad-primary");
      cleanup();
    }
  });
});

describe("Q4-14 Sign up", () => {
  it("FTU-0009: a network failure or a weak_password refusal lifts the cooldown, and the words say wait", () => {
    const signup = src("src/pages/auth/Signup.tsx");
    const lift = signup.split("\n").find((l) => l.includes("safeStorage.removeItem(SIGNUP_COOLDOWN_KEY)"));
    expect(lift).toBeDefined();
    expect(lift).toMatch(/isCaptchaError\(authError\.message\)/);
    expect(lift).toMatch(/isAuthNetworkFailure\(authError\)/);
    expect(lift).toMatch(/isWeakPasswordError\(authError\)/);
    expect(enScreens["signup.pleaseWait"]).toBe("Please wait {seconds}s, then try again.");
    expect(es["signup.pleaseWait"]).toBe("Espere {seconds} s y vuelva a intentarlo.");
  });

  it("FTU-0012: 'Start over' forgets the mistyped address on the device and in the tab", () => {
    rememberPendingSignup("dnaa@example.com");
    sessionStorage.setItem(PENDING_SIGNUP_EMAIL_SESSION_KEY, "dnaa@example.com");
    expect(readPendingSignup()).toEqual({ email: "dnaa@example.com" });
    forgetPendingAddress();
    expect(readPendingSignup()).toBeNull();
    expect(sessionStorage.getItem(PENDING_SIGNUP_EMAIL_SESSION_KEY)).toBeNull();
    const page = src("src/pages/auth/SignupPending.tsx");
    expect(page).toMatch(/<Link to="\/signup" onClick=\{forgetPendingAddress\} data-pending-start-over=""/);
  });

  it("FTU-0145: Sign up's Log in tab keeps reason=apply for a job page, so Login never says the job is private", () => {
    expect(loginUrlFor(JOB)).toBe(`/login?redirect=${encodeURIComponent(JOB)}&reason=apply`);
    expect(loginUrlFor(`${JOB}?ref=share`)).toBe(`/login?redirect=${encodeURIComponent(`${JOB}?ref=share`)}&reason=apply`);
    expect(loginUrlFor("/messages")).toBe(`/login?redirect=${encodeURIComponent("/messages")}`);
    expect(loginUrlFor(null)).toBe("/login");
    expect(loginUrlFor("https://evil.example/x")).toBe("/login");
    // What Login then says for it: the apply line, not the private-job one.
    const href = new URL(loginUrlFor(JOB), "https://x.invalid");
    expect(gatedPageNotice(href.searchParams.get("redirect"), href.searchParams.get("reason"))).toBe(gatedPageNotice(JOB, "apply"));
    expect(gatedPageNotice(JOB, "apply")).not.toBe(gatedPageNotice(JOB, null));
    expect(src("src/pages/auth/signup/SignupStep1.tsx")).toContain('const loginHref = pendingRedirect ? loginUrlFor(pendingRedirect) : "/login";');
  });
});

describe("Q4-14 complete profile", () => {
  it("FTU-0110: a saved referral code is claimed after consent; a refused one stays for the Referrals card", async () => {
    localStorage.setItem(PENDING_REF_KEY, "FUHNW3");
    rpcMock.mockResolvedValueOnce({ data: "recorded", error: null });
    await claimPendingReferral(t);
    expect(rpcMock).toHaveBeenCalledWith("claim_my_referral_code", { p_code: "FUHNW3" });
    expect(localStorage.getItem(PENDING_REF_KEY)).toBeNull();
    expect(toastFn).toHaveBeenCalledWith(enScreens["profileGate.referralAdded"]);
    expect(toastFn.success, "toast.success renders nothing (toastPolicy)").not.toHaveBeenCalled();

    localStorage.setItem(PENDING_REF_KEY, "NOPE12");
    rpcMock.mockResolvedValueOnce({ data: "no_such_code", error: null });
    await claimPendingReferral(t);
    expect(localStorage.getItem(PENDING_REF_KEY)).toBe("NOPE12");
    expect(toastFn).toHaveBeenCalledWith(enScreens["profileGate.referralNoSuchCode"]);

    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "boom", code: "XX000" } });
    await expect(claimPendingReferral(t)).resolves.toBeUndefined();
    expect(localStorage.getItem(PENDING_REF_KEY)).toBe("NOPE12");
    expect(reportMock).toHaveBeenCalled();

    // No code saved: no call at all.
    localStorage.clear();
    rpcMock.mockClear();
    await claimPendingReferral(t);
    expect(rpcMock).not.toHaveBeenCalled();

    // saveConsent fires it after the profile write and never awaits it.
    expect(src("src/pages/auth/completeProfile/ConsentStep.tsx")).toMatch(/isAdmin: current\?\.isAdmin \?\? false,\s*\}\)\);\s*void claimPendingReferral\(t\);/);
    for (const k of ["profileGate.referralAdded", "profileGate.referralNoSuchCode", "profileGate.referralOwnCode"] as const) {
      expect(es[k]).toBeTruthy();
    }
  });

  it("FTU-0113: the consent step's card head has no back arrow and an unlinked H", () => {
    const { container } = render(<MemoryRouter><AuthCardHead noBack title="One step" /></MemoryRouter>);
    expect(container.querySelector("[data-auth-card-back]")).toBeNull();
    expect(container.querySelector("[data-auth-card-mark] a")).toBeNull();
    cleanup();
    const normal = render(<MemoryRouter><AuthCardHead title="Forgot" /></MemoryRouter>);
    expect(normal.container.querySelector("[data-auth-card-back]")).not.toBeNull();
    expect(normal.container.querySelector('[data-auth-card-mark] a[href="/"]')).not.toBeNull();
    expect(src("src/pages/auth/completeProfile/ConsentStep.tsx")).toMatch(/<AuthCardHead [^>]* noBack \/>/);
  });

  it("FTU-0112: the full profile form has a 'Not now' way back (history, else Home)", () => {
    const page = src("src/pages/auth/CompleteProfile.tsx");
    const at = page.indexOf('data-profile-not-now=""');
    expect(at).toBeGreaterThan(0);
    const button = page.slice(page.lastIndexOf("<Button", at), page.indexOf("</Button>", at));
    expect(button).toContain('onClick={() => (hasInAppHistory(routerLocation.key) ? navigate(-1) : navigate("/home", { replace: true }))}');
    expect(button).toContain('variant="ghost"');
    expect(page.indexOf('data-profile-not-now=""')).toBeLessThan(page.indexOf('data-profile-log-out=""'));
    expect(enScreens["profileGate.notNow"]).toBe("Not now");
    expect(es["profileGate.notNow"]).toBe("Ahora no");
  });
});

describe("Q4-14 admin", () => {
  it("FTU-1659: the You > Admin row and the admin hamburger show the waiting total", () => {
    const list = (n: number) => <MemoryRouter><YouMenuList onSelect={() => {}} showAdmin adminBadge={<YouAdminCountPill count={n} />} /></MemoryRouter>;
    const { container, rerender } = render(list(3));
    const pill = container.querySelector('[data-you-row="admin"] [data-you-admin-count]') as HTMLElement;
    expect(pill).not.toBeNull();
    expect(pill.textContent).toContain("3");
    expect(pill.textContent).toContain("3 waiting");
    rerender(list(140));
    expect(container.querySelector("[data-you-admin-count]")!.textContent).toContain("99+");
    rerender(list(0));
    expect(container.querySelector("[data-you-admin-count]")).toBeNull();
    expect(enYourPage["yp.you.adminWaiting"]).toBe("{count} waiting");
    expect(esYourPage["yp.you.adminWaiting"]).toBeTruthy();

    const you = src("src/components/profile/profileLanding/YouMenu.tsx");
    expect(you).toContain("adminBadge={isAdmin ? <YouAdminCount /> : null}");
    // Land #5223 (Q178): the count itself loads for an admin only, from its own chunk.
    expect(you).toContain('const YouAdminCountLazy = optionalLazy(() => import("./YouAdminCount"), "YouAdminCount");');
    expect(src("src/components/profile/profileLanding/YouAdminCount.tsx")).toContain("<YouAdminCountPill count={adminPendingTotal(useAdminPendingCounts(true).data)} />");
    expect(you).toContain("{row.key === ADMIN_ROW.key && adminBadge}");
    const bar = src("src/components/admin/AdminTopBar.tsx");
    expect(bar).toContain("const adminTotal = adminPendingTotal(useAdminPendingCounts(true).data);");
    expect(bar).toMatch(/data-admin-menu-count=\{adminTotal\}/);
    expect(bar).toContain("{formatUnreadBadge(adminTotal)}");
  });
});

describe("Q4-14 guest job page", () => {
  it("FTU-0150: the job page's PublicHeaderPage passes phoneAppChrome, as Legal, Help and Support do (Q2836)", () => {
    const tags = (p: string) => [...src(p).matchAll(/<PublicHeaderPage\b[^>]*>/g)].map((m) => m[0]);
    const job = tags("src/pages/jobs/JobDetail.tsx");
    expect(job.length).toBeGreaterThan(0);
    for (const tag of job) expect(tag).toMatch(/\bphoneAppChrome\b/);
    // the pages it must look like still pass it too, so this reads the same prop they use
    for (const p of ["src/pages/info/Legal.tsx", "src/pages/info/HelpCenter.tsx", "src/pages/info/Support.tsx"]) {
      expect(tags(p).some((tag) => /\bphoneAppChrome\b/.test(tag)), p).toBe(true);
    }
  });
});

describe("Q4-14 review: the new words are appended keys", () => {
  it("FTU-0007 FTU-0009: Login and Sign up read new keys; the old keys keep their words in both languages", () => {
    expect(enScreens["login.tooManyTries"]).toBe("Too many tries. Wait {minutes} min, or reset your password now.");
    expect(es["login.tooManyTries"]).toBe("Demasiados intentos. Espere {minutes} min, o restablezca su contraseña ahora.");
    expect(es["signup.pleaseWait"]).toBeTruthy();
    expect(es["login.tooManyAttempts"]).toBe("Demasiados intentos. Inténtelo de nuevo en {minutes} min.");
    expect(es["signup.tooManyAttempts"]).toBe("Demasiados intentos. Inténtelo de nuevo en {seconds} s.");
    const login = src("src/pages/auth/Login.tsx");
    expect(login.match(/t\("login\.tooManyTries"/g)?.length).toBe(2);
    expect(login).not.toContain('t("login.tooManyAttempts"');
    expect(src("src/pages/auth/Signup.tsx")).toContain('t("signup.pleaseWait", { seconds: secsLeft })');
  });
});

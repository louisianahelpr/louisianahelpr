/**
 * Whole-app walk 12-1, front door (owner rule: Spanish complete wherever the app is in Spanish; one auth layout).
 *   #21 the auth error line (src/lib/authErrors.ts) was English on a Spanish /login and /signup: wrong password,
 *       connection trouble, rate limit, security check, account exists, the last-line fallback (with an em dash).
 *   #23 the public header (Navbar) read its words with wordInLang but never subscribed to the language store, so it
 *       switched to Spanish only if a parent happened to re-render ("Join / Log in" over a Spanish page). Its logo's
 *       name "Helpr home" was English.
 *   #24 / #100 Check your email and its expired-link panel had no English / Español line; the panel's buttons were
 *       not the 48px authMain buttons of Log in. #101 the Contact support link pre-filled an English subject.
 *   #65 the gift-card email's claim link, opened signed out, said "Log in to see your profile" and never named the gift.
 * @mutate src/pages/auth/loginNotice.ts |     if (params.get("tab") === "gift_card" && (heldLinkSecret("gift") \|\| params.get("claim"))) return GIFT_CLAIM_NOTICE; |
 *   #98 Finish your profile: "Public — shown…" kept an em dash and "you're in" a straight apostrophe.
 *   #104 a missing job's deep link titled itself "Job" over a Spanish body.
 * @mutate src/pages/jobs/JobDetail.tsx | job.title : w("jobPage.title", "Job"); | job.title : "Job";
 *   #233 the two-step screen was topped by "You were signed out on this browser"; #234 a failed Verify request read
 *   "That code didn't match" (source checks: Login has no render harness).
 * @mutate src/pages/auth/Login.tsx |       {notice && !mfaChallenge && ( |       {notice && (
 * @mutate src/pages/auth/Login.tsx | toast.error(isAuthNetworkFailure(error) ? authConnectionTrouble() : t("login.mfaWrongCode")); | toast.error(t("login.mfaWrongCode"));
 *   #224 the unsubscribe buttons were Title Case ("Turn Off New-Job Emails").
 * @mutate src/pages/auth/Unsubscribe.tsx |     confirm: "Turn off new-job emails", |     confirm: "Turn Off New-Job Emails",
 *   #162 /support links from the front door prefilled an English subject in Spanish.
 *   (Q3-40 review 12-7: Unsubscribe no longer prefills /support; it sends the stop request itself, so the mutation
 *   moved to Forgot password's prefill and the count below is exact.)
 * @mutate src/pages/auth/ForgotPassword.tsx | encodeURIComponent(wordInLang("fd.sub.resetEmail", "My password reset email didn’t arrive")) | encodeURIComponent("My password reset email didn’t arrive")
 * The SignupPending resend-on-network-failure case (#22) is in src/pages/auth/SignupPending.test.tsx.
 *
 * @mutate src/lib/authErrors.ts |     return wl("fd.auth.mismatch", "That email or password doesn’t match. Give it another try."); |     return "That email or password doesn’t match. Give it another try.";
 * @mutate src/lib/authErrors.ts |   return wl("fd.auth.connection", "Connection trouble. Check your signal and try again."); |   return "Connection trouble. Check your signal and try again.";
 * @mutate src/lib/authErrors.ts |   if (msg.includes("rate") && msg.includes("limit")) {\n    return wl("forgot.tooMany", AUTH_RATE_LIMIT_MESSAGE); |   if (msg.includes("rate") && msg.includes("limit")) {\n    return AUTH_RATE_LIMIT_MESSAGE;
 * @mutate src/components/Navbar.tsx |   useLanguage();\n |
 * @mutate src/components/Navbar.tsx |  label={wordInLang("fd.nav.helprHome", "Louisiana Helpr home")} /> |  />
 * @mutate src/pages/auth/signupPending/ConfirmLinkPanel.tsx |       <Button asChild variant="outline" size="authMain" className="w-full rounded-full"> |       <Button asChild variant="outline" className="w-full rounded-full">
 * @mutate src/pages/auth/SignupPending.tsx | encodeURIComponent(wl("fd.pend.supportSubject", "My confirmation email didn’t arrive")) | encodeURIComponent("My confirmation email didn’t arrive")
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { es } from "@/lib/i18n/es";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { verifyOtp: async () => ({ error: null }) } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import Navbar from "@/components/Navbar";
import { GIFT_CLAIM_NOTICE, gatedPageNotice, loginNotice, loginNoticeInLang } from "@/pages/auth/loginNotice";
import { enPublic } from "@/lib/i18n/enPublic";
import { enScreens } from "@/lib/i18n/enScreens";
import { ConfirmLinkPanel } from "@/pages/auth/signupPending/ConfirmLinkPanel";
import {
  AUTH_RATE_LIMIT_MESSAGE,
  EMAIL_NOT_CONFIRMED_MESSAGE,
  describeWeakPassword,
  friendlyAuthError,
  isAuthNetworkFailure,
  recognizedAuthError,
  weakPasswordWords,
} from "@/lib/authErrors";

const ROOT = resolve(__dirname, "../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const RAW = [
  "Invalid login credentials",
  "Email not confirmed",
  "Email rate limit exceeded",
  "For security purposes, you can only request this after 40 seconds",
  "captcha protection: request disallowed (timeout-or-duplicate)",
  "Failed to fetch",
  "Load failed",
  "User already registered",
];

describe("walk 12-1 front door", () => {
  it("#21 every auth error line has its own Spanish", () => {
    const keys = Object.keys(enFrontDoor).filter((k) => k.startsWith("fd.auth.")) as (keyof typeof enFrontDoor)[];
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], `${k} stayed English`).not.toBe(enFrontDoor[k]);
    }
  });

  it("#21 English readers see the same English as before (no em dash in the fallback)", () => {
    expect(recognizedAuthError("Invalid login credentials")).toBe("That email or password doesn’t match. Give it another try.");
    expect(recognizedAuthError("Email not confirmed")).toBe(EMAIL_NOT_CONFIRMED_MESSAGE);
    expect(recognizedAuthError("Email rate limit exceeded")).toBe(AUTH_RATE_LIMIT_MESSAGE);
    expect(recognizedAuthError("Load failed")).toBe("Connection trouble. Check your signal and try again.");
    expect(friendlyAuthError("never seen")).toBe("Couldn’t log you in. Give it another try.");
    expect(friendlyAuthError("never seen")).not.toContain("—");
  });

  it("#21 in Spanish every recognised auth error, the fallback and the weak-password words are Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(recognizedAuthError("Invalid login credentials")).toBe(es["fd.auth.mismatch"]);
    expect(recognizedAuthError("Email not confirmed")).toBe(es["login.confirmEmailFirst"]);
    expect(recognizedAuthError("Email rate limit exceeded")).toBe(es["forgot.tooMany"]);
    expect(recognizedAuthError("For security purposes, you can only request this after 40 seconds")).toBe(es["forgot.tooMany"]);
    expect(recognizedAuthError("captcha protection: request disallowed (timeout-or-duplicate)")).toBe(es["fd.auth.captcha"]);
    expect(recognizedAuthError("Failed to fetch")).toBe(es["fd.auth.connection"]);
    expect(recognizedAuthError("Load failed")).toBe(es["fd.auth.connection"]);
    expect(recognizedAuthError("User already registered")).toBe(es["fd.auth.exists"]);
    expect(friendlyAuthError("never seen")).toBe(es["fd.auth.signInFailed"]);
    expect(weakPasswordWords({ reasons: ["pwned"] })).toBe(es["fd.auth.pwned"]);
    expect(describeWeakPassword("Password should be at least 12 characters.")).toBe("Su contraseña necesita al menos 12 caracteres.");
    for (const raw of RAW) expect(recognizedAuthError(raw), raw).not.toMatch(/Give it|Try signing|Check your signal|Too many attempts|Confirm your email/);
  });

  it("#22 a transport failure is told apart from a server answer", () => {
    expect(isAuthNetworkFailure({ name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 })).toBe(true);
    expect(isAuthNetworkFailure({ message: "Load failed" })).toBe(true);
    expect(isAuthNetworkFailure({ message: "User not found", status: 400 })).toBe(false);
    expect(isAuthNetworkFailure({ message: "Email rate limit exceeded", status: 429 })).toBe(false);
    expect(isAuthNetworkFailure(null)).toBe(false);
  });

  it("#23 the public header follows a switch to Spanish without a parent re-render, logo name included", async () => {
    render(<MemoryRouter initialEntries={["/"]}><Navbar landing /></MemoryRouter>);
    expect(screen.getAllByText("Join / Log in")).toHaveLength(2); // the phone's words and the button's
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    expect(screen.getAllByText(es["g.joinOrLogIn"])).toHaveLength(2);
    expect(screen.queryByText("Join / Log in")).toBeNull();
    expect(document.querySelector('a[aria-label="Louisiana Helpr home"]')).toBeNull();
    expect(document.querySelector(`a[aria-label="${es["fd.nav.helprHome"]}"]`)).toBeTruthy();
  });

  it("#24 the expired-link panel's buttons are the 48px authMain buttons", () => {
    render(<MemoryRouter><ConfirmLinkPanel token={null} email="a@b.co" setEmail={() => {}} onConfirmed={() => {}} onResend={() => {}} resending={false} resendCooldown={0} /></MemoryRouter>);
    const send = screen.getByRole("button", { name: "Send a new link" });
    const login = screen.getByRole("link", { name: "Log in" });
    for (const el of [send, login]) expect(el.className.split(/\s+/)).toContain("h-12");
  });

  it("#24 / #100 / #101 Check your email (both views) ends with the English / Español line; the support subject is Spanish", () => {
    const src = code("src/pages/auth/SignupPending.tsx");
    expect(src.match(/<LanguageToggle \/>/g)?.length).toBe(2);
    expect(src).toContain('encodeURIComponent(wl("fd.pend.supportSubject"');
    expect(es["fd.pend.supportSubject"]).not.toBe(enFrontDoor["fd.pend.supportSubject"]);
  });

  it("#65 a signed-out gift-card claim link names the gift and the way in for someone new, in both languages", async () => {
    const redirect = "/profile?tab=gift_card&claim=abc123";
    expect(gatedPageNotice(redirect)).toBe(GIFT_CLAIM_NOTICE);
    expect(gatedPageNotice("/profile?tab=gift_card")).toBe("Log in to see your profile.");
    const { notice } = loginNotice({ oauthError: null, connect: null, signedOutForInactivity: false, arrivedFromSignup: false, bouncedFromGatedRoute: true, redirect });
    expect(notice).toBe(GIFT_CLAIM_NOTICE);
    expect(enPublic["ln.p.giftClaim"]).toBe(GIFT_CLAIM_NOTICE);
    setLang("es");
    await ensureLangLoaded();
    expect(loginNoticeInLang(GIFT_CLAIM_NOTICE)).toBe(es["ln.p.giftClaim"]);
    expect(es["ln.p.giftClaim"]).toContain(es["authTabs.signup"]);
  });

  it("#98 the profile gate's words: no em dash, curly apostrophe", () => {
    expect(enScreens["profileGate.photoPublic"]).toBe("Public: shown on your profile to anyone on Helpr.");
    expect(enScreens["profileGate.consentIntro"]).toContain("you’re in");
    expect(enScreens["profileGate.consentIntro"]).not.toContain("'");
  });

  it("#104 a job deep link with no job falls back to the dictionary's title, Trabajo in Spanish", () => {
    const src = code("src/pages/jobs/JobDetail.tsx");
    expect(src).toContain('job.title : w("jobPage.title", "Job");');
    expect(es["jobPage.title"]).toBe("Trabajo");
  });

  it("#233 / #234 the two-step screen: no signed-out notice over it, and a dropped Verify is the connection line", () => {
    const src = code("src/pages/auth/Login.tsx");
    expect(src).toContain("{notice && !mfaChallenge && (");
    expect(src.match(/\{notice && /g)?.length).toBe(1);
    const verify = src.slice(src.indexOf("const handleVerifyMfa"), src.indexOf("const cancelMfa"));
    expect(verify).toContain('toast.error(isAuthNetworkFailure(error) ? authConnectionTrouble() : t("login.mfaWrongCode"));');
  });

  it("#224 the unsubscribe buttons are sentence case, in the page and the English dictionary", () => {
    const src = code("src/pages/auth/Unsubscribe.tsx");
    const labels = [...src.matchAll(/(?:confirm|undo): "([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThan(4);
    const en = enFrontDoor as Record<string, string>;
    for (const l of [...labels, ...Object.keys(en).filter((k) => /^fd\.unsub\.\w+\.(confirm|undo)$/.test(k)).map((k) => en[k])]) {
      expect(l.split(" ").slice(1).filter((w) => /^[A-Z]/.test(w)), l).toEqual([]);
    }
  });

  it("#162 every /support subject the front-door pages prefill goes through the dictionary, with its own Spanish", () => {
    const files = ["src/pages/auth/Unsubscribe.tsx", "src/pages/auth/ForgotPassword.tsx", "src/pages/auth/AccountBanned.tsx", "src/pages/auth/SignupPending.tsx"];
    let n = 0;
    for (const f of files) {
      const src = code(f);
      for (const m of src.matchAll(/\/support\?topic=\w+&subject=(.{0,60})/g)) {
        n += 1;
        expect(m[1], f).toMatch(/^\$\{encodeURIComponent\((?:wl|wordInLang)\("fd\.(?:sub|pend)\./);
      }
    }
    expect(n).toBe(4); // ForgotPassword 1, AccountBanned 2, SignupPending 1 (Unsubscribe sends its own request, Q3-40)
    const en = enFrontDoor as Record<string, string>;
    for (const k of Object.keys(en).filter((key) => key.startsWith("fd.sub."))) expect((es as Record<string, string>)[k], k).not.toBe(en[k]);
  });
});

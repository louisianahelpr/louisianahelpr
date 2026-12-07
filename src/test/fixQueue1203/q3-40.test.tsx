/**
 * Fix queue 12-03, Q3-40 (front door: SignupPending, Unsubscribe, signupHelpers). One test per finding, named by its id.
 *
 * @mutate src/pages/auth/Unsubscribe.tsx | data-unsub-stop-all="">{wl("fd.unsub.stopAll", "Stop all emails")} | data-unsub-stop-all="">{wl("fd.unsub.askStop", "Ask us to stop all emails")}
 * @mutate src/pages/auth/SignupPending.tsx |               <OpenMailButton email={prefillEmail} />\n |
 * @mutate src/pages/auth/SignupPending.tsx | {!keptHere && <Button | {<Button
 * @mutate src/pages/auth/SignupPending.tsx | const sayConfirmedHere = () => toast.success( | const sayConfirmedHere = () => void (
 * @mutate src/pages/auth/completeProfile/CheckingProfileCard.tsx | {slow && ( | {false && (
 * @mutate src/pages/auth/signup/SignupStep1.tsx |  {...{ passwordrules: NEW_PASSWORD_RULES }} /> |  />
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));
const getSessionMock = vi.hoisted(() => vi.fn());
const verifyOtpMock = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resend: vi.fn(),
      verifyOtp: (...a: unknown[]) => verifyOtpMock(...a),
      getSession: (...a: unknown[]) => getSessionMock(...a),
      refreshSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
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
import Unsubscribe from "@/pages/auth/Unsubscribe";
import { mailboxFor } from "@/pages/auth/signupPending/OpenMailButton";
import { CheckingProfileCard, CHECKING_PROFILE_SLOW_MS } from "@/pages/auth/completeProfile/CheckingProfileCard";
import { NEW_PASSWORD_RULES, PASSWORD_MIN_LENGTH } from "@/pages/auth/signup/signupHelpers";
import { SIGNUP_WORDS } from "../../../supabase/functions/_shared/email-templates/authEmailWords";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";
import { t } from "@/lib/i18n/language";
import { PENDING_SIGNUP_EMAIL_SESSION_KEY } from "@/lib/pendingSignup";
import { takeSignupRedirect, rememberSignupRedirect } from "@/lib/jobIntent";
import { CONFIRM_LINK_RESUME_PATHS } from "../../../supabase/functions/_shared/confirmLink";

const unconfirmed = { data: { session: { user: { email: "jane@gmail.com", email_confirmed_at: null } } }, error: null };

function renderPending(path = "/signup-pending") {
  return render(
    <MemoryRouter initialEntries={[{ pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", state: { email: "jane@gmail.com" } }]}>
      <SignupPending />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  navigateMock.mockReset();
  toastFn.success.mockReset();
  getSessionMock.mockReset().mockResolvedValue(unconfirmed);
  verifyOtpMock.mockReset().mockResolvedValue({ error: null });
  sessionStorage.removeItem(PENDING_SIGNUP_EMAIL_SESSION_KEY);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Q3-40 Unsubscribe", () => {
  it("V-657 a bad link makes Stop all emails the filled main action and logging in the outline one", () => {
    window.history.replaceState(null, "", "/unsubscribe");
    const { container } = render(<MemoryRouter initialEntries={["/unsubscribe"]}><Unsubscribe /></MemoryRouter>);
    const stop = container.querySelector<HTMLAnchorElement>("[data-unsub-stop-all]")!;
    const login = container.querySelector<HTMLAnchorElement>("[data-unsub-log-in]")!;
    expect(stop.textContent).toBe("Stop all emails");
    expect(login.textContent).toBe("Log in to choose which emails you get");
    // Order: the stop action comes first, and it is the filled (primary) one.
    expect(stop.compareDocumentPosition(login) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stop.className).toContain("btn-grad-primary");
    expect(login.className).not.toContain("btn-grad-primary");
    expect(container.textContent).toContain("This unsubscribe link has expired, but you can still stop emails below.");
    expect(container.textContent).not.toContain("Ask us to stop all emails");
  });
});

describe("Q3-40 Check your email", () => {
  it("V-071 the address is shown in bold with 'Wrong address? Change it' right under it", async () => {
    const { container } = renderPending();
    const bold = await screen.findByText("jane@gmail.com", { selector: "span" });
    expect(bold.className).toContain("font-semibold");
    const change = container.querySelector<HTMLAnchorElement>("[data-pending-start-over]")!;
    expect(change.textContent).toBe("Change it");
    // Right under the address sentence: before the numbered steps.
    const step1 = container.querySelector("[data-pending-step='1']")!;
    expect(change.compareDocumentPosition(step1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bold.compareDocumentPosition(change) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("V-072 FTU-1694 step 1 names the sender and says to check Spam or Promotions before any resend; Resend stays", async () => {
    const { container } = renderPending();
    await screen.findByText("jane@gmail.com", { selector: "span" });
    expect(container.querySelector("[data-pending-step='1']")!.textContent).toBe("Open the email from Louisiana Helpr.");
    expect(container.querySelector("[data-pending-find-email]")!.textContent).toContain("Not there? Check Spam or Promotions.");
    expect(screen.getByRole("button", { name: "Resend" })).toBeTruthy();
  });

  it("FTU-0010 the sender address and subject are named, and a Gmail address gets an Open Gmail button", async () => {
    const { container } = renderPending();
    await screen.findByText("jane@gmail.com", { selector: "span" });
    const find = container.querySelector("[data-pending-find-email]")!.textContent ?? "";
    expect(find).toContain("noreply@louisianahelpr.com");
    expect(find).toContain("Confirm your email for Louisiana Helpr");
    const open = container.querySelector<HTMLAnchorElement>("[data-pending-open-mail]")!;
    expect(open.textContent).toBe("Open Gmail");
    expect(open.getAttribute("href")).toBe("https://mail.google.com/");
    expect(mailboxFor("a@hotmail.com")?.href).toBe("https://outlook.live.com/mail/");
    expect(mailboxFor("a@yahoo.com")?.label).toBe("Open Yahoo Mail");
    expect(mailboxFor("a@my-own-domain.com"), "an unknown provider gets no guessed button").toBeNull();
    expect(mailboxFor("")).toBeNull();
  });

  it("FTU-0011 Resend, Log in (a button) and support come before the While you wait block; step 3 is an action", async () => {
    const { container } = renderPending();
    await screen.findByText("jane@gmail.com", { selector: "span" });
    const resend = screen.getByRole("button", { name: "Resend" });
    const login = container.querySelector("[data-pending-login-button]")!;
    const support = container.querySelector("[data-pending-support]")!;
    const wait = screen.getByTestId("pending-while-you-wait");
    expect(login.tagName).toBe("A");
    expect(login.textContent).toBe("Log in");
    expect(resend.compareDocumentPosition(login) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(login.compareDocumentPosition(support) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(support.compareDocumentPosition(wait) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector("[data-pending-step='3']")!.textContent).toBe("Then you’re in: post, apply, buy or sell.");
  });

  it("FTU-1694 a guest whose post is kept here is not offered Start a post", async () => {
    rememberSignupRedirect(CONFIRM_LINK_RESUME_PATHS.post);
    try {
      const { container } = renderPending();
      await screen.findByTestId("pending-kept-here");
      expect(container.querySelector("[data-pending-while-row] a[href='/post-job']")).toBeNull();
    } finally {
      takeSignupRedirect();
    }
    cleanup();
    const plain = renderPending();
    await screen.findByText("jane@gmail.com", { selector: "span" });
    expect(plain.container.querySelector("[data-pending-while-row] a[href='/post-job']")).not.toBeNull();
  });

  it("FTU-0015 confirming from the email link says it worked here and to go back to the app or first window", async () => {
    renderPending("/signup-pending?token_hash=abcdefgh1234&type=signup");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm my email" }));
    await vi.waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(toastFn.success).toHaveBeenCalledWith(
      "Email confirmed. You’re logged in here. Started in the Louisiana Helpr app or another window? Open it and tap Log in.",
      { id: "email-confirmed" },
    );
  });

  it("FTU-0014 the email says there are two taps, and the page says this is the second one", async () => {
    expect(SIGNUP_WORDS.en.body).toMatch(/Tap the button below, then tap Confirm my email on the page that opens\.$/);
    expect(SIGNUP_WORDS.es.body).toContain("luego toque Confirmar mi correo");
    renderPending("/signup-pending?token_hash=abcdefgh1234&type=signup");
    expect(await screen.findByRole("heading", { name: "One more tap" })).toBeTruthy();
    expect(screen.getByText("Tap the button to finish confirming your email.")).toBeTruthy();
    expect(screen.queryByText("One tap and your account is ready.")).toBeNull();
  });
});

describe("Q3-40 Setting up your account", () => {
  it("FTU-0111 speaks to a new account, has no X on Log out, and after 20 s offers Try again and support", () => {
    vi.useFakeTimers();
    const onRetry = vi.fn();
    const { container } = render(<CheckingProfileCard signingOut={false} onSignOut={() => {}} onRetry={onRetry} t={t} />);
    const h1 = container.querySelector("h1")!;
    expect(h1.textContent).toBe("Setting up your account");
    expect(h1.className).toContain("text-ds-16");
    expect(container.textContent).toContain("This takes a few seconds.");
    expect(container.textContent).not.toMatch(/previous submission|saved profile/);
    expect(screen.getByRole("button", { name: "Log out" }).querySelector("svg")).toBeNull();
    expect(container.querySelector("[data-checking-profile-slow]")).toBeNull();
    act(() => { vi.advanceTimersByTime(CHECKING_PROFILE_SLOW_MS); });
    expect(container.textContent).toContain("This is taking longer than usual.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe("/support");
    expect(readFileSync("src/pages/auth/CompleteProfile.tsx", "utf8")).toContain("onRetry={() => void refresh()}");
  });
});

describe("Q3-40 password fields (interim until the owner shortens the rule)", () => {
  it("FTU-0018 FTU-1695 new-password fields carry passwordrules matching the server rule", () => {
    expect(NEW_PASSWORD_RULES).toBe(`minlength: ${PASSWORD_MIN_LENGTH}; required: lower; required: upper; required: digit; required: [-!@#$%^&*()_+=?];`);
    expect(readFileSync("src/pages/auth/signup/SignupStep1.tsx", "utf8")).toContain('autoComplete="new-password" {...{ passwordrules: NEW_PASSWORD_RULES }}');
    expect(readFileSync("src/pages/auth/ResetPassword.tsx", "utf8").match(/\{\.\.\.\{ passwordrules: NEW_PASSWORD_RULES \}\}/g)).toHaveLength(2);
  });
});

describe("Q3-40 copy in both languages", () => {
  it("V-657 V-071 V-072 FTU-0010 FTU-0011 FTU-0014 FTU-0015 FTU-0111 every new string has English and Spanish, with no em dashes", () => {
    const fd = Object.keys(enFrontDoor).filter((k) => /^fd\.(unsub\.(badBodyStop|stopAll|logInChoose)|pend\.(confirmedHere|changeIt|step1From|step1Find|step3Then|confirmedQ|stillNothingShort|open\w+|oneMoreTapTitle)|confirm\.oneMoreTap)$/.test(k));
    expect(fd.length).toBeGreaterThan(15);
    const esFd = esFrontDoor as Record<string, string>;
    const enFd = enFrontDoor as Record<string, string>;
    for (const k of fd) {
      expect(esFd[k], k).toBeTruthy();
      expect(enFd[k]).not.toContain("—");
      expect(esFd[k]).not.toContain("—");
    }
    const screens = enScreens as Record<string, string>;
    const esAll = es as Record<string, string>;
    for (const k of ["profileGate.settingUp", "profileGate.settingUpBody", "profileGate.slow", "profileGate.tryAgain"]) {
      expect(screens[k], k).toBeTruthy();
      expect(esAll[k], k).toBeTruthy();
    }
  });
});

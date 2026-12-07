/**
 * Fix queue 12-03, Q3-04 (front door: landing, sign-up, the shared-job page, the boot screen). One test per finding,
 * each named with its id (merged repeats named beside the finding they repeat).
 *
 * @mutate src/components/landing/SectionsShowcase.tsx |         {start && !soon && !pending && ( |         {false && (
 * @mutate src/components/landing/SectionsShowcase.tsx |         {start && !soon && !pending && ( |         {start && (
 * @mutate src/components/auth/SocialAuthButtons.tsx |     if (!choice \|\| choice.intent !== "signup" \|\| autoStarted.current === choice.choiceId) return; |     if (true) return;
 * @mutate src/components/auth/SocialAuthButtons.tsx |         onChoose(intent === "signup" ? { ...result.choice, intent } : result.choice); |         onChoose(result.choice);
 * @mutate src/lib/oauthRedirectError.ts | choice, ...(pending.intent === "signup" ? { intent: "signup" as const } : {}) }); | choice });
 * @mutate src/components/dashboard/GuestJobPage.tsx |           <li>{wordInLang("pub.job.how1", "Apply free.")}</li> |
 * @mutate src/components/landing/hireSteps.ts |   { title: "Pay safely through Helpr", | { title: "Pay when it’s done",
 * @mutate src/components/landing/SectionsShowcase.tsx |             {w("landing.costsLine", COSTS_LINE)}{" "} |             {" "}
 * @mutate index.html |         setTimeout(slowHint, EARLY_MS); |
 * @mutate index.html |             var ink = dark ? "#F1EEE7" : "#2E2F22"; |             var ink = "#2E2F22";
 * @mutate src/components/auth/SocialAuthButtons.tsx |       <p data-in-app-way-out="">{t("auth.inAppWayOut")}</p> |
 * @mutate src/components/landing/LandingProof.tsx | "Mowed 2 yards in New Iberia") | "2 yards in New Iberia")
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { scriptElements } from "../../../scripts/csp/inline-scripts.mjs";

const state = vi.hoisted(() => ({ open: null as Set<string> | null }));
vi.mock("@/components/landing/useSectionsOpen", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/landing/useSectionsOpen")>();
  return { ...real, useSectionsOpen: () => ({ open: state.open }) };
});
vi.mock("@/lib/routePrefetch", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/routePrefetch")>();
  return { ...real, whenPageSettled: () => () => {}, prefetchRoute: () => {} };
});
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => false }));
vi.mock("@/lib/identityCheckSwitch", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/identityCheckSwitch")>();
  return { ...real, useIdentityCheckOnStore: () => false };
});
const auth = vi.hoisted(() => ({ signInWithProvider: vi.fn(), continueAsNewAccount: vi.fn() }));
vi.mock("@/lib/socialAuth", () => ({ SOCIAL_SIGN_IN_ENABLED: true, signInWithProvider: auth.signInWithProvider, continueAsNewAccount: auth.continueAsNewAccount }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } } }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/components/jobs/ShareJobButton", () => ({ ShareJobButton: () => null }));
const toasts = vi.hoisted(() => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock("sonner", () => toasts);
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { SectionsShowcase, TrustAndJoin } = await import("@/components/landing/SectionsShowcase");
const { SocialAuthButtons } = await import("@/components/auth/SocialAuthButtons");
const { GuestJobPage } = await import("@/components/dashboard/GuestJobPage");
const { GuestJobPreview } = await import("@/components/dashboard/GuestJobPreview");
const { LandingProof } = await import("@/components/landing/LandingProof");
const { HIRE_STEPS } = await import("@/components/landing/hireSteps");
const { DECLUTTER_SHELL } = await import("@/components/landing/LandingBrowseShell");
const { enLanding } = await import("@/lib/i18n/enLanding");
const { esLanding } = await import("@/lib/i18n/esLanding");
const { enPublic } = await import("@/lib/i18n/enPublic");
const { esPublic } = await import("@/lib/i18n/esPublic");
const { enScreens } = await import("@/lib/i18n/enScreens");
const { FAQ_SECTIONS } = await import("@/pages/info/helpCenter/helpCenterContent");
const { FAQ_SECTIONS_ES } = await import("@/pages/info/helpCenter/helpCenterContentEs");
const { markOAuthPending, captureOAuthRedirectError, takeOAuthRedirectError } = await import("@/lib/oauthRedirectError");
const { loginNotice } = await import("@/pages/auth/loginNotice");

const inRouter = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  auth.signInWithProvider.mockReset();
  auth.continueAsNewAccount.mockReset();
  state.open = null;
});

describe("Q3-04 landing", () => {
  it("FTU-0030 FTU-1684: an open card has one start link (Post a job, Sell an item); none while the answer is pending", () => {
    state.open = null; // pending: fail closed (F009)
    const pending = inRouter(<SectionsShowcase />);
    expect(pending.container.querySelector('[data-testid^="landing-start-"]')).toBeNull();
    pending.unmount();

    state.open = new Set(["declutter", "jobs"]);
    const { container } = inRouter(<SectionsShowcase />);
    const post = container.querySelector<HTMLAnchorElement>('[data-section="jobs"] [data-testid="landing-start-jobs"]');
    const sell = container.querySelector<HTMLAnchorElement>('[data-section="declutter"] [data-testid="landing-start-declutter"]');
    expect(post?.getAttribute("href")).toBe("/post-job");
    expect(post?.textContent).toBe("Post a job");
    expect(sell?.getAttribute("href")).toBe("/declutter/sell");
    expect(sell?.textContent).toBe("Sell an item");
    // Never stretched over the whole card (the Jobs card is also for finding work).
    for (const a of [post, sell]) expect(a?.className ?? "").not.toMatch(/after:absolute|after:inset/);
    // Exactly one of each on the landing's cards.
    expect(container.querySelectorAll('a[href="/post-job"]')).toHaveLength(1);
    expect(container.querySelectorAll('a[href="/declutter/sell"]')).toHaveLength(1);
    expect(esLanding["landing.card.postJob"]).toBeTruthy();
    expect(esLanding["landing.card.sell"]).toBeTruthy();
  });

  it("FTU-0037: the cards and the Declutter line say what a Helpr and Declutter are", () => {
    state.open = new Set(["declutter", "jobs"]);
    const { container } = inRouter(<SectionsShowcase />);
    expect(container.querySelector('[data-section="jobs"]')?.textContent).toContain("a local neighbor who takes on everyday jobs");
    expect(container.querySelector('[data-section="declutter"]')?.textContent).toContain("Buy and sell used things with Louisiana neighbors");
    expect(DECLUTTER_SHELL.line).toBe("Used things from neighbors. Pick it up, meet up, or have a Helpr deliver it.");
    expect(enLanding["landing.shell.declutterLine"]).toBe(DECLUTTER_SHELL.line);
    expect(esLanding["landing.blurb.jobs"]).toMatch(/vecino/);
  });

  it("V-047 FTU-0036: the money band says what things cost and links the Fees page", () => {
    inRouter(<TrustAndJoin />);
    const line = screen.getByTestId("landing-money-costs");
    expect(line.textContent).toContain("Posting a job and listing an item are free.");
    expect(line.textContent).toContain("Any fee is shown before you pay.");
    expect(screen.getByTestId("landing-money-fees").getAttribute("href")).toBe("/fees");
    expect(esLanding["landing.costsLine"]).toMatch(/gratis/);
    expect(esLanding["landing.costsLink"]).toBeTruthy();
    // The facts are /fees's own.
    expect(enPublic["fees.postFree"]).toBe("Posting a job is free.");
    expect(enPublic["fees.declutter"]).toContain("The seller receives the whole item price.");
  });

  it("FTU-0033: the hire steps say when the money is taken, never 'Pay when it's done'", () => {
    expect(HIRE_STEPS[2]).toEqual({ title: "Pay safely through Helpr", desc: "You pay when you hire (by card) or when you post (by bank). Helpr holds the money until you approve the work." });
    expect(enLanding["landing.how.hire3Title"]).toBe(HIRE_STEPS[2].title);
    expect(enLanding["landing.how.hire3Desc"]).toBe(HIRE_STEPS[2].desc);
    expect(esLanding["landing.how.hire3Title"]).toBe("Pague de forma segura con Helpr");
    const all = JSON.stringify([HIRE_STEPS, enLanding]);
    expect(all).not.toMatch(/Pay when it(’|')s done/);
  });

  it("FTU-1689: a Helpr is defined on the landing and in Help > Getting started", () => {
    expect(HIRE_STEPS[1].desc).toBe("Helprs are local neighbors who take jobs. See who applied and chat before you hire.");
    expect(enLanding["landing.how.hire2Desc"]).toBe(HIRE_STEPS[1].desc);
    const start = FAQ_SECTIONS.find((s) => s.topic === "Getting Started")!;
    const qs = start.items.map((i) => i.q);
    expect(qs).toEqual(expect.arrayContaining(["What's a Helpr?", "How does hiring work?", "What does it cost?"]));
    expect(start.items.find((i) => i.q === "What's a Helpr?")!.a).toContain("A Louisiana neighbor who does jobs through the app.");
    const es = FAQ_SECTIONS_ES.find((s) => s.topic === "Getting Started")!;
    expect(es.items.length).toBe(start.items.length);
    expect(es.items.map((i) => i.q)).toContain("¿Qué es un Helpr?");
  });

  it("V-048: the finished job card says what the work was", () => {
    inRouter(<LandingProof />);
    expect(screen.getByTestId("landing-proof").textContent).toContain("Mowed 2 yards in New Iberia");
    expect(screen.getByTestId("landing-proof").textContent).toContain("Done on Helpr");
    expect(esLanding["landing.proof.yards"]).toMatch(/^Cortó/);
  });
});

describe("Q3-04 shared job page", () => {
  const job = { id: "j1", title: "Mow the yard", category: "yard_work", budget: 71, location: "Lafayette, LA", description: "Front and back.", helper_fee_flat_cents: 0, helper_fee_percent: null } as unknown as Parameters<typeof GuestJobPage>[0]["job"];

  it("FTU-0142: under Sign up to apply, what applying means and how pay works, plus Post a job; the sheet says joining is free", () => {
    inRouter(<GuestJobPage job={job} onSignUp={() => {}} onBrowse={() => {}} />);
    const how = document.querySelector("[data-guest-job-how]");
    expect([...(how?.querySelectorAll("li") ?? [])].map((l) => l.textContent)).toEqual([
      "Apply free.",
      "Get picked: the person who posted the job picks you, and you accept.",
      "Get paid when it’s done: their payment is held safely, then released to you once the work is approved.",
    ]);
    const post = document.querySelector<HTMLAnchorElement>("[data-guest-job-post]");
    expect(post?.getAttribute("href")).toBe("/post-job");
    expect(post?.textContent).toBe("Need help like this? Post a job");
    cleanup();
    inRouter(<GuestJobPreview job={job} onClose={() => {}} onSignUp={() => {}} />);
    expect(document.querySelector("[data-guest-job-pay-note]")?.textContent).toBe(
      "Joining is free. Their payment is held safely and released to you once the work is approved.");
    for (const k of ["pub.job.how1", "pub.job.how2", "pub.job.how3", "pub.job.needHelp", "pub.job.payNote"] as const) {
      expect(enPublic[k], k).toBeTruthy();
      expect((esPublic as Record<string, string>)[k], k).toBeTruthy();
    }
  });
});

describe("Q3-04 sign-up", () => {
  const CHOICE = { choiceId: "11111111-2222-3333-4444-555555555555", relay: false, provider: "apple" as const, idToken: "tok" };

  it("FTU-0004: Apple from Create account makes the account at once (no 'Is this your first time here?')", async () => {
    auth.signInWithProvider.mockResolvedValue({ kind: "choose", choice: CHOICE });
    auth.continueAsNewAccount.mockResolvedValue({ kind: "redirecting" });
    inRouter(<SocialAuthButtons intent="signup" />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Continue with Apple/i })); });
    expect(auth.signInWithProvider).toHaveBeenCalledWith("apple", expect.objectContaining({ intent: "signup" }));
    await waitFor(() => expect(auth.continueAsNewAccount).toHaveBeenCalledTimes(1));
    expect(auth.continueAsNewAccount.mock.calls[0][0]).toMatchObject({ choiceId: CHOICE.choiceId, intent: "signup" });
    expect(screen.queryByText(/first time here/i)).toBeNull();
  });

  it("FTU-0004: a tap that started on Log in still asks (no automatic new account)", async () => {
    auth.signInWithProvider.mockResolvedValue({ kind: "choose", choice: CHOICE });
    inRouter(<SocialAuthButtons />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Continue with Apple/i })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(auth.continueAsNewAccount).not.toHaveBeenCalled();
  });

  it("FTU-0004: the web round trip remembers the Create account intent through the refusal, to Login's choice", () => {
    sessionStorage.clear();
    takeOAuthRedirectError();
    markOAuthPending("google", "/home", "signup");
    const desc = `lh_account_choice:${CHOICE.choiceId}`;
    const u = new URL(`/home?error=access_denied&error_description=${encodeURIComponent(desc)}`, "https://www.louisianahelpr.com");
    const loc = { pathname: u.pathname, search: u.search, hash: u.hash } as Location;
    const hist = { state: null, replaceState: () => {} } as unknown as History;
    const got = captureOAuthRedirectError(loc, hist);
    expect(got).toMatchObject({ code: "account_choice", intent: "signup", choice: { choiceId: CHOICE.choiceId } });
    const { accountChoice } = loginNotice({ oauthError: got, connect: null, signedOutForInactivity: false, sessionLost: false, hadSessionHere: false, arrivedFromSignup: false, bouncedFromGatedRoute: false });
    expect(accountChoice).toMatchObject({ intent: "signup", provider: "google" });
    // Without the intent (a Log in tap), nothing is added.
    sessionStorage.clear();
    takeOAuthRedirectError();
    markOAuthPending("google", "/home");
    expect(captureOAuthRedirectError(loc, hist)?.intent).toBeUndefined();
  });

  it("FTU-0019: inside Facebook's browser, a way out: open in your browser, and Copy link", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 [FBAN/FBIOS;FBAV/470.0.0.40.94]");
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    inRouter(<SocialAuthButtons />);
    expect(document.querySelector("[data-in-app-way-out]")?.textContent).toBe(enScreens["auth.inAppWayOut"]);
    expect(enScreens["auth.inAppWayOut"]).toContain("Open in external browser");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy link" })); });
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(toasts.toast).toHaveBeenCalledWith("Link copied", expect.anything());
  });
});

describe("Q3-04 boot screen (index.html, the real inline script)", () => {
  const html = readFileSync(join(process.cwd(), "index.html"), "utf8");
  const watchdog = (scriptElements(html) as { body: string }[]).find((s) => s.body.includes('"helpr_chunk_reload_at"'))!;
  let removeListeners: (() => void) | null = null;

  beforeEach(() => {
    document.documentElement.removeAttribute("data-theme");
    document.head.innerHTML = "";
    document.body.innerHTML = '<div id="boot-loader"><div class="boot-foot"><p class="boot-name">Louisiana Helpr</p></div></div>';
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => ({ status: 201 })));
    const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
    const orig = window.addEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation((t, l, o) => {
      added.push([t, l, o]);
      orig(t, l, o);
    });
    removeListeners = () => added.forEach(([t, l, o]) => window.removeEventListener(t, l, o));
  });
  afterEach(() => {
    removeListeners?.();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute("data-theme");
  });

  it("FTU-1126: still on the startup screen at 8 s with downloads unfinished, it says so and offers Reload", () => {
    vi.useFakeTimers();
    const s = document.createElement("script");
    s.src = "/assets/index-slow.js";
    document.head.appendChild(s);
    new Function(watchdog.body)();
    vi.advanceTimersByTime(7900);
    expect(document.getElementById("boot-reload")).toBeNull();
    vi.advanceTimersByTime(200);
    const hint = document.querySelector("#boot-loader .boot-slow");
    expect(hint?.getAttribute("role")).toBe("status");
    expect(hint?.textContent).toBe("Still loading… slow connection? Reload");
    expect(document.getElementById("boot-reload")?.tagName).toBe("A");
  });

  it("FTU-1127 FTU-1625: the couldn't-load card is readable in dark mode, keeps the H, says Try again, and offers a way to reach us", async () => {
    document.documentElement.setAttribute("data-theme", "dark");
    sessionStorage.setItem("helpr_chunk_reload_at", String(Date.now()));
    sessionStorage.setItem("helpr_chunk_reload_count", "4");
    new Function(watchdog.body)();
    const s = document.createElement("script");
    s.src = "/assets/index-deadbeef.js";
    document.head.appendChild(s);
    s.dispatchEvent(new Event("error"));
    await new Promise((r) => setTimeout(r, 0));
    const box = document.getElementById("boot-loader")!;
    expect(box.textContent).toMatch(/Helpr couldn't load\./);
    expect(box.innerHTML).toContain("color:#F1EEE7");
    expect(box.innerHTML).not.toContain("color:#2E2F22");
    const btn = document.getElementById("boot-retry")!;
    expect(btn.textContent).toBe("Try again");
    expect(btn.getAttribute("style")).toContain("background:#A9AD86");
    expect(box.querySelector(".boot-h")).not.toBeNull();
    expect(box.textContent).not.toMatch(/Check your connection/);
    expect(box.querySelector('a[href="mailto:admin@louisianahelpr.com"]')?.textContent).toBe("Email us");
  });
});

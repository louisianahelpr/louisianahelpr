/**
 * Fix queue 1203, Q1-20 (front door: landing, sign-up, guest).
 *
 * FTU-0031: with no open job the landing drew the same six Declutter items twice (LiveJobsSection's no-jobs grid,
 *   then LandingBrowseSwitch's own grid). Now one grid, under id="declutter", with the no-jobs words.
 * FTU-0040: those words said "Every job is taken right now", which is false when no job is open.
 * FTU-0003 / FTU-1679: a sign-up waiting on its email swapped /signup's whole form (the H, the back arrow and the
 *   Log in | Create account tabs) for "Check your email to finish", whose only actions were a new link and another
 *   address. The card now carries the head and leads with "Already confirmed? Log in".
 * FTU-0140: a guest job sign-up (/signup?redirect=/jobs/<id>) put no job in the confirm link; peekSignupRedirectJob
 *   reads it (the page wiring is in q1-20-signup.test.tsx).
 *
 * @mutate src/components/landing/LandingBrowseSwitch.tsx |       <LiveJobsSection onNoJobs={onNoJobs} /> |       <LiveJobsSection />
 * @mutate src/components/auth/PendingSignupCard.tsx |         <AuthCardMarkRow />\n |
 * @mutate src/lib/jobIntent.ts |   return job && ITEM_UUID.test(job) ? job.toLowerCase() : null; // a uuid only | return null; // a uuid only
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

// FreshDeclutterSection is stubbed (one marker per grid drawn, with its heading), so the count is the composition's.
// The default heading is read from the real DECLUTTER_SHELL (FTU-0053 renamed it to "Finds on Declutter"; a copied
// literal here went stale and turned FTU-0031 red).
vi.mock("@/components/landing/FreshDeclutterSection", async () => {
  const { DECLUTTER_SHELL: real } = await vi.importActual<typeof import("@/components/landing/LandingBrowseShell")>(
    "@/components/landing/LandingBrowseShell",
  );
  return {
    FreshDeclutterSection: ({ shell }: { shell?: { title: string } }) => (
      <div data-testid="landing-fresh-declutter-list">{shell?.title ?? real.title}</div>
    ),
  };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } } }));
const rows = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock("@/lib/jobColumns", () => ({ readJobsAheadOfDb: () => Promise.resolve({ data: rows.data, error: null }) }));

import { LandingBrowseSwitch } from "@/components/landing/LandingBrowseSwitch";
import { forgetRecentLiveJobs } from "@/components/landing/LiveJobsSection";
import { DECLUTTER_SHELL, LandingBrowseShell, NO_JOBS_DECLUTTER_SHELL } from "@/components/landing/LandingBrowseShell";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { PendingSignupCard } from "@/components/auth/PendingSignupCard";
import { enVerify } from "@/lib/i18n/enVerify";
import { esVerify } from "@/lib/i18n/esVerify";
import { peekSignupRedirectJob, rememberSignupRedirect, takeSignupRedirect } from "@/lib/jobIntent";

class SeeAll {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() { this.cb([{ isIntersecting: true }]); }
  disconnect() {}
}

const job = (n: number) => ({
  id: `j${n}`, title: `Job ${n}`, budget: 50, date_needed: null, parish: "Iberia", category: null,
  pricing_mode: "fixed", urgent_fee: 0, helpers_needed: 1, is_group_job: false, helper_fee_flat_cents: null, helper_fee_percent: null,
});

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", SeeAll);
  forgetRecentLiveJobs();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FTU-0031: with no open job, the landing draws ONE Declutter grid", () => {
  it("FTU-0031: 0 jobs -> exactly one grid, inside #declutter, with the no-jobs heading", async () => {
    rows.data = [];
    const { container } = render(<MemoryRouter><LandingBrowseSwitch /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(NO_JOBS_DECLUTTER_SHELL.title)).toBeTruthy());
    expect(screen.getAllByTestId("landing-fresh-declutter-list")).toHaveLength(1);
    expect(container.querySelectorAll("#declutter")).toHaveLength(1);
    expect(container.querySelector("#declutter [data-testid=landing-fresh-declutter-list]")?.textContent).toBe(NO_JOBS_DECLUTTER_SHELL.title);
    expect(screen.queryByText(DECLUTTER_SHELL.title)).toBeNull();
    expect(screen.queryByTestId("landing-live-jobs")).toBeNull();
  });

  it("FTU-0031: with jobs, the Jobs section and the usual Declutter grid both show (inventory floor)", async () => {
    rows.data = [job(1), job(2)];
    render(<MemoryRouter><LandingBrowseSwitch /></MemoryRouter>);
    const list = await screen.findByTestId("landing-live-jobs-list");
    expect(list.querySelectorAll("[data-live-job]").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("landing-fresh-declutter-list")).toHaveLength(1);
    expect(screen.getByText(DECLUTTER_SHELL.title)).toBeTruthy();
  });
});

describe("FTU-0040: the no-jobs words say what is true", () => {
  it("FTU-0040: no 'Every job is taken' and no 'near you', in English and Spanish", () => {
    expect(NO_JOBS_DECLUTTER_SHELL.title).toBe("On Declutter right now");
    expect(NO_JOBS_DECLUTTER_SHELL.line).toBe("No open jobs right now. Here’s what’s for sale.");
    expect(enLanding["landing.shell.noJobsTitle"]).toBe(NO_JOBS_DECLUTTER_SHELL.title);
    expect(enLanding["landing.shell.noJobsLine"]).toBe(NO_JOBS_DECLUTTER_SHELL.line);
    expect(esLanding["landing.shell.noJobsTitle"]).toBe("Ahora en Declutter");
    expect(esLanding["landing.shell.noJobsLine"]).toBe("No hay trabajos abiertos en este momento. Esto es lo que está a la venta.");
    for (const words of [NO_JOBS_DECLUTTER_SHELL.title, NO_JOBS_DECLUTTER_SHELL.line]) {
      expect(words).not.toMatch(/taken|near you|this minute|—/);
    }
  });

  // @mutate src/components/landing/LandingBrowseShell.tsx |             {ask && ( |             {false && (
  it("GRO-18: with no open job, one link under the line goes to Post a job; the other headings have none", () => {
    const draw = (shell: typeof NO_JOBS_DECLUTTER_SHELL | typeof DECLUTTER_SHELL) =>
      render(<MemoryRouter><LandingBrowseShell testId="s" titleId="t" {...shell}><i /></LandingBrowseShell></MemoryRouter>);
    draw(NO_JOBS_DECLUTTER_SHELL);
    expect(screen.getByRole("link", { name: "Need something done? Post a job" }).getAttribute("href")).toBe("/post-job");
    expect(esLanding["landing.shell.noJobsAsk"]).toBeTruthy();
    cleanup();
    draw(DECLUTTER_SHELL);
    expect(screen.queryByRole("link", { name: /Post a job/ })).toBeNull();
  });
});

function Landed() {
  const loc = useLocation();
  return <div data-testid="landed">{`${loc.pathname}${loc.search} ${JSON.stringify(loc.state)}`}</div>;
}

describe("FTU-0003 / FTU-1679: a waiting sign-up still has Log in on /signup", () => {
  const JOB = "3f1c2b9e-1111-4a2b-9c3d-0123456789ab";
  function renderCard(entry: string) {
    render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/signup" element={<PendingSignupCard email="jo@example.com" onUseDifferent={() => {}} />} />
          <Route path="/login" element={<Landed />} />
          <Route path="/signup-pending" element={<Landed />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("FTU-0003: the card carries Sign up's head (the H row and the Log in | Create account tabs)", () => {
    renderCard("/signup");
    const card = screen.getByTestId("pending-signup-card");
    expect(card.querySelector("[data-auth-card-mark]")).not.toBeNull();
    expect(card.querySelector("[data-auth-card-back]")).not.toBeNull();
    expect(screen.getByTestId("auth-mode-tabs")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Log in" }));
    expect(screen.getByTestId("landed").textContent).toBe('/login {"email":"jo@example.com"}');
  });

  it("FTU-1679: 'Already confirmed? Log in' is the first action, carries the email, and keeps a job's redirect", () => {
    renderCard(`/signup?redirect=${encodeURIComponent(`/jobs/${JOB}`)}`);
    const login = screen.getByRole("link", { name: "Already confirmed? Log in" });
    const resend = screen.getByRole("button", { name: "Send a new link" });
    expect(login.compareDocumentPosition(resend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The resend is the quieter button now; the primary is Log in.
    expect(resend.className).toContain("border-foreground/70");
    expect(login.getAttribute("href")).toBe(`/login?redirect=${encodeURIComponent(`/jobs/${JOB}`)}&reason=apply`);
    fireEvent.click(login);
    expect(screen.getByTestId("landed").textContent).toBe(`/login?redirect=${encodeURIComponent(`/jobs/${JOB}`)}&reason=apply {"email":"jo@example.com"}`);
  });

  it("FTU-1679: the new words are in English and Spanish", () => {
    expect(enVerify["verify.confirmedLogIn"]).toBe("Already confirmed? Log in");
    expect(esVerify["verify.confirmedLogIn"]).toBe("¿Ya lo confirmó? Inicie sesión");
  });
});

describe("FTU-0140: the job a guest signed up for is read from the pending redirect", () => {
  const JOB = "3F1C2B9E-1111-4A2B-9C3D-0123456789AB";
  it("FTU-0140: /jobs/<uuid> gives the id (lower case) without clearing it; anything else gives null", () => {
    expect(peekSignupRedirectJob()).toBeNull();
    rememberSignupRedirect(`/jobs/${JOB}`);
    expect(peekSignupRedirectJob()).toBe(JOB.toLowerCase());
    expect(peekSignupRedirectJob()).toBe(JOB.toLowerCase()); // not cleared
    expect(takeSignupRedirect()).toBe(`/jobs/${JOB}`);
    for (const other of ["/jobs/not-a-job", "/declutter/item/" + JOB, "/jobs", `/jobs/${JOB}/edit`]) {
      rememberSignupRedirect(other);
      expect(peekSignupRedirectJob()).toBeNull();
      takeSignupRedirect();
    }
  });
});

/**
 * FTU-0002 (web half): "Check your email" step 2 said "Tap the link. We’ll sign you in here." The sign-in lands in
 * whatever browser the link opens in (Gmail's own browser, Safari from Facebook's), so "here" was false for most
 * phone sign-ups. The words now say where it signs you in, and the Log in line names another browser or app, not
 * only another device. (The iOS app half, claiming /signup-pending?token_hash= in the AASA, is still open.)
 *
 * @mutate src/lib/i18n/enFrontDoor.ts |   "fd.pend.step2": "Tap the link. It signs you in wherever it opens.", |   "fd.pend.step2": "Tap the link. We’ll sign you in here.",
 * @mutate src/lib/i18n/esFrontDoor.ts |   "fd.pend.step2OtherLead": "¿Lo abrió en otro navegador o en otra app?", |   "fd.pend.step2OtherLead": "¿Lo abrió en otro dispositivo?",
 */
describe("FTU-0002: 'Check your email' never promises a sign-in 'here'", () => {
  it("FTU-0002: step 2 and its Log in line, in English and Spanish, and the page's own fallback words match", async () => {
    const { enFrontDoor } = await import("@/lib/i18n/enFrontDoor");
    const { esFrontDoor } = await import("@/lib/i18n/esFrontDoor");
    expect(enFrontDoor["fd.pend.step2"]).toBe("Tap the link. It signs you in wherever it opens.");
    expect(esFrontDoor["fd.pend.step2"]).toBe("Toque el enlace. Su sesión se inicia donde se abra.");
    expect(enFrontDoor["fd.pend.step2OtherLead"]).toBe("Opened it in another browser or app?");
    expect(esFrontDoor["fd.pend.step2OtherLead"]).toBe("¿Lo abrió en otro navegador o en otra app?");
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/pages/auth/SignupPending.tsx", "utf8");
    expect(page).toContain(`wl("fd.pend.step2", "${enFrontDoor["fd.pend.step2"]}")`);
    expect(page).toContain(`wl("fd.pend.step2OtherLead", "${enFrontDoor["fd.pend.step2OtherLead"]}")`);
    expect(page).not.toMatch(/sign you in here/i);
  });
});

/**
 * FTU-0002 (app half): an app sign-up's confirm link opened Safari (the AASA excluded /signup-pending), so the account
 * was confirmed and signed in THERE and the app sat on "Check your email" forever. The scanner-safe link carries its
 * token as query data (?token_hash=) and the page spends it with verifyOtp in whichever client shows it, so the AASA
 * now claims that one shape for the app. The bare page (GoTrue's link, session in the fragment) stays in the browser.
 * The matcher below replays Apple's components rules: in order, first match wins, `*` any run, `?` one character,
 * and every key of a "?" dictionary must be present and match.
 *
 * @mutate public/.well-known/apple-app-site-association |             "?": { "token_hash": "?*" },\n |             "?": { "token_hash": "?*" },\n            "exclude": true,\n
 */
describe("FTU-0002: the iOS app opens the confirm link that carries its token", () => {
  type Component = { "/": string; "?"?: Record<string, string>; exclude?: boolean };
  const loadComponents = async (): Promise<{ components: Component[]; paths: string[] }> => {
    const { readFileSync } = await import("node:fs");
    const detail = JSON.parse(readFileSync("public/.well-known/apple-app-site-association", "utf8")).applinks.details[0];
    return { components: detail.components, paths: detail.paths };
  };
  const pattern = (p: string) =>
    new RegExp(`^${p.split("").map((ch) => (ch === "*" ? ".*" : ch === "?" ? "." : ch.replace(/[.+^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
  const opens = (components: Component[], link: string): "app" | "browser" => {
    const url = new URL(link, "https://louisianahelpr.com");
    for (const c of components) {
      if (!pattern(c["/"]).test(url.pathname)) continue;
      const query = c["?"];
      if (query && !Object.entries(query).every(([k, v]) => url.searchParams.has(k) && pattern(v).test(url.searchParams.get(k) ?? ""))) continue;
      return c.exclude ? "browser" : "app";
    }
    return "browser";
  };

  it("FTU-0002: the token link opens the app; the bare page and GoTrue's fragment link stay in the browser", async () => {
    const { components, paths } = await loadComponents();
    expect(components.length).toBeGreaterThan(30);
    expect(opens(components, "/signup-pending?token_hash=pkce_abc123&type=signup&from=app")).toBe("app");
    expect(opens(components, "/signup-pending?token_hash=pkce_abc123&type=signup&job=0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("app");
    expect(opens(components, "/signup-pending")).toBe("browser");
    expect(opens(components, "/signup-pending?job=0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("browser");
    expect(opens(components, "/signup-pending?token_hash=&type=signup")).toBe("browser");
    // The neighbours the matcher must still read right (floor: it is not trivially "browser").
    expect(opens(components, "/jobs/0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("app");
    expect(opens(components, "/reset-password")).toBe("browser");
    // Legacy paths (iOS 12, under the app's iOS 15 floor) cannot say "only with token_hash", so they name neither.
    expect(paths.filter((p) => p.includes("/signup-pending"))).toEqual([]);
  });

  it("FTU-0002: inside the app the link reaches /signup-pending with its token, and the confirm toast drops 'open the app'", async () => {
    const { normalizeDeepLinkUrl } = await import("@/lib/deepLinkRoute");
    expect(normalizeDeepLinkUrl("https://louisianahelpr.com/signup-pending?token_hash=pkce_abc123&type=signup&from=app"))
      .toBe("/signup-pending?token_hash=pkce_abc123&type=signup&from=app");
    const { enFrontDoor } = await import("@/lib/i18n/enFrontDoor");
    const { esFrontDoor } = await import("@/lib/i18n/esFrontDoor");
    expect(enFrontDoor["fd.pend.confirmedInApp"]).toBe("Email confirmed. You’re logged in.");
    expect(esFrontDoor["fd.pend.confirmedInApp"]).toBe("Correo confirmado. Ya inició sesión.");
  });
});

/**
 * Fix queue 12-3, packet Q3-01: the front door (Log in, Sign up, Reset password) for someone who has never been here.
 *
 * @mutate src/pages/auth/loginAbout.tsx | {shops ? t("login.aboutShops") : t("login.about")} | {t("login.about")}
 * @mutate src/pages/auth/loginAbout.tsx | <Link to="/browse" | <Link to="/home"
 * @mutate src/pages/auth/Login.tsx | returningHere \|\| timedOut ? t("login.welcome") | true ? t("login.welcome")
 * @mutate src/pages/auth/ResetPassword.tsx | if (noLink && !ready | if (false && !ready
 * @mutate src/components/auth/PasswordRuleList.tsx | <ul className="flex flex-col gap-y-1" | <ul className="flex flex-wrap gap-x-3 gap-y-1"
 * Guest Jobs (/browse signed out; built on the train by first launch 12-03, confirmed and tagged here):
 * @mutate src/pages/home/DashboardGuest.tsx |             <GuestIntro at="jobs" hidePriceLine={hidePriceLine} />\n |
 * @mutate src/pages/home/DashboardGuest.tsx | <SectionCreateFab section="jobs" | <SectionCreateFab section="homes"
 * @mutate src/pages/home/GuestBrowseHeaderRow.tsx |         <SectionAddLink to="/post-job" label= |         <SectionAddLink to="/signup" label=
 * @mutate src/components/sections/GuestListEnd.tsx |   return listed > 0 && readCount < GUEST_JOBS_LIMIT; |   return false;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { blankComments } from "../helpers/blankNonCode";

vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true, failed: false }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

import Login from "@/pages/auth/Login";
import ResetPassword from "@/pages/auth/ResetPassword";
import Signup from "@/pages/auth/Signup";
import { PasswordRuleList } from "@/components/auth/PasswordRuleList";
import { en } from "@/lib/i18n/en";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { es } from "@/lib/i18n/es";
import { HAD_SESSION_KEY } from "@/lib/hadSession";
import { setLang } from "@/lib/i18n/language";
import { GuestIntroLines } from "@/components/sections/GuestIntroLines";
import { GuestListEnd } from "@/components/sections/GuestListEnd";

const at = (ui: ReactNode, path: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const cardHead = () => screen.findByTestId("login-card-head");

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  setLang("en");
});

describe("Q3-01 front door", () => {
  it("V-058: Log in names Louisiana Helpr, says what it is and that joining is free, and greets a newcomer without 'back'", async () => {
    at(<Login />, "/login");
    const text = (await cardHead()).textContent ?? "";
    expect(text).toContain("Louisiana Helpr is where neighbors hire help, find work, and buy or sell. Joining is free.");
    expect(text).toContain("Welcome, neighbor.");
    expect(text).not.toContain("Welcome back");
  });

  it("V-058: a browser that has signed in before still gets 'Welcome back, neighbor.'", async () => {
    localStorage.setItem(HAD_SESSION_KEY, "1");
    at(<Login />, "/login");
    const text = (await cardHead()).textContent ?? "";
    expect(text).toContain("Welcome back, neighbor.");
    expect(text).not.toContain("Welcome, neighbor.");
  });

  it("V-059: sent from Shops, the card itself says what Shops are and that joining is free", async () => {
    at(<Login />, "/login?redirect=%2Fshops");
    const head = await cardHead();
    expect(head.querySelector("[data-login-notice]")?.textContent).toBe("Log in to see Shops.");
    expect(head.querySelector("[data-login-about]")?.textContent).toBe(en["login.aboutShops"]);
    expect(en["login.aboutShops"]).toMatch(/Joining is free\.$/);
  });

  it("FTU-0005 FTU-0144 V-062: a newcomer bounced off a members' page is pointed at Create account, inside the card, never 'Welcome back'", async () => {
    at(<Login />, "/login?redirect=%2Fcomplete-profile");
    const head = await cardHead();
    expect(head.querySelector("[data-login-notice]")?.textContent).toBe("Log in to finish your profile.");
    expect(head.textContent).toContain("New here? Choose Create account below.");
    expect(head.textContent).not.toContain("Welcome back");
  });

  it("V-063: under the Log in card, someone just looking has a link to the public list", async () => {
    at(<Login />, "/login");
    await cardHead();
    const link = document.querySelector("[data-login-just-looking] a")!;
    expect(link.getAttribute("href")).toBe("/browse");
    expect(link.className).toContain("min-h-11");
  });

  it("V-067 FTU-0020: Sign up says it is free and for Louisiana", () => {
    at(<Signup />, "/signup");
    expect(screen.getByTestId("signup-card-head").textContent).toMatch(/Free to join\..*Louisiana\./);
  });

  it("V-068: the password rules have a heading and sit one per line (the owner's unmet-only list stays)", () => {
    const { container, rerender } = render(<PasswordRuleList password="" />);
    const heading = () => container.querySelector("[data-password-rules-heading]")!;
    expect(heading().textContent).toBe("Your password needs:");
    expect(heading().className).not.toContain("invisible");
    for (const list of ["[data-password-rules] ul", "[data-password-rules-sizer]"]) expect(container.querySelector(list)!.className).toContain("flex-col");
    rerender(<PasswordRuleList password="Abcdefghij1!x" />);
    expect(heading().className).toContain("invisible");
  });

  it("V-075: /reset-password with no link is the email box; a dead link still says so", async () => {
    const { unmount } = at(<ResetPassword />, "/reset-password");
    await waitFor(() => expect(document.querySelector("input#email")).not.toBeNull());
    expect(screen.queryByText(enFrontDoor["fd.reset.openLink"])).toBeNull();
    unmount();
    window.history.replaceState(null, "", "/reset-password#error=access_denied&error_description=Email+link+is+invalid+or+has+expired");
    at(<ResetPassword />, "/reset-password");
    expect(await screen.findByText(enFrontDoor["fd.reset.expired"])).toBeTruthy();
    expect(document.querySelector("input#email")).toBeNull();
  });

  it("FTU-0016: the reset success line says this is the website and the app needs the new password (en + es)", () => {
    expect(enFrontDoor["fd.reset.doneBody"]).toMatch(/logged in on this website.*app\? Open it and log in with your new password\./);
    expect(es["fd.reset.doneBody" as keyof typeof es]).toMatch(/sitio web.*aplicación/);
  });

  it("every new word has its own Spanish", () => {
    for (const k of ["login.welcomeNew", "login.newHere", "login.about", "login.aboutShops", "login.justLooking", "login.browseLink", "pw.needsHeading", "signup.subtitle"] as const) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
    }
  });
});

describe("Q3-01 guest Jobs (/browse signed out)", () => {
  const code = (p: string) => blankComments(readFileSync(p, "utf8"));
  const guestFilters = (n: number) =>
    ({
      filteredJobs: Array.from({ length: n }, (_, i) => ({ id: `j${i}` })),
      nearbyApplied: false,
      nearbyMiles: null,
      activeFilterCount: 0,
      hasFilters: false,
      setLocationFilter: () => {},
    }) as unknown as Parameters<typeof GuestListEnd>[0]["filters"];

  it("FTU-0139 FTU-1733 V-092: the list opens on what the site is and what a job's price means (phone and desktop)", () => {
    const guest = code("src/pages/home/DashboardGuest.tsx");
    expect(guest).toContain('<GuestIntro at="jobs" hidePriceLine={hidePriceLine} />');
    expect(guest).toContain('{!appLook && <GuestIntro at="jobs" desktop hidePriceLine={hidePriceLine} />}');
    render(<GuestIntroLines at="jobs" />);
    expect(screen.getByText("Louisiana’s local marketplace.")).toBeTruthy();
    expect(screen.getByText("Neighbors post these jobs. Each price is what the job pays, through Louisiana Helpr.")).toBeTruthy();
  });

  // Owner 12-12: on a phone the way in is the round floating "+" (SectionCreateFab section="jobs": "Post a job", /post-job).
  it("FTU-0138 V-096: a guest who came to hire has + Post a job to /post-job, phone round + and desktop count row", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('<SectionCreateFab section="jobs" text={wordInLang("pub.guest.postShort", "Post")} round />');
    expect(code("src/pages/home/GuestBrowseHeaderRow.tsx")).toMatch(/<SectionAddLink to="\/post-job" label=\{wordInLang\("cs\.postJob", "Post a job"\)\}/);
  });

  it("FTU-1686 FTU-1733 FTU-0151 V-096 FTU-0139: a 2-job list ends on 'every open job', job alerts, and How it works (hire side, pay held)", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toMatch(/filters\.filteredJobs\.map\(\(job, idx\) => \([\s\S]*?\)\)\}[\s\S]{0,200}<GuestListEnd filters=\{filters\}/);
    at(<GuestListEnd filters={guestFilters(2)} readCount={2} links />, "/browse");
    expect(screen.getByText("That's every open job for now.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Get job alerts/ })).toBeTruthy();
    expect(document.querySelector('[data-guest-how-side="hire"]')).not.toBeNull();
    expect(screen.getByText(/Payment is held safely until the work is approved\./)).toBeTruthy();
  });
});

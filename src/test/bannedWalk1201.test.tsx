/**
 * Whole-app walk 12-1 #63 (gap walk 1): /account-banned, signed in, temporary suspension.
 *   (1) the red banner showed on the ban page too, and its Details link (/profile?tab=warnings) bounced straight back;
 *   (2) the page linked only Rules, no Terms or Privacy; (5) the banner was English in Spanish.
 *
 * @mutate src/components/StrikeBanner.tsx | const NO_BANNER_PATHS = ["/", "/login", "/signup", "/account-banned"]; | const NO_BANNER_PATHS = ["/", "/login", "/signup"];
 * @mutate src/components/StrikeBanner.tsx | whitespace-nowrap">{wl("fd.strike.details", "Details")}</Link> | whitespace-nowrap">Details</Link>
 * @mutate src/pages/auth/AccountBanned.tsx |             <Link to="/privacy" className="link-standard">{wordInLang("fd.ban.privacy", "Privacy")}</Link> |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { es } from "@/lib/i18n/es";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { blankComments } from "./helpers/blankNonCode";

const until = new Date(Date.now() + 3 * 86_400_000).toISOString();
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-1" }, profile: { ban_status: "temp_banned", auto_suspended_until: until }, isLoading: false }),
}));

import StrikeBanner from "@/components/StrikeBanner";

afterEach(() => {
  cleanup();
  __resetLangForTests();
  window.history.pushState({}, "", "/");
});

const renderAt = (path: string) => {
  window.history.pushState({}, "", path);
  return render(<MemoryRouter initialEntries={[path]}><StrikeBanner /></MemoryRouter>);
};

describe("walk 12-1 #63 the suspension banner and the ban page", () => {
  it("the banner shows on /home, and not on /account-banned (whose Details link bounced back to it)", () => {
    renderAt("/home");
    expect(screen.getByRole("link", { name: "Details" })).toBeTruthy();
    cleanup();
    renderAt("/account-banned");
    expect(document.querySelector(".strike-banner")).toBeNull();
  });

  it("the banner is Spanish in Spanish", async () => {
    renderAt("/home");
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    expect(screen.getByText(es["fd.strike.suspended"])).toBeTruthy();
    expect(screen.getByRole("link", { name: es["fd.strike.details"] })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Account suspended|You cannot post/);
  });

  it("the ban page links Terms and Privacy beside Rules", () => {
    const src = blankComments(readFileSync("src/pages/auth/AccountBanned.tsx", "utf8"));
    expect(src).toContain('<Link to="/terms" className="link-standard">{wordInLang("fd.ban.terms", "Terms")}</Link>');
    expect(src).toContain('<Link to="/privacy" className="link-standard">{wordInLang("fd.ban.privacy", "Privacy")}</Link>');
  });
});

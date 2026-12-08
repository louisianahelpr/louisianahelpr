/**
 * Audit 12-1 Medium #63 (parts 1, 2 and 5): on /account-banned the red suspension banner's "Details" went to
 * /profile?tab=warnings, which ProtectedRoute bounces straight back (a dead link on the appeal screen); the page
 * linked only the Rules (no Terms or Privacy); and in Spanish the banner was English. The banner now stays off
 * /account-banned, the page links Terms and Privacy, and the banner reads Spanish (Spanish date too).
 * Not done here: the full app chrome on /support and /legal while suspended (3), the tab title (4).
 *
 * @mutate src/components/StrikeBanner.tsx | const NO_BANNER_PATHS = ["/", "/login", "/signup", "/account-banned"]; | const NO_BANNER_PATHS = ["/", "/login", "/signup"];
 * (Train walk2 12-1: the banner keeps the front-door fd.strike.* keys and NO_BANNER_PATHS that landed first.)
 * @mutate src/pages/auth/AccountBanned.tsx |             <Link to="/terms" |             <Link to="/rules"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const who = vi.hoisted(() => ({
  profile: { ban_status: "temp_banned", auto_suspended_until: new Date(Date.now() + 3 * 86_400_000).toISOString() } as Record<string, unknown>,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: who.profile }) }));

import StrikeBanner from "@/components/StrikeBanner";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";

const at = (path: string) => {
  window.history.replaceState(null, "", path);
  return render(<MemoryRouter initialEntries={[path]}><StrikeBanner /></MemoryRouter>);
};

describe("audit 12-1 #63: the suspension banner and the banned page", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
    window.history.replaceState(null, "", "/");
  });

  it("shows on an ordinary page", () => {
    at("/support");
    expect(screen.getByText("Account suspended")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Details" })).toBeTruthy();
  });

  it("stays off /account-banned, where its Details link bounced back to the same page", () => {
    at("/account-banned");
    expect(screen.queryByText("Account suspended")).toBeNull();
    expect(screen.queryByRole("link", { name: "Details" })).toBeNull();
  });

  it("reads Spanish, with a Spanish date", async () => {
    setLang("es");
    await ensureLangLoaded();
    at("/support");
    expect(screen.getByText("Cuenta suspendida")).toBeTruthy();
    const line = document.body.textContent ?? "";
    // FTU-1651 (12-03): a suspension locks the whole account, not only posting and accepting.
    expect(line).toMatch(/hasta el .+\. No puede usar su cuenta hasta entonces\./);
    expect(line).not.toMatch(/You cannot|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d/);
    expect(screen.getByRole("link", { name: "Detalles" })).toBeTruthy();
  });

  it("every new word has a Spanish twin with the same blanks", () => {
    const keys = Object.keys(enFrontDoor).filter((k) => /^fd\.strike\.|^fd\.ban\.(terms|privacy)$/.test(k));
    expect(keys.length).toBeGreaterThan(7);
    const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
    for (const k of keys) {
      const esWord = (esFrontDoor as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(esWord);
      expect(esWord, k).not.toBe((enFrontDoor as Record<string, string>)[k]);
      expect(ph(esWord), k).toEqual(ph((enFrontDoor as Record<string, string>)[k]));
    }
  });

  it("the banned page links the Terms and Privacy beside the Rules", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "..", "pages/auth/AccountBanned.tsx"), "utf8"));
    expect(src).toMatch(/<Link to="\/terms"[^>]*>\{wordInLang\("fd\.ban\.terms", "Terms"\)\}<\/Link>/);
    expect(src).toMatch(/<Link to="\/privacy"[^>]*>\{wordInLang\("fd\.ban\.privacy", "Privacy"\)\}<\/Link>/);
    expect(src).toMatch(/<Link to="\/rules">/);
  });
});

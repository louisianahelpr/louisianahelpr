/**
 * Owner 11-30 (phone screenshots of Log in / Create account at ~390 px): "Move one account to Hire etc and welcome back
 * neighbor above the toggle. Remove we may email you if you don't finish. Only show the password requirements if they
 * are not met."
 *
 * Held here, rendered (English and Spanish):
 *  1. Both cards: the H, then the one line ("Welcome back, neighbor." / "One account to hire help, ..."), then the
 *     Log in | Create account tabs, then the form.
 *  2. Create account carries no "We may email once" line; the Privacy Policy's Unfinished sign-up paragraph is where
 *     that one reminder is disclosed (signupLeads.test.ts pins the paragraph).
 *  3. The password list shows only the rules still unmet: all five before typing, none visible once all are met; the
 *     polite live region stays mounted. The rules themselves (PASSWORD_RULES) are unchanged.
 *
 * @mutate src/pages/auth/Login.tsx |             <p className="text-ds-14 text-muted-foreground">{t("login.welcome")}</p>\n | \n
 * @mutate src/pages/auth/signup/SignupStep1.tsx |         <p className="text-ds-14 text-muted-foreground">{subtitle ?? t("signup.subtitle")}</p>\n | \n
 * @mutate src/components/auth/PasswordRuleList.tsx | const unmet = PASSWORD_RULES.filter((r) => !r.test(password)); | const unmet = PASSWORD_RULES.filter((r) => r.test(password) \|\| !r.test(password));
 * @mutate src/components/auth/PasswordRuleList.tsx |       <div data-password-rules="" aria-live="polite" className="col-start-1 row-start-1"> |       <div data-password-rules="" aria-live="polite" className={unmet.length > 0 ? "col-start-1 row-start-1" : "sr-only"}>
 * @mutate src/components/auth/PasswordRuleList.tsx |     <div data-password-rules="" aria-live="polite" | <div data-password-rules=""
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PASSWORD_RULES } from "@/pages/auth/signup/signupHelpers";
import { PasswordRuleList } from "@/components/auth/PasswordRuleList";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useCaptcha", () => ({
  useCaptcha: () => ({ ref: { current: null }, run: <T,>(fn: (token: string | undefined) => Promise<T>) => fn(undefined) }),
}));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticSuccess: () => {}, hapticError: () => {}, hapticLight: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));

import Login from "@/pages/auth/Login";
import Signup from "@/pages/auth/Signup";

const wrap = (ui: React.ReactNode, entry: string) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
  </QueryClientProvider>
);

const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe.each([
  ["en", en],
  ["es", es],
] as const)("owner 11-30 auth tweaks (%s)", (lang, words) => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    setLang(lang);
    await ensureLangLoaded();
  });

  it.each([
    ["/login", Login, "login-card-head", words["login.welcome"]],
    ["/signup", Signup, "signup-card-head", words["signup.subtitle"]],
  ] as const)("%s: the H, then the one line, then the tabs, then the form", (path, Page, head, line) => {
    const { container } = render(wrap(<Page />, path));
    const card = container.querySelector(`[data-testid="${head}"]`)!;
    expect(card).not.toBeNull();
    const subtitle = Array.from(card.querySelectorAll("p")).find((p) => p.textContent === line);
    expect(subtitle, `no "${line}" in the card head`).toBeTruthy();
    const tabs = card.querySelector("[data-testid='auth-mode-tabs']")!;
    expect(tabs).not.toBeNull();
    expect(follows(subtitle!, tabs)).toBe(true);
    expect(follows(tabs, container.querySelector("#email")!)).toBe(true);
    // The H (the mark row) is first in the head.
    expect(follows(card.firstElementChild!, subtitle!)).toBe(true);
  });

  it("Create account has no may-email line", () => {
    const { container } = render(wrap(<Signup />, "/signup"));
    expect(container.querySelector("#email")).not.toBeNull();
    expect(container.querySelector("[data-may-email-once]")).toBeNull();
    expect(container.textContent).not.toContain("We may email once");
    expect(container.textContent).not.toContain("Puede que le escribamos una vez");
  });

  it("Create account's password list drops each rule as it is met and is gone when all are met", () => {
    const { container } = render(wrap(<Signup />, "/signup"));
    const items = () => Array.from(container.querySelectorAll("[data-password-rules] li")).map((li) => li.textContent ?? "");
    const pw = container.querySelector("#password")!;
    // Before typing: every rule (none is met).
    expect(items()).toHaveLength(PASSWORD_RULES.length);
    // Partly valid: lowercase + number met, length/uppercase/symbol still listed.
    act(() => { fireEvent.change(pw, { target: { value: "abcdefgh1" } }); });
    expect(items()).toHaveLength(3);
    expect(items().join(" ")).not.toContain(words["pw.needLower"]);
    expect(items().join(" ")).not.toContain(words["pw.needNumber"]);
    expect(container.querySelectorAll("[data-password-rules] [data-rule-met='true']")).toHaveLength(0);
    // All met: no list; the live region stays and says so. Walk 12-1 #102: the line is VISIBLE in the reserved space
    // (it was sr-only, which left a ~70px blank hole above the strength meter), with a check.
    act(() => { fireEvent.change(pw, { target: { value: "Abcdefghij1!x" } }); });
    expect(items()).toHaveLength(0);
    const region = container.querySelector("[data-password-rules]")!;
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.className).not.toContain("sr-only");
    expect(region.className).toContain("row-start-1");
    expect(region.textContent).toBe(words["signup.passwordRulesAllMet"]);
    expect(region.querySelector("[data-password-rules-all-met] svg")).not.toBeNull();
  });
});

describe("PasswordRuleList on its own (also under Reset password)", () => {
  beforeEach(() => setLang("en"));
  it("lists exactly the unmet rules for every rule, inventory from PASSWORD_RULES", () => {
    expect(PASSWORD_RULES.length).toBeGreaterThan(4);
    for (const met of PASSWORD_RULES) {
      // A password meeting only this rule (where possible) never shows it.
      const sample = { "pw.needLength": "            ", "pw.needLower": "a", "pw.needUpper": "A", "pw.needNumber": "1" }[met.needKey as string] ?? "!";
      expect(met.test(sample), met.needKey).toBe(true);
      const { container, unmount } = render(<PasswordRuleList password={sample} />);
      const shown = Array.from(container.querySelectorAll("li")).map((li) => li.textContent ?? "");
      const expected = PASSWORD_RULES.filter((r) => !r.test(sample)).length;
      expect(shown).toHaveLength(expected);
      expect(expected).toBeLessThan(PASSWORD_RULES.length);
      unmount();
    }
  });
});

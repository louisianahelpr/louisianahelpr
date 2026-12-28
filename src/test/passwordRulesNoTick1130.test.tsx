/**
 * Audit 11-30 High #2 (Sign up password rules, after the owner's 11-30 "only show the password requirements if they
 * are not met"): every row still shown was unmet but carried a check mark; the red line "still needs a symbol" sat
 * above "✓ a symbol" beside a meter reading "Good"; and the list shrank with each keystroke, so the form moved.
 *
 * Held here, rendered (English and Spanish):
 *  1. No unmet row carries a check (no svg); each carries the plain dot.
 *  2. The block keeps the full list's height: an invisible sizer with every rule stays mounted whatever is typed, and
 *     the empty field keeps the meter's row (a slot), so neither the list nor the meter's first paint moves the form.
 *  3. The meter's rung 3 says "Almost" (it is reached only with a rule unmet); a password with any rule unmet is never
 *     labelled Good or Strong.
 *  4. After Create account, the red line is short ("Your password is too short.") instead of naming a
 *     rule the list already shows. The owner's single meter (10-21) and the unmet-only list stay.
 *
 * @mutate src/components/auth/PasswordRuleList.tsx |                 {DOT}\n | <svg data-check="" />\n
 * @mutate src/components/auth/PasswordRuleList.tsx |         {rules.map((r) => ( | {unmet.map((r) => (
 * @mutate src/components/auth/PasswordStrengthMeter.tsx |   if (!password \|\| refused) return <div className="h-4" aria-hidden data-password-strength-slot="" />; |   if (!password) return null;
 * @mutate src/pages/auth/signup/signupHelpers.ts | ["", "Weak", "Weak", "Almost", "Strong"][score] | ["", "Weak", "Fair", "Good", "Strong"][score]
 * @mutate src/pages/auth/signup/SignupStep1.tsx | password ? t("pw.finishRules") : | password ? passwordProblem(password) ?? "" :
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PASSWORD_RULES, passwordStrength, unmetPasswordRules } from "@/pages/auth/signup/signupHelpers";
import { PasswordRuleList } from "@/components/auth/PasswordRuleList";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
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

import Signup from "@/pages/auth/Signup";

const SAMPLES = ["", "a", "abcdefgh1", "abcdefghijk", "Ab1!efghijk", "abcdefghijkl", "Abcdefghij1!x"];

describe.each([
  ["en", en],
  ["es", es],
] as const)("password rules, audit 11-30 #2 (%s)", (lang, words) => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    setLang(lang);
    await ensureLangLoaded();
  });

  it("unmet rows carry a dot, never a check, and the sizer always holds every rule", () => {
    expect(PASSWORD_RULES.length).toBeGreaterThan(0);
    expect(SAMPLES.filter((s) => unmetPasswordRules(s).length > 0).length).toBeGreaterThan(3);
    for (const pw of SAMPLES) {
      const { container, unmount } = render(<PasswordRuleList password={pw} />);
      const rows = Array.from(container.querySelectorAll("[data-password-rules] li"));
      expect(rows).toHaveLength(unmetPasswordRules(pw).length);
      for (const li of rows) {
        expect(li.querySelector("svg"), `${pw}: a check on an unmet row`).toBeNull();
        expect(li.querySelector("[data-rule-dot]")).not.toBeNull();
      }
      const sizer = container.querySelector("[data-password-rules-sizer]")!;
      expect(sizer, "the height sizer is gone").not.toBeNull();
      expect(sizer.getAttribute("aria-hidden")).toBe("true");
      expect(sizer.className).toContain("invisible");
      const sized = Array.from(sizer.children).map((c) => c.getAttribute("data-w"));
      expect(sized).toEqual(PASSWORD_RULES.map((r) => words[r.needKey as keyof typeof words].replace("{n}", "12")));
      // The sizer's words are CSS-drawn, never page text.
      expect(sizer.textContent).toBe("");
      unmount();
    }
  });

  it("the empty field keeps the meter's row", () => {
    const { container, rerender } = render(<PasswordStrengthMeter password="" />);
    expect(container.querySelector("[data-password-strength-slot]")).not.toBeNull();
    expect(container.querySelector("[data-password-strength-slot]")!.className).toContain("h-4");
    rerender(<PasswordStrengthMeter password="abc" />);
    expect(container.querySelector("[data-testid='password-strength']")).not.toBeNull();
  });

  it("the meter never says Good or Strong while a rule is unmet; rung 3 says Almost", () => {
    for (const pw of SAMPLES.filter(Boolean)) {
      const { score, label } = passwordStrength(pw);
      if (unmetPasswordRules(pw).length > 0) {
        expect(["Fair", "Good", "Strong"]).not.toContain(label);
        expect(score).toBeLessThan(4);
      } else {
        expect(label).toBe("Strong");
      }
    }
    expect(passwordStrength("Ab1!efghijk").label).toBe("Almost");
    const { container } = render(<PasswordStrengthMeter password="Ab1!efghijk" />);
    expect(container.textContent).toBe(words["pub.pw.3"]);
    expect(en["pub.pw.3"]).toBe("Almost");
    expect(es["pub.pw.3"]).toBe("Casi");
  });

  it("after Create account the red line points at the list, it does not repeat a rule", async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/signup"]}><Signup /></MemoryRouter>
      </QueryClientProvider>,
    );
    act(() => { fireEvent.change(container.querySelector("#password")!, { target: { value: "abcdefgh1" } }); });
    const submit = Array.from(container.querySelectorAll("button[type='submit']"))[0] as HTMLButtonElement;
    expect(submit).toBeTruthy();
    await act(async () => { fireEvent.click(submit); });
    const line = document.getElementById("signup-password-error");
    expect(line, "no red line after Create account").not.toBeNull();
    expect(line!.textContent).toBe(words["pw.finishRules"]);
    expect(line!.textContent).not.toContain(words["pw.needLength"].replace("{n}", "12"));
    // The list under it still names the unmet rules, with dots.
    expect(container.querySelectorAll("[data-password-rules] li")).toHaveLength(unmetPasswordRules("abcdefgh1").length);
  });
});

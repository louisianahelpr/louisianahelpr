/**
 * Prod-errors sweep 12-01: a real guest's Sign in with Apple failed with Apple's error 1000
 * (error_logs 77f779e1, 11-30) and saw only "Couldn't sign in with Apple — try again?", which fails the same way
 * again. The Apple button now says what to check, in the member's language, in the toast AND under the button
 * (a toast is gone in a few seconds; App Review 2.1 reads the screen).
 *
 * Renders the real SocialAuthButtons with signInWithProvider answering Apple's 1000.
 * @mutate src/components/auth/SocialAuthButtons.tsx | result.errorCode === "apple_1000" | result.errorCode === "apple_9999"
 * @mutate src/components/auth/SocialAuthButtons.tsx | {unavailable && ( | {false && (
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enScreens } from "@/lib/i18n/enScreens";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a) }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn() }));
const signIn = vi.fn();
vi.mock("@/lib/socialAuth", async (orig) => ({
  ...(await orig<typeof import("@/lib/socialAuth")>()),
  signInWithProvider: (...a: unknown[]) => signIn(...a),
}));

import { SocialAuthButtons } from "@/components/auth/SocialAuthButtons";
import { APPLE_UNAVAILABLE_COPY } from "@/lib/socialAuth";

beforeEach(() => {
  toastError.mockReset();
  signIn.mockReset();
  signIn.mockResolvedValue({ kind: "error", message: APPLE_UNAVAILABLE_COPY, errorCode: "apple_1000" });
  __resetLangForTests();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

async function tapApple(name: RegExp) {
  render(<MemoryRouter><SocialAuthButtons /></MemoryRouter>);
  fireEvent.click(screen.getAllByRole("button", { name })[0]);
  await waitFor(() => expect(toastError).toHaveBeenCalled());
}

describe("Sign in with Apple unavailable on this iPhone (Apple error 1000)", () => {
  it("English: the toast and the line under the button say what to check", async () => {
    await tapApple(/Continue with Apple/i);
    const copy = enScreens["auth.appleUnavailable"];
    expect(copy).toMatch(/Apple Account in Settings/);
    expect(String(toastError.mock.calls[0][0])).toBe(copy);
    expect(screen.getByRole("alert").textContent).toBe(copy);
  });

  it("Spanish: both read in Spanish", async () => {
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    await tapApple(/Continuar con Apple/i);
    const copy = es["auth.appleUnavailable"];
    expect(copy).toMatch(/iPhone/);
    expect(String(toastError.mock.calls[0][0])).toBe(copy);
    expect(screen.getByRole("alert").textContent).toBe(copy);
  });

  it("any other failure keeps the usual toast and adds no line", async () => {
    signIn.mockResolvedValue({ kind: "error", message: "" });
    await tapApple(/Continue with Apple/i);
    expect(String(toastError.mock.calls[0][0])).toMatch(/Couldn.t sign in with Apple/);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

/**
 * Audit 11-30 Medium #12 (Log in, connection error): the X sat alone on a line above the words, and a red-outlined
 * "Forgot your password?" button was offered for a network error. Now the words take the rest of the X's line, and
 * the reset link (a green "Reset your password") comes only with a wrong email or password.
 *
 * @mutate src/pages/auth/Login.tsx | <span className="min-w-0 flex-1" data-login-cred-words="">{credError}</span> | <span data-login-cred-words="">{credError}</span>
 * @mutate src/pages/auth/Login.tsx |               ) : null /* Audit 11-30 Medium #12 | ) : <LoginForgotNudge state={forgotState} /> /* Audit 11-30 Medium #12
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const failure = vi.hoisted(() => ({ message: "Failed to fetch", transport: true }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useCaptcha", () => ({
  useCaptcha: () => ({ ref: { current: null }, run: <T,>(fn: (token: string | undefined) => Promise<T>) => fn(undefined) }),
}));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/lib/loginTransport", () => ({
  signInWithTimeout: async () => ({ data: { session: null }, error: new Error(failure.message) }),
  isTransportFailure: () => failure.transport,
}));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticSuccess: () => {}, hapticError: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));

import Login from "@/pages/auth/Login";

afterEach(() => cleanup());

async function submit() {
  localStorage.clear();
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/login"]}><Login /></MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(container.querySelector("#email")!, { target: { value: "dana@example.com" } });
  fireEvent.change(container.querySelector("#password")!, { target: { value: "some-password" } });
  fireEvent.submit(container.querySelector("form")!);
  return waitFor(() => {
    const el = container.querySelector("[data-login-cred-error]") as HTMLElement | null;
    expect(el).not.toBeNull();
    return el!;
  });
}

describe("Log in error line (audit 11-30 Medium #12)", () => {
  it.each([
    ["a connection error", "Failed to fetch", true],
    ["a server hiccup", "Database error querying schema", false],
  ])("%s: the X beside the words, and no reset link", async (_name, message, transport) => {
    failure.message = message;
    failure.transport = transport;
    const alert = await submit();
    const words = alert.querySelector("[data-login-cred-words]") as HTMLElement;
    expect(words).not.toBeNull();
    expect(words.className).toContain("flex-1");
    expect(words.className).toContain("min-w-0");
    expect(alert.querySelector("svg")).not.toBeNull();
    expect(words.textContent!.length).toBeGreaterThan(10);
    expect(alert.querySelector("a[data-login-forgot-nudge]"), "a reset link for a non-password error").toBeNull();
    expect(alert.textContent).not.toMatch(/Forgot your password|Reset your password/);
  });

  it("a wrong email or password still offers the green reset link", async () => {
    failure.message = "Invalid login credentials";
    failure.transport = false;
    const alert = await submit();
    const nudge = alert.querySelector("a[data-login-forgot-nudge]") as HTMLAnchorElement;
    expect(nudge).not.toBeNull();
    expect(nudge.textContent).toBe("Reset your password");
    expect(nudge.className).toContain("text-ds-14");
  });
});

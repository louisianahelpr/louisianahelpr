/**
 * Fix queue 1203, Q1-20. V-065 (visual audit 12-3, High): a signed-in member who opened /login got the blank form and
 * "Welcome back, neighbor.", so they typed their password again or made a second account. Now: "You’re already logged
 * in" with Go to Home and "Not you? Log out"; Login's loading frame while a stored session is read; never the form.
 *
 * @mutate src/pages/auth/Login.tsx |   if (arrival.checking \|\| arrival.user) return <LoginAlreadySignedIn {...arrival} />; |   if (false) return <LoginAlreadySignedIn {...arrival} />;
 * @mutate src/components/auth/LoginAlreadySignedIn.tsx |   const checking = !isReady && tokenOnArrival; |   const checking = false;
 * @mutate src/components/auth/LoginAlreadySignedIn.tsx |     forget();\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const auth = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const s = {
    value: { user: null as null | { id: string; email: string; user_metadata: Record<string, unknown> }, isReady: true },
    token: false,
    set(next: { user: typeof s.value.user; isReady: boolean }) { s.value = next; listeners.forEach((l) => l()); },
    listeners,
  };
  return s;
});
vi.mock("@/hooks/useAuthReady", async () => {
  const { useEffect, useState } = await import("react");
  return {
    useAuthReady: () => {
      const [, bump] = useState(0);
      useEffect(() => { const l = () => bump((n) => n + 1); auth.listeners.add(l); return () => { auth.listeners.delete(l); }; }, []);
      return auth.value;
    },
    hasPersistedSession: () => auth.token,
    forceSignedOutSnapshot: () => {},
  };
});
const signOut = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/authSignOut", () => ({ signOutWithPushCleanup: signOut }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useCaptcha", () => ({
  useCaptcha: () => ({ ref: { current: null }, run: <T,>(fn: (token: string | undefined) => Promise<T>) => fn(undefined) }),
}));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticSuccess: () => {}, hapticError: () => {} }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));

import Login from "@/pages/auth/Login";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

const EMMA = { id: "u1", email: "emma@example.com", user_metadata: { full_name: "Emma Hebert" } };

function Landed() {
  const loc = useLocation();
  return <div data-testid="landed">{loc.pathname}</div>;
}
function renderLogin() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/home" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  signOut.mockClear();
  auth.token = false;
  auth.value = { user: null, isReady: true };
});
afterEach(() => cleanup());

describe("V-065: /login for someone already signed in", () => {
  it("V-065: signed in on arrival -> 'You’re already logged in' + 'Logged in as Emma H.', no form; Go to Home opens Home", () => {
    auth.value = { user: EMMA, isReady: true };
    const { container } = renderLogin();
    expect(screen.getByTestId("login-already-signed-in")).toBeTruthy();
    expect(screen.getByText("You’re already logged in")).toBeTruthy();
    expect(screen.getByText("Logged in as Emma H.", { exact: true })).toBeTruthy();
    expect(container.querySelector("#email")).toBeNull();
    expect(container.querySelector("#password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Go to Home" }));
    expect(screen.getByTestId("landed").textContent).toBe("/home");
  });

  it("V-065: 'Not you? Log out' signs out and then shows the form", async () => {
    auth.value = { user: EMMA, isReady: true };
    const { container } = renderLogin();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Not you? Log out" })); });
    expect(signOut).toHaveBeenCalledTimes(1);
    act(() => auth.set({ user: null, isReady: true }));
    expect(container.querySelector("#email")).not.toBeNull();
    // A sign-in made on the page afterwards is not "already signed in" (its own way into the app runs).
    act(() => auth.set({ user: EMMA, isReady: true }));
    expect(screen.queryByTestId("login-already-signed-in")).toBeNull();
  });

  it("V-065: while a stored session is still being read, Login's loading frame shows, never the form", () => {
    auth.token = true;
    auth.value = { user: null, isReady: false };
    const { container } = renderLogin();
    expect(container.querySelector("#email")).toBeNull();
    act(() => auth.set({ user: EMMA, isReady: true }));
    expect(screen.getByTestId("login-already-signed-in")).toBeTruthy();
  });

  it("V-065: signed out -> the form, and a sign-in on this page never flashes the card (inventory floor)", () => {
    const { container } = renderLogin();
    expect(container.querySelector("#email")).not.toBeNull();
    expect(screen.queryByTestId("login-already-signed-in")).toBeNull();
    act(() => auth.set({ user: EMMA, isReady: true }));
    expect(screen.queryByTestId("login-already-signed-in")).toBeNull();
  });

  it("V-065: the words are in English and Spanish", () => {
    for (const k of ["login.alreadyTitle", "login.alreadyAs", "login.alreadyGoHome", "login.alreadyNotYou"] as const) {
      expect(enScreens[k].length).toBeGreaterThan(3);
      expect(es[k].length).toBeGreaterThan(3);
    }
    expect(enScreens["login.alreadyAs"]).toContain("{name}");
    expect(es["login.alreadyAs"]).toContain("{name}");
  });
});

/**
 * FTU-0004: "Continue with Google" tapped on Create account, matched no account, and came back to /home. The one-account
 * question must open over Create account again, not over the "Welcome back" log-in page. The question itself stays (Q446).
 * @mutate src/components/ProtectedRoute.tsx | !lostMidUse && signupChoiceWaiting() ? "/signup" : "/login" | "/login"
 * @mutate src/lib/socialAuth.ts | getPublicOrigin()).pathname, opts.intent); | getPublicOrigin()).pathname);
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: null, profile: null, isLoading: false, isError: false, refresh: vi.fn() }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { ForcedLogoutBounce: "forced_logout_bounce" } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null }, error: null }) } },
}));

import ProtectedRoute from "./ProtectedRoute";
import { captureOAuthRedirectError, markOAuthPending, signupChoiceWaiting, takeOAuthRedirectError } from "@/lib/oauthRedirectError";

const CHOICE = "lh_account_choice:11111111-2222-4333-8444-555555555555";
const comeBack = (description: string) => {
  const q = new URLSearchParams({ error: "access_denied", error_description: description });
  return captureOAuthRedirectError(
    { pathname: "/home", search: `?${q}`, hash: "" } as Location,
    { state: null, replaceState: () => {} } as unknown as History,
  );
};
const Where = () => {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
};
const openHome = () => {
  render(
    <MemoryRouter initialEntries={["/home"]}>
      <Routes>
        <Route path="/home" element={<ProtectedRoute><div>HOME</div></ProtectedRoute>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  return screen.getByTestId("where").textContent;
};

beforeEach(() => {
  sessionStorage.clear();
  takeOAuthRedirectError();
});

describe("FTU-0004: the one-account question opens where the tap was", () => {
  it("a Create account tap comes back to Create account, with the question still waiting", () => {
    markOAuthPending("google", "/home", "signup");
    expect(comeBack(CHOICE)?.choice).toBeTruthy();
    expect(openHome()).toBe("/signup?redirect=%2Fhome");
    expect(signupChoiceWaiting()).toBe(true);
    expect(takeOAuthRedirectError()?.choice).toBeTruthy();
    expect(signupChoiceWaiting()).toBe(false);
  });

  it("a Log in tap still comes back to Log in", () => {
    markOAuthPending("google", "/home");
    expect(comeBack(CHOICE)?.choice).toBeTruthy();
    expect(openHome()).toBe("/login?redirect=%2Fhome");
  });

  it("any other refusal from Create account goes to Log in, which explains it", () => {
    markOAuthPending("google", "/home", "signup");
    comeBack("Unverified email with google");
    expect(openHome()).toBe("/login?redirect=%2Fhome");
  });

  it("the web sign-in passes the page along to the marker", () => {
    expect(readFileSync(join(process.cwd(), "src/lib/socialAuth.ts"), "utf8")).toMatch(/markOAuthPending\([^;]*, opts\.intent\);/);
  });
});

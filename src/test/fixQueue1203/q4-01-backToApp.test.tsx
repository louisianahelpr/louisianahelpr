/**
 * Fix queue 12-03, Q4-136 / FTU-1572: on the website, a confirmed sign-up that started in the app says go back to the
 * app (with an Open the app button) instead of moving on into the website.
 *
 * @mutate src/pages/auth/SignupPending.tsx |         if (sendBackToApp()) { setBackToApp(true); return; }\n |
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const getSessionMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resend: vi.fn(),
      getSession: (...args: unknown[]) => getSessionMock(...args),
      refreshSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const { default: SignupPending } = await import("@/pages/auth/SignupPending");

const confirmed = { data: { session: { user: { email: "jane@example.com", email_confirmed_at: "2026-12-03T10:00:00Z" } } }, error: null };

describe("FTU-1572: the website sends an app sign-up back to the app", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    getSessionMock.mockReset().mockResolvedValue(confirmed);
  });

  it("FTU-1572 a confirmed app sign-up opened in a browser says go back, with an Open the app button", async () => {
    render(
      <MemoryRouter initialEntries={["/signup-pending?from=app"]}>
        <SignupPending />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("signup-pending-back-to-app")).toBeInTheDocument();
    expect(screen.getByText("Go back to the Louisiana Helpr app to finish.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the app" }).getAttribute("href")).toBe("helpr:///home");
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("FTU-1572 a website sign-up still goes on into the app as before", async () => {
    render(
      <MemoryRouter initialEntries={["/signup-pending"]}>
        <SignupPending />
      </MemoryRouter>,
    );
    await vi.waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(screen.queryByTestId("signup-pending-back-to-app")).toBeNull();
  });
});

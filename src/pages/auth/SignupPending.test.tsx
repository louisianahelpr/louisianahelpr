// @mutate src/pages/auth/SignupPending.tsx |           {resent && !bounced && ( |           {false && (
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, act, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SignupPending from "./SignupPending";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";

const resendMock = vi.fn();
const getSessionMock = vi.fn();
const refreshSessionMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resend: (...args: unknown[]) => resendMock(...args),
      getSession: (...args: unknown[]) => getSessionMock(...args),
      refreshSession: (...args: unknown[]) => refreshSessionMock(...args),
      // AuthShell renders the shared Navbar on web, which reads useAuthReady.
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  }),
}));

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const EMAIL = "jane.doe@example.com";
const STORAGE_KEY = "helpr.pendingSignupEmail";

/** Renders the screen as if Signup had navigated here with `state.email`. */
const renderWithRouterState = (email?: string) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/signup-pending", state: email ? { email } : null }]}>
      <SignupPending />
    </MemoryRouter>,
  );

const noSession = { data: { session: null }, error: null };

describe("SignupPending", () => {
  beforeEach(() => {
    resendMock.mockReset().mockResolvedValue({ error: null });
    getSessionMock.mockReset().mockResolvedValue(noSession);
    refreshSessionMock.mockReset().mockResolvedValue({ data: {}, error: null });
    toastSuccess.mockReset();
    toastError.mockReset();
    navigateMock.mockReset();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("the address it's waiting on", () => {
    it("shows the address passed in router state", async () => {
      renderWithRouterState(EMAIL);
      expect(await screen.findByText(EMAIL)).toBeInTheDocument();
    });

    it("survives a reload — router state is lost, the address is not", async () => {
      // First visit seeds storage…
      const first = renderWithRouterState(EMAIL);
      await screen.findByText(EMAIL);
      first.unmount();

      // …a reload arrives with NO router state (it lives in the history entry).
      renderWithRouterState(undefined);
      expect(await screen.findByText(EMAIL)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /resend/i })).toBeInTheDocument();
    });

    it("degrades honestly when no address is known anywhere", async () => {
      renderWithRouterState(undefined);
      // The sentence is assembled from several JSX children, so match the
      // paragraph as a whole rather than a single text node.
      expect(
        await screen.findByText(
          (_, el) => el?.tagName === "P" && /verification link to your email/i.test(el.textContent ?? ""),
        ),
      ).toBeInTheDocument();
      // Nothing to resend TO, so the control isn't offered…
      expect(screen.queryByRole("button", { name: /resend/i })).not.toBeInTheDocument();
      // …but the route that does work still is.
      expect(screen.getByRole("link", { name: /change it/i })).toBeInTheDocument();
    });
  });

  describe("resend", () => {
    it("sends to the known address on one tap and reports back", async () => {
      renderWithRouterState(EMAIL);
      fireEvent.click(await screen.findByRole("button", { name: /resend/i }));

      await waitFor(() => {
        // The resent link lands back HERE, like Signup's first email (Q193:
        // it was /account-pending, a screen that no longer exists).
        expect(resendMock).toHaveBeenCalledWith({
          type: "signup",
          email: EMAIL,
          options: { emailRedirectTo: expect.stringMatching(/\/signup-pending$/) },
        });
      });
      const button = await screen.findByRole("button", { name: /resend in \d+s/i });
      expect(button).toBeDisabled();
    });

    // Member report 2026-10-23 (iPhone Safari, signed out, an address ALREADY
    // confirmed): "I press resend but nothing happens". Supabase answers that
    // resend with success and sends nothing, and the only sign was the button
    // label. Every success now shows a visible result with the way out.
    it("every success shows a visible result naming the address, with a Log in button for an already-confirmed address", async () => {
      renderWithRouterState(EMAIL);
      fireEvent.click(await screen.findByRole("button", { name: /resend/i }));

      const status = await screen.findByRole("status");
      expect(status.textContent).toContain(EMAIL);
      expect(status.textContent).toMatch(/new link is on its way/i);
      expect(status.textContent).toMatch(/already confirmed your email\? log in to continue/i);
      const login = within(status).getByRole("link", { name: /^log in$/i });
      expect(login).toHaveAttribute("href", "/login");
    });

    it("the result never says which case it is (signed out, it must not reveal whether an address has an account)", async () => {
      resendMock.mockResolvedValue({ error: { message: "User not found" } });
      renderWithRouterState(EMAIL);
      fireEvent.click(await screen.findByRole("button", { name: /resend/i }));

      const status = await screen.findByRole("status");
      expect(status.textContent).toMatch(/^If /);
      expect(status.textContent).not.toMatch(/no account|not found|is confirmed|isn't confirmed/i);
    });

    it("surfaces a rate limit — 'slow down' is actionable", async () => {
      resendMock.mockResolvedValue({ error: { message: "Email rate limit exceeded" } });
      renderWithRouterState(EMAIL);
      fireEvent.click(await screen.findByRole("button", { name: /resend/i }));

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      // Still offering the retry it just told them to make.
      expect(screen.getByRole("button", { name: /^resend$/i })).toBeInTheDocument();
      // A failure is the toast, never the "on its way" result.
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    // F260c (audit 11-10): a 429 worded "For security purposes, you can only request this after 46 seconds." fell
    // through to "Resent". Any 429 is the rate-limit toast, never the result panel.
    // @mutate src/pages/auth/SignupPending.tsx |       const limited = (error as { status?: number }).status === 429 \|\| msg.includes("only request this after"); |       const limited = false;
    // @mutate src/pages/auth/SignupPending.tsx |       const limited = (error as { status?: number }).status === 429 \|\| msg.includes("only request this after"); |       const limited = msg.includes("only request this after");
    for (const message of ["For security purposes, you can only request this after 46 seconds.", "Request refused"]) {
      it(`a 429 is the rate-limit toast, never "Resent" (F260c: ${message})`, async () => {
        resendMock.mockResolvedValue({ error: { message, status: 429 } });
        renderWithRouterState(EMAIL);
        fireEvent.click(await screen.findByRole("button", { name: /resend/i }));
        await waitFor(() => expect(toastError).toHaveBeenCalled());
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: /^resend$/i })).toBeInTheDocument();
      });
    }

    // Walk 12-1 #22: a request that never reached the server sent nothing. The page said "a new link is on its way"
    // and locked the button for 60 s. A lost connection reveals nothing about the address, so it is named.
    // @mutate src/pages/auth/SignupPending.tsx |       if (isAuthNetworkFailure(error)) { |       if (false) {
    for (const error of [
      { name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 },
      { name: "AuthRetryableFetchError", message: "Load failed", status: 0 },
    ]) {
      it(`a dropped connection is the connection toast, never "on its way" (walk 12-1 #22: ${error.message})`, async () => {
        resendMock.mockResolvedValue({ error });
        renderWithRouterState(EMAIL);
        fireEvent.click(await screen.findByRole("button", { name: /resend/i }));
        await waitFor(() => expect(toastError).toHaveBeenCalledWith("Connection trouble. Check your signal and try again."));
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: /^resend$/i })).toBeInTheDocument();
      });
    }

    it("hides every other failure — this screen is not an account oracle", async () => {
      // Supabase with enumeration protection OFF answers like this for an
      // address that has no account. Reporting it would let anyone test which
      // emails are registered, so it has to look exactly like success.
      resendMock.mockResolvedValue({ error: { message: "User not found" } });
      renderWithRouterState(EMAIL);
      fireEvent.click(await screen.findByRole("button", { name: /resend/i }));

      expect(await screen.findByRole("button", { name: /resend in \d+s/i })).toBeInTheDocument();
      expect(toastError).not.toHaveBeenCalled();
    });
  });

  describe("waiting for the click in the inbox", () => {
    it("stays put while the account is unconfirmed", async () => {
      renderWithRouterState(EMAIL);
      await waitFor(() => expect(getSessionMock).toHaveBeenCalled());
      expect(navigateMock).not.toHaveBeenCalled();
    });

    it("advances the moment the session comes back confirmed", async () => {
      getSessionMock.mockResolvedValue({
        data: { session: { user: { email_confirmed_at: "2026-07-26T12:00:00Z" } } },
        error: null,
      });
      renderWithRouterState(EMAIL);

      await waitFor(() => {
        expect(navigateMock).toHaveBeenCalledWith("/home", { replace: true });
      });
      // The pending address is spent — it must not outlive the wait.
      expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it("keeps polling, so a confirmation mid-wait is still caught", async () => {
      vi.useFakeTimers();
      renderWithRouterState(EMAIL);
      await act(async () => { await Promise.resolve(); });
      const callsAfterMount = getSessionMock.mock.calls.length;

      getSessionMock.mockResolvedValue({
        data: { session: { user: { email_confirmed_at: "2026-07-26T12:00:00Z" } } },
        error: null,
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });

      expect(getSessionMock.mock.calls.length).toBeGreaterThan(callsAfterMount);
      expect(navigateMock).toHaveBeenCalledWith("/home", { replace: true });
    });

    it("does NOT advance on a session whose email is still unconfirmed", async () => {
      // The gate is `email_confirmed_at`, not "is there a session". Supabase
      // hands back a session for an unconfirmed signup whenever email
      // confirmation is on but the link has not been clicked; routing on the
      // session alone walks an unverified address straight into the app.
      getSessionMock.mockResolvedValue({
        data: { session: { user: { email: EMAIL, email_confirmed_at: null } } },
        error: null,
      });
      renderWithRouterState(EMAIL);
      await waitFor(() => expect(getSessionMock).toHaveBeenCalled());
      expect(navigateMock).not.toHaveBeenCalled();
      // …and the pending address survives, because the wait is not over.
      expect(sessionStorage.getItem(STORAGE_KEY)).toBe(EMAIL);
    });

    it("names the SIGNED-IN user's address when router state is empty (Q193)", async () => {
      // ProtectedRoute sends every unconfirmed account here from any route,
      // with no router state and no sessionStorage record.
      getSessionMock.mockResolvedValue({
        data: { session: { user: { email: "gated@example.test", email_confirmed_at: null } } },
        error: null,
      });
      renderWithRouterState(undefined);
      expect(await screen.findByText("gated@example.test")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /resend/i })).toBeInTheDocument();
    });

    it("the signed-in address beats a stale sessionStorage one (Q193 review)", async () => {
      sessionStorage.setItem(STORAGE_KEY, "old.signup@example.test");
      getSessionMock.mockResolvedValue({
        data: { session: { user: { email: "signed.in@example.test", email_confirmed_at: null } } },
        error: null,
      });
      renderWithRouterState(undefined);
      expect(await screen.findByText("signed.in@example.test")).toBeInTheDocument();
      expect(screen.queryByText("old.signup@example.test")).toBeNull();
    });

    it("refreshes an unconfirmed session at most every 15s, so another device's click lets this tab in (Q193)", async () => {
      vi.useFakeTimers();
      getSessionMock.mockResolvedValue({
        data: { session: { user: { email: EMAIL, email_confirmed_at: null } } },
        error: null,
      });
      renderWithRouterState(EMAIL);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(refreshSessionMock).toHaveBeenCalledTimes(1);
      // Two more 5s polls, still inside the 15s window: no second refresh.
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(refreshSessionMock).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(refreshSessionMock).toHaveBeenCalledTimes(2);
      // The refresh re-issued a confirmed token: the next poll lets them in.
      getSessionMock.mockResolvedValue({
        data: { session: { user: { email: EMAIL, email_confirmed_at: "2026-09-23T12:00:00Z" } } },
        error: null,
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(navigateMock).toHaveBeenCalledWith("/home", { replace: true });
    });

    it("never refreshes when nobody is signed in", async () => {
      renderWithRouterState(EMAIL);
      await waitFor(() => expect(getSessionMock).toHaveBeenCalled());
      expect(refreshSessionMock).not.toHaveBeenCalled();
    });

    it("ignores a session error rather than routing on bad data", async () => {
      getSessionMock.mockResolvedValue({ data: { session: null }, error: { message: "network" } });
      renderWithRouterState(EMAIL);
      await waitFor(() => expect(getSessionMock).toHaveBeenCalled());
      expect(navigateMock).not.toHaveBeenCalled();
    });
  });

  // ID check copy (owner 11-20): this sign-up screen never mentions an ID check, switch on or off.
  // The check is explained where it happens (a poster's first offer, a Helpr's first hire, a delivery).
  describe("the ID check line", () => {
    afterEach(() => setIdentityCheckOn(false));

    it("says nothing about an ID check while identity_check is off", async () => {
      setIdentityCheckOn(false);
      renderWithRouterState(EMAIL);
      await screen.findByText(EMAIL);
      expect(screen.queryByText(/\bID\b|identity/i)).toBeNull();
    });

    // Audit 11-20 night #20/#25 (owner 11-20): no ID talk on a sign-up screen, switch on or off.
    it("says nothing about an ID check even while the switch is on", async () => {
      setIdentityCheckOn(true);
      renderWithRouterState(EMAIL);
      await screen.findByText("Then you’re in: post, apply, buy or sell.");
      expect(screen.queryByText(/\bID\b|identity/i)).toBeNull();
    });
  });
});

// PROVEN RED: routing on the presence of a session instead of on
// `email_confirmed_at` fails "does NOT advance on a session whose email is
// still unconfirmed" — an unverified address walked into the app.
// BLIND TO: whether Supabase really withholds `email_confirmed_at` for an
// unclicked link, and the enumeration fall-through (asserted, not mutated).
// @mutate src/pages/auth/SignupPending.tsx | if (sessionUser?.email_confirmed_at) { | if (sessionUser) {

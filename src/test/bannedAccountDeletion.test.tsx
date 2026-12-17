/**
 * A banned user can delete their account from inside the app.
 *
 * AL-004. Apple requires in-app account deletion (App Store Review Guideline
 * 5.1.1(v)) and App Review may exercise the path. A banned user could not:
 * `ProtectedRoute` runs its ban gate on every protected route, so
 * /profile — the only screen carrying the delete control — redirected them
 * straight back to /account-banned. That screen offered Support, Rules and Sign out and nothing else, so
 * their only route to deletion was emailing a human.
 *
 * The API half pointed the other way: `delete-own-account` never read
 * `ban_status`, so it worked fine for exactly the user the UI blocked.
 *
 * This pins the two things that fix has to keep true:
 *   1. /account-banned offers deletion, and completing it calls the same
 *      edge function with the same confirmation phrase Profile sends.
 *   2. The dialog TELLS a banned user the ban survives. The retention
 *      (20260903014600) is invisible from the UI, and a suspended user
 *      pressing "Delete my account" believing it clears their suspension is the
 *      exact trust defect RetentionSummary was written to prevent.
 *
 * @mutate src/pages/auth/AccountBanned.tsx | : wordInLang("fd.ban.keptTemp", "This suspension: it applies again if you sign up with this email before it ends"), | : "Your data will be removed.",
 * @mutate src/hooks/useDeleteAccount.ts | if (error) throw error; | if (error) void error;
 * @mutate src/pages/auth/AccountBanned.tsx |     <AuthShell hideBack hideHeader hideFooter centerColumn maxWidth="sm" noWebChrome>\n      <div className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6 text-center"> |     <AuthShell hideBack centerColumn eyebrow="Account status" maxWidth="sm">\n      <div className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6 text-center">
 * @mutate src/pages/auth/AccountBanned.tsx |     <AuthShell hideBack hideHeader hideFooter centerColumn maxWidth="sm" noWebChrome>\n      <div className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6 text-center"> |     <AuthShell hideBack hideHeader centerColumn maxWidth="sm" noWebChrome>\n      <div className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6 text-center">
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
// Step 2 asks for the password before deleting (A3-I5, owner 2026-10-29).
const signInWithPassword = vi.fn().mockResolvedValue({ data: {}, error: null });
const signOut = vi.fn().mockResolvedValue(undefined);
const currentUser = {
  user: { id: "u1", email: "banned@example.com", identities: [{ provider: "email" }] },
  profile: { ban_status: "temp_banned", auto_suspended_until: null as string | null },
  isLoading: false,
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // AuthShell renders the marketing Navbar, which mounts useAuthReady.
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
    },
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/authSignOut", () => ({ signOutWithPushCleanup: () => signOut() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => currentUser }));
const navigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import AccountBanned from "@/pages/auth/AccountBanned";

beforeAll(() => {
  // jsdom lacks a few pointer APIs Radix dialogs touch.
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture ?? (() => false);
  Element.prototype.setPointerCapture = Element.prototype.setPointerCapture ?? (() => {});
  Element.prototype.releasePointerCapture = Element.prototype.releasePointerCapture ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

beforeEach(() => {
  invoke.mockReset().mockResolvedValue({ data: { success: true }, error: null });
  signOut.mockClear().mockResolvedValue(undefined);
  navigate.mockClear();
  currentUser.profile = { ban_status: "temp_banned", auto_suspended_until: null };
});

const renderScreen = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/account-banned"]}>
        <AccountBanned />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("/account-banned — what sits around the card (owner, 2026-10-03)", () => {
  it("shows no Helpr · LA wordmark or 'Account status' header above it", async () => {
    renderScreen();
    await screen.findByRole("button", { name: /delete account/i });
    expect(screen.queryByText(/^account status$/i)).not.toBeInTheDocument();
    // AuthShell's display-face wordmark; the navbar's small sans logo stays.
    const wordmark = screen.queryAllByText(/^helpr$/i).filter((e) => e.className.includes("font-display"));
    expect(wordmark).toEqual([]);
    // nor the marketing footer under it (owner, 2026-10-03)
    expect(screen.queryByText(/hire a helpr or find local work/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });

  it("keeps Log out: a banned account stays signed in (Q281), and on a shared computer it is the only way to end the session", async () => {
    renderScreen();
    expect(await screen.findByRole("button", { name: /log out/i })).toBeInTheDocument();
  });
});

describe("/account-banned — in-app account deletion", () => {
  it("offers deletion, and it is not the promoted action", async () => {
    renderScreen();

    const del = await screen.findByRole("button", { name: /delete account/i });
    expect(del).toBeInTheDocument();

    // The appeal is the route back in, so it keeps the filled treatment and
    // Delete stays subordinate. A ban screen whose loudest control is
    // "delete everything" pushes people past the one thing that helps them.
    const appeal = screen.getByRole("link", { name: /contact support/i });
    expect(appeal).toBeInTheDocument();
  });

  it("tells the user the ban survives the deletion — a suspension, by name", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));

    // Under "Kept, without your name", beside the payment records and the
    // reviews they wrote.
    expect(
      await screen.findByText(/this suspension: it applies again if you sign up with this email/i),
    ).toBeInTheDocument();
  });

  it("says 'ban', not 'suspension', when the ban is permanent", async () => {
    currentUser.profile = { ban_status: "permanently_banned", auto_suspended_until: null };
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));

    expect(
      await screen.findByText(/this ban: it applies again if you sign up with this email/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/before it ends/i)).not.toBeInTheDocument();
  });

  it("completes: two steps, the confirmation phrase, then the edge function and a sign-out", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));

    fireEvent.click(await screen.findByRole("button", { name: /^continue$/i }));

    const input = await screen.findByLabelText(/type delete to confirm account deletion/i);
    const confirm = screen.getByRole("button", { name: /delete my account/i });

    // Guarded until the phrase matches exactly — the same gate Profile has.
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: "delete" } });
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: "DELETE" } });
    // Still guarded: the password is the second half (A3-I5).
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/your password/i), { target: { value: "pw" } });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(signInWithPassword).toHaveBeenCalledWith({ email: "banned@example.com", password: "pw", options: { captchaToken: undefined } }),
    );

    // The server contract is unchanged: the dialog's short phrase maps to the
    // long one the edge function has always validated. If these ever drift,
    // deletion returns 400 "Invalid confirmation" for every user.
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("delete-own-account", {
        body: { confirmation: "DELETE MY ACCOUNT" },
      }),
    );
    // NOT signed out yet, and NOT navigated away. The account is gone and the
    // person has been told nothing; that is the whole defect this pins.
    // Deletion used to end here — sign out, `navigate("/")`, and drop the user
    // on the marketing landing page with no message, which is what a session
    // expiring looks like. Measured on the real screen 2026-09-06: zero toasts
    // fired, and the toast channel could not have carried it anyway
    // (`applyToastPolicy` suppresses every actionless `toast.success`).
    expect(await screen.findByText(/Your account is deleted\./i)).toBeTruthy();
    expect(signOut).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    // The sign-out and the redirect hang off the acknowledgement, so they
    // cannot happen before the confirmation has been on screen.
    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    await waitFor(() => expect(signOut).toHaveBeenCalled());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }));
  });

  it("never reports a deletion failure after the account is already gone", async () => {
    // THE bug external QA hit. `invoke`, `signOutWithPushCleanup()` and
    // `navigate("/")` sat in ONE try block under one catch, so a sign-out that
    // failed AFTER the purge and after `auth.admin.deleteUser` surfaced as
    // "Couldn't delete your account — try again?" and skipped the navigate,
    // leaving the person on their own profile, still holding a session token,
    // told the most irreversible action in the app had not happened. It had.
    //
    // `auth.signOut()` really can reject: auth-js throws
    // NavigatorLockAcquireTimeoutError out of `_acquireLock` when another tab
    // holds the storage lock.
    signOut.mockRejectedValue(new Error("NavigatorLockAcquireTimeoutError"));
    const { toast } = await import("sonner");
    (toast.error as ReturnType<typeof vi.fn>).mockClear();

    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^continue$/i }));
    fireEvent.change(await screen.findByLabelText(/type delete to confirm/i), {
      target: { value: "DELETE" },
    });
    fireEvent.change(screen.getByLabelText(/your password/i), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: /delete my account/i }));

    await waitFor(() => expect(invoke).toHaveBeenCalled());
    // Confirmed, not blamed.
    expect(await screen.findByText(/Your account is deleted\./i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    await waitFor(() => expect(signOut).toHaveBeenCalled());

    // The failed sign-out is a local cleanup problem. It must never be shown
    // as a failed deletion, and it must never strand the user in the app.
    for (const call of (toast.error as ReturnType<typeof vi.fn>).mock.calls) {
      expect(String(call[0])).not.toMatch(/couldn't delete/i);
    }
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }));
  });

  it("does not sign the user out when the server refuses", async () => {
    // The real 409: active job or escrow still in flight. The account still
    // exists, so dropping the session would strand them at /login with no
    // explanation for why nothing happened.
    invoke.mockResolvedValue({ data: null, error: new Error("non-2xx") });

    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^continue$/i }));
    fireEvent.change(await screen.findByLabelText(/type delete to confirm/i), {
      target: { value: "DELETE" },
    });
    fireEvent.change(screen.getByLabelText(/your password/i), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: /delete my account/i }));

    await waitFor(() => expect(invoke).toHaveBeenCalled());

    // THE property that matters: the account still exists, so the session must
    // survive. Signing them out on a refusal would drop a banned user at
    // /login with no explanation for why nothing happened — and /account-banned
    // is the only screen that would have told them.
    expect(signOut).not.toHaveBeenCalled();

    // The refusal reaches the user as a toast carrying the server's sentence
    // ("you still have escrow in flight") — hence `functionErrorMessage`
    // rather than the SDK's "non-2xx".
    const { toast } = await import("sonner");
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    // And the flow is not wedged. Step 2 now stays open on commit (its delete
    // button calls preventDefault so a wrong password can be said under the
    // field, A3-I5), so the person can retry or go Back from right there.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /delete my account/i })).toBeEnabled(),
    );
  });
});

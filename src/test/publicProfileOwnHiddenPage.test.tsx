/**
 * F282a (whole-app audit 11-10, W2): "Your public profile: louisianahelpr.com/u/<handle>" on You opened "This profile isn't
 * available ... isn't public right now" for the member herself. public_profile_by_handle hides unverified, banned,
 * seed, anonymised, under-18 and test members (profile_page_hidden, 20261105172514), and that is right for everyone
 * else; but the owner was told nothing about why their own link is a dead end. When the signed-in member's own handle
 * is the one that came back empty, the page now says the page is theirs and hidden, why that happens and where to go,
 * instead of the stranger's "link may be old" copy. A stranger on the same URL still gets the generic card.
 *
 * @mutate src/pages/u/PublicProfilePage.tsx | const ownHidden = !!handle && !!me?.handle && me.handle === handle; | const ownHidden = false;
 * Audit 11-21 (P20): one explanation with Home's "Your public profile" card, and "Go to your profile".
 * @mutate src/pages/u/PublicProfilePage.tsx |       body={ownHiddenEmail ? t("yp.hiddenEmail") : t("yp.hiddenOther")} |       body="Neighbors can't open it yet. Your public profile shows once your email is verified and your account is in good standing."
 * @mutate src/pages/u/PublicProfilePage.tsx | : <Link to="/profile">{t("yp.seeMyAccount")}</Link>} | : <Link to="/profile">Go to You</Link>}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
let signedIn: { id: string } | null = null;
let myHandle: string | null = null;
let emailVerified: boolean | undefined;
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title?: ReactNode; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: signedIn, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: myHandle ? { handle: myHandle, email_verified: emailVerified } : null, isLoading: false }) }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");

const show = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  signedIn = null;
  myHandle = null;
});

describe("the owner's own hidden /u page (F282a)", () => {
  it("tells the member the page is theirs and hidden, with the reasons and a way back to You", async () => {
    signedIn = { id: "u-hallie" };
    myHandle = "hallie-h";
    show("/u/Hallie-H");
    expect(await screen.findByText("Your public profile is hidden right now")).toBeTruthy();
    // Audit 11-21 (P20): the reason is Home's card's own words (under review, or a test account), and the way back
    // reads "Go to your profile" (it read "Go to You").
    // FTU-0222 (fix queue 1203 Q5-150): there is no account review, and a real member never reads about test accounts.
    expect(screen.getByText(/Neighbors can't open it right now/)).toBeTruthy();
    expect(screen.queryByText(/under review|test account/i)).toBeNull();
    expect(screen.queryByText(/good standing/i)).toBeNull();
    // V-192 (fix queue 12-3 Q3-28): "See my account" (it read "Go to your profile" under a "Profile" title).
    expect(screen.getByRole("link", { name: "See my account" }).getAttribute("href")).toBe("/profile");
    expect(screen.queryByRole("link", { name: "Go to You" })).toBeNull();
    expect(screen.queryByText("This profile isn't available")).toBeNull();
    expect(screen.queryByText(/no longer on Helpr/)).toBeNull();
  });

  it("an unconfirmed email says so and goes to Account and security, as Home's card does (P20)", async () => {
    signedIn = { id: "u-hallie" };
    myHandle = "hallie-h";
    emailVerified = false;
    show("/u/Hallie-H");
    expect(await screen.findByText(/until your email is confirmed/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Account and security" }).getAttribute("href")).toBe("/profile?tab=security");
    emailVerified = undefined;
  });

  it("a stranger on the same hidden handle still gets the generic card", async () => {
    signedIn = { id: "u-someone" };
    myHandle = "someone-else";
    show("/u/hallie-h");
    expect(await screen.findByText("This profile isn't available")).toBeTruthy();
    expect(screen.queryByText("Your public profile is hidden right now")).toBeNull();
  });

  it("a guest gets the generic card", async () => {
    show("/u/hallie-h");
    expect(await screen.findByText("This profile isn't available")).toBeTruthy();
    expect(screen.queryByText("Your public profile is hidden right now")).toBeNull();
  });
});

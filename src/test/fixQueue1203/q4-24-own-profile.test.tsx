/**
 * Fix queue 1203 Q4-24, V-193: your own "Public profile" preview looked nothing like the page the public sees (a
 * left-aligned card with four stat boxes on /user/<you>, against the centered /u page guests get).
 *
 * Confirmed fixed on the train: /user/<your id> forwards you to your own /u/<handle> page, the very page guests see
 * (UserProfileRoute -> MemberForward -> PublicProfileForward), and there the owner strip says what it is and offers
 * Edit profile. A hidden page stays on /user, titled "Your profile" (V-007), so it never calls itself the public view.
 *
 * @mutate src/components/profile/PublicProfileForward.tsx | return <PublicProfileForward userId={userId} none={members} notDeployed={members} wait={wait} />; | return self ? <>{members}</> : <PublicProfileForward userId={userId} none={members} notDeployed={members} wait={wait} />;
 * @mutate src/components/profile/publicProfile/PublicProfileOwnerSteps.tsx | This is what others see when you share your link. | Your profile.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
let signedIn: { id: string } | null = null;
const blockChain = { select: () => blockChain, eq: () => blockChain, limit: async () => ({ data: [], error: null }) };
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => blockChain } }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/ProtectedRoute", () => ({ default: ({ children }: { children: ReactNode }) => <div data-testid="members-only">{children}</div> }));
vi.mock("@/components/RouteSuspenseFallback", () => ({ RouteSuspenseFallback: () => <p>loading</p> }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: signedIn, isReady: true }) }));

// Any member id: the shared test accounts' ids live only in scripts/test-signin-link.mjs (Q1650).
const ME = "00000000-0000-4000-a000-0000000000b1";

describe("Q4-24 own public profile", () => {
  beforeEach(() => {
    rpc.mockReset();
    signedIn = null;
  });

  it("V-193: your own /user/<id> opens your /u page, the same page guests see, not a separate preview layout", async () => {
    signedIn = { id: ME };
    rpc.mockResolvedValue({ data: "eli-b", error: null });
    const { UserProfileRoute } = await import("@/components/profile/PublicProfileForward");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/user/${ME}`]}>
          <Routes>
            <Route path="/user/:userId" element={<UserProfileRoute><p>the old preview</p></UserProfileRoute>} />
            <Route path="/u/:handle" element={<p>the public page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("the public page")).toBeTruthy();
    expect(screen.queryByText("the old preview")).toBeNull();
    expect(rpc).toHaveBeenCalledWith("handle_for_user", { p_user_id: ME });
  });

  it("V-193: on your own /u page a strip says this is what others see, with Edit profile", async () => {
    const { PublicProfileOwnerSteps } = await import("@/components/profile/publicProfile/PublicProfileOwnerSteps");
    render(
      <MemoryRouter>
        <PublicProfileOwnerSteps p={{ handle: "eli-b", photo_url: "https://x.test/p.jpg", bio: "I fix fences.", skills: "Yard work" }} />
      </MemoryRouter>,
    );
    expect(screen.getByText("This is what others see when you share your link.")).toBeTruthy();
    expect(screen.getByTestId("pp-owner-edit").getAttribute("href")).toBe("/profile?tab=profile");
  });
});

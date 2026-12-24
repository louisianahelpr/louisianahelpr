/**
 * Nightly #4733 (12-23): /user/<id> with every read failing kept requesting and never showed its error state
 * (420-497 failed requests, 20 skeletons, no words). A failed block check rendered /user, whose own useBlockedByMe
 * refetched on mount; with no data that puts the shared query back to "pending", so MemberForward swapped /user for its
 * wait, the check failed again, /user mounted again, and so on for as long as the page stayed open.
 *
 * @mutate src/components/profile/PublicProfileForward.tsx | if (blocked.isPending && blocked.errorUpdateCount === 0) return wait; | if (blocked.isPending) return wait;
 * @mutate src/components/profile/PublicProfileForward.tsx | if (blocked.isPending \|\| blocked.isError \|\| blocked.data) | if (blocked.isError \|\| blocked.data)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBlockedByMe } from "@/pages/user/useBlockedByMe";

const ID = "3f2a1b0c-1111-4222-8333-444455556666";
let reads = 0;
let failing = true;
const chain = {
  select: () => chain,
  eq: () => chain,
  limit: async () => {
    reads += 1;
    await new Promise((r) => setTimeout(r, 5));
    return failing ? { data: null, error: { message: "boom", code: "500" } } : { data: [], error: null };
  },
};
const rpc = vi.fn(async () => ({ data: "eli-b", error: null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => rpc(), from: () => chain } }));
vi.mock("@/components/ProtectedRoute", () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "me" }, isReady: true }) }));

/** /user's own use of the same check (UserProfile.tsx): it mounts a second observer and offers Retry. */
function MemberPage() {
  const q = useBlockedByMe("me", ID);
  return q.isError ? <button onClick={() => void q.refetch()}>Retry</button> : <p>member page loading</p>;
}

async function show() {
  const { UserProfileRoute } = await import("@/components/profile/PublicProfileForward");
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/user/${ID}`]}>
        <Routes>
          <Route path="/user/:userId" element={<UserProfileRoute><MemberPage /></UserProfileRoute>} />
          <Route path="/u/:handle" element={<p>public page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
/** Many short flushes: act holds React's updates until it ends, so one long wait hides the loop. */
const settle = async () => {
  for (let i = 0; i < 12; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
};

describe("a failed block check on /user/<id>", () => {
  beforeEach(() => { reads = 0; failing = true; });

  it("settles on /user's error and Retry instead of asking forever", async () => {
    await show();
    await settle();
    // One read for the route, one when /user mounts. The loop adds one on every flush.
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(2);
    expect(screen.getByText("Retry")).toBeTruthy();
  });

  it("forwards to the public page once Retry succeeds", async () => {
    await show();
    await settle();
    failing = false;
    fireEvent.click(screen.getByText("Retry"));
    expect(await screen.findByText("public page")).toBeTruthy();
  });
});

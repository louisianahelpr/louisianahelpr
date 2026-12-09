/**
 * UX-4 (owner approved 2026-10-29, Q2484): a Helpr whose "jobs I'm doing" list is empty is pointed to their own
 * page link (/u/<handle>, owner 2026-11-05 share-profile audit H5; it was the /book link) and to "Notify me when one lands", not only to Browse. Renders the REAL AppliedJobsTab with no
 * applications and presses both.
 *
 * @mutate src/pages/jobs/AppliedJobsTab.tsx | <EmptyJobsWaysOut userId={userId} onNavigate={navigate} /> | null
 * @mutate src/pages/jobs/EmptyJobsWaysOut.tsx | shareMyPage(firstNameOf(profile?.full_name)) | Promise.resolve()
 * @mutate src/pages/jobs/EmptyJobsWaysOut.tsx | void shareMyPage(firstNameOf(profile?.full_name)) | void shareBookMe(userId, firstNameOf(profile?.full_name))
 * @mutate src/pages/jobs/EmptyJobsWaysOut.tsx | onClick={notifyWhenWorkLands} | onClick={() => undefined}
 * @mutate src/pages/jobs/EmptyJobsWaysOut.tsx |           variant="outline" |           variant="link"
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { shareBookMe, shareMyPage, notify } = vi.hoisted(() => ({
  shareBookMe: vi.fn((_id: string, _first: string) => Promise.resolve("shared")),
  shareMyPage: vi.fn((_first: string) => Promise.resolve("shared")),
  notify: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/bookMe", async (io) => ({ ...(await io<typeof import("@/lib/bookMe")>()), shareBookMe }));
vi.mock("@/lib/profileLink/api", async (io) => ({ ...(await io<typeof import("@/lib/profileLink/api")>()), shareMyPage }));
vi.mock("@/hooks/useNotifyWhenWorkLands", () => ({ useNotifyWhenWorkLands: () => notify }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: { full_name: "Ann Boudreaux" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "or", "order", "limit", "maybeSingle", "single"]) chain[m] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return {
    supabase: {
      from: () => chain,
      rpc: () => Promise.resolve({ data: [], error: null }),
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    },
  };
});

import { AppliedJobsTab } from "@/pages/jobs/AppliedJobsTab";

type Props = Parameters<typeof AppliedJobsTab>[0];
const noop = () => {};
function renderEmpty() {
  const props = {
    apps: [], expandedJobIds: new Set<string>(), toggleExpandedJobId: noop, helperReviewedJobIds: new Set<string>(),
    latestTracking: {}, userId: "helpr-1", onHelperResponse: noop, respondingHelperAppId: null, onComplete: noop,
    completingJobId: null, onResolveRevision: noop, onHelperReview: noop, onDispute: noop, onViewDispute: noop, onRefresh: noop,
  } as unknown as Props;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/jobs"]}>
        <AppliedJobsTab {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("UX-4: the empty jobs list points to your page link and to job alerts", () => {
  beforeEach(() => { shareBookMe.mockClear(); shareMyPage.mockClear(); notify.mockClear(); });

  it("shows both beside Browse, as the shared pill Button", () => {
    renderEmpty();
    // Inventory floor: Browse plus the two new ways out (a render that drops either sits at 1).
    expect(screen.getAllByRole("button").length).toBeGreaterThan(2);
    expect(screen.getByRole("button", { name: /Browse jobs/ })).toBeTruthy();
    const share = screen.getByRole("button", { name: "Share your page" });
    const alerts = screen.getByRole("button", { name: "Notify me when one lands" });
    for (const b of [share, alerts]) expect(b.className.split(/\s+/), b.textContent ?? "").toContain("rounded-full");
    // The share button reads as a button (an outline pill), not a bare link.
    expect(share.className).toMatch(/\bborder\b/);
  });

  it("Share opens YOUR /u page's share sheet with your first name, never the old /book link", () => {
    renderEmpty();
    fireEvent.click(screen.getByRole("button", { name: "Share your page" }));
    expect(shareMyPage).toHaveBeenCalledTimes(1);
    expect(shareMyPage).toHaveBeenCalledWith("Ann");
    expect(shareBookMe).not.toHaveBeenCalled();
  });

  it("Notify me runs the one shared job-alert handler", () => {
    renderEmpty();
    fireEvent.click(screen.getByRole("button", { name: "Notify me when one lands" }));
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

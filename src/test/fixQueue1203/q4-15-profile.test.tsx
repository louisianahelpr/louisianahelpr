/**
 * Fix queue 12-03, Q4-15. V-189: someone else's desktop profile with nothing on it was blank under the header card.
 * From lg each missing section (For sale, the member's posted jobs, Reviews) still shows as a card with a short line.
 *
 * @mutate src/pages/u/PublicProfilePage.tsx |       {desktopEmpty && <PublicProfileEmptySections | {false && <PublicProfileEmptySections
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
const me = { handle: null as string | null };
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title?: ReactNode; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "viewer" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "viewer" }, profile: me.handle ? { handle: me.handle } : null, isLoading: false }),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/components/profile/publicProfile/PublicProfileMemberActions", () => ({ PublicProfileMemberActions: () => null }));
vi.mock("@/components/profile/publicProfile/PublicJobPhotos", () => ({ PublicJobPhotos: () => null, MyJobPhotosPicker: () => null }));
vi.mock("@/components/profile/publicProfile/PublicProfileMovingSale", () => ({ PublicProfileMovingSale: () => null, useMemberHasMovingSale: () => false }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");

const empty = {
  handle: "eli-b", name: "Eli B.", photo_url: null, member_since: "2026-11-01T12:00:00Z", town: "Lafayette",
  stats: { review_count: 0, avg_rating: null, is_id_verified: false },
  listings: [] as unknown[], jobs: [] as unknown[],
  helpr: { jobs_done: 0, categories: [], review_total: 0, reviews: [] },
  poster: { reviews: [], review_total: 0, avg_rating: null },
  wanted: [], blocked_by_me: false, blocked_user_id: null,
};

const show = (page: Record<string, unknown>) => {
  rpc.mockResolvedValue({ data: page, error: null });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/u/${String(page.handle)}`]}><Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
};

afterEach(() => {
  cleanup();
  me.handle = null;
});

describe("Q4-15 V-189: an empty profile is not half blank on a desktop", () => {
  it("V-189 someone else's empty page shows For sale, posted jobs and Reviews cards (desktop only), and the one-line note is phone only", async () => {
    show(empty);
    const wrap = await screen.findByTestId("pp-empty-sections");
    expect(wrap.className).toContain("max-lg:hidden");
    expect(wrap.querySelectorAll("[data-pp-empty-section]").length).toBe(3);
    expect(screen.getByRole("heading", { name: "For sale" })).toBeTruthy();
    expect(screen.getByText("Eli has nothing for sale right now.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Jobs Eli posted" })).toBeTruthy();
    expect(screen.getByText("No open jobs from Eli right now.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Reviews" })).toBeTruthy();
    expect(screen.getByText("No reviews yet. Eli is new here.")).toBeTruthy();
    expect(screen.getByText(/hasn.t posted anything yet/).className).toContain("lg:hidden");
  });

  it("V-189 only the missing sections get a card: a member with a listing and a review gets just the jobs card", async () => {
    show({
      ...empty,
      listings: [{ id: "i1", title: "Oak dresser", current_price_cents: 12000, area_label: "Lafayette", photo_id: null, live_at: "2026-11-30T00:00:00Z" }],
      helpr: { jobs_done: 1, categories: ["yard_work"], review_total: 1, reviews: [{ rating: 5, feedback: "Great", created_at: "2026-11-10T00:00:00Z", reviewer_name: "Yusef H.", job_category: "yard_work", response_text: null, response_at: null, side: "helpr" }] },
    });
    const wrap = await screen.findByTestId("pp-empty-sections");
    expect([...wrap.querySelectorAll("[data-pp-empty-section]")].map((e) => e.getAttribute("data-pp-empty-section"))).toEqual(["pp-empty-jobs"]);
  });

  it("V-189 your own page gets no stranger-facing empty cards", async () => {
    me.handle = "eli-b";
    show(empty);
    await screen.findByText(/You haven.t posted anything yet/);
    expect(screen.queryByTestId("pp-empty-sections")).toBeNull();
  });
});

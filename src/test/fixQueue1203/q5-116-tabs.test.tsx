/**
 * Fix queue 12-03, Q5-116, FTU-0228 on the real page: a member with finished jobs opens on Work on a phone, but a
 * visitor sent from Declutter (?from=declutter, which every Declutter link to a seller's page now carries) or a member
 * with a moving sale opens on For sale, where the sale is. The reviewer of 12-5 found the moving-sale share link
 * landing on Work; these render /u/<handle> to prove both paths.
 *
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx |   if (from === "declutter" \|\| hasMovingSale === true) return "sale"; |   if (from === "declutter") return "sale";
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx |   if (preferred && tabs.some((t) => t.key === preferred)) return preferred; |
 * @mutate src/pages/u/PublicProfilePage.tsx | preferredProfileTab(p, search.get("from"), hasMovingSale) | preferredProfileTab(p, null, hasMovingSale)
 * @mutate src/components/profile/publicProfile/PublicProfileMovingSale.tsx |   if (sale.isPending) return null;\n  return !!sale.data; |   return false;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const rpc = vi.fn();
const auth = vi.hoisted(() => ({ user: { id: "viewer" } as { id: string } | null, isReady: true }));
const sale = vi.hoisted(() => ({ has: false as boolean | null, featureOn: true, fetched: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main data-shell="app">{children}</main> }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: ReactNode }) => <main data-shell="public">{children}</main> }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => auth }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: auth.user, profile: { handle: "someone-else" }, isLoading: false }) }));
vi.mock("@/components/profile/publicProfile/PublicProfileMemberActions", () => ({ PublicProfileMemberActions: () => null }));
vi.mock("@/components/profile/publicProfile/PublicJobPhotos", () => ({ PublicJobPhotos: () => null, MyJobPhotosPicker: () => null }));
vi.mock("@/components/profile/publicProfile/PublicProfileMovingSale", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/profile/publicProfile/PublicProfileMovingSale")>()),
  PublicProfileMovingSale: () => null,
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => sale.featureOn, useFeatureStatus: () => ({ on: sale.featureOn, settled: true }) }));
vi.mock("@/lib/hireMe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hireMe")>()),
  hireTargetByHandle: async () => ({ id: "seller-1" }),
}));
vi.mock("@/lib/declutter/movingSale", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/movingSale")>()),
  fetchSellerMovingSale: async (id: string) => {
    sale.fetched.push(id);
    return sale.has ? { moveOutOn: "2026-12-30", saleName: null, startsOn: null, items: [], more: false } : null;
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");
const { useMemberHasMovingSale } = await import("@/components/profile/publicProfile/PublicProfileMovingSale");

const PAGE = {
  handle: "eli-b", name: "Eli B.", photo_url: null, member_since: "2025-03-01T12:00:00Z", town: "Lafayette", bio: "I fix fences.",
  skills: "Yard work", stats: { review_count: 1, avg_rating: 5, is_id_verified: true }, listing_count: 2, job_count: 1,
  listings: [
    { id: "i1", title: "Oak dresser", price_cents: 500, area_label: "Mid City", photo_id: "p1", live_at: "2026-10-30T00:00:00Z" },
    { id: "i2", title: "Free lamp", price_cents: 0, area_label: null, photo_id: null, live_at: "2026-10-29T00:00:00Z" },
  ],
  jobs: [{ id: "j1", title: "Mow my yard", category: "yard_work", town: "Lafayette", budget: 40, date_needed: jobLocalDateISO(6) }],
  helpr: { jobs_done: 3, categories: ["yard_work"], reviews: [{ rating: 5, feedback: "Great", created_at: "2026-10-01T00:00:00Z", reviewer_name: "Ann", job_category: "yard_work", response_text: null, response_at: null }] },
  wanted: [],
};
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const show = (url: string) => {
  rpc.mockImplementation(async (name: string) => (name === "public_profile_by_handle" ? { data: PAGE, error: null } : { data: null, error: null }));
  return render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={[url]}><Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
};
const selected = async () => {
  const bar = await screen.findByTestId("pp-tabs");
  const tabs = within(bar).getAllByRole("tab");
  expect(tabs.length).toBeGreaterThan(1);
  return tabs.find((t) => t.getAttribute("aria-selected") === "true")?.getAttribute("data-pp-tab");
};

afterEach(() => {
  cleanup();
  sale.has = false;
  sale.featureOn = true;
  sale.fetched = [];
});

describe("Q5-116 FTU-0228: which tab /u/<handle> opens on", () => {
  it("FTU-0228: a member with finished jobs and no moving sale opens on Work", async () => {
    show("/u/eli-b");
    await waitFor(async () => expect(await selected()).toBe("work"));
    expect(sale.fetched).toContain("seller-1");
  });

  it("FTU-0228: the moving-sale share link (?from=declutter) opens on For sale even though the member has finished jobs", async () => {
    show("/u/eli-b?from=declutter");
    expect(await selected()).toBe("sale");
  });

  it("FTU-0228: a member with a moving sale opens on For sale from an old link without ?from=declutter", async () => {
    sale.has = true;
    show("/u/eli-b");
    await waitFor(() => expect(sale.fetched).toContain("seller-1"));
    await waitFor(async () => expect(await selected()).toBe("sale"));
  });

  it("FTU-0228: useMemberHasMovingSale is null while it waits, then the answer; false for a guest or with the switch off", async () => {
    const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client()}>{children}</QueryClientProvider>;
    sale.has = true;
    const live = renderHook(() => useMemberHasMovingSale("eli-b", "viewer", false), { wrapper: wrap });
    expect(live.result.current).toBeNull();
    await waitFor(() => expect(live.result.current).toBe(true));
    // DEC-311: a guest's answer comes from the server's guest read (null while it asks, then no sale = false).
    rpc.mockResolvedValue({ data: null, error: null });
    const guest = renderHook(() => useMemberHasMovingSale("eli-b", null, false), { wrapper: wrap });
    await waitFor(() => expect(guest.result.current).toBe(false));
    sale.featureOn = false;
    expect(renderHook(() => useMemberHasMovingSale("eli-b", "viewer", false), { wrapper: wrap }).result.current).toBe(false);
  });
});

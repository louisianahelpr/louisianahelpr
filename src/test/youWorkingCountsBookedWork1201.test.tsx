/**
 * Audit 12-1 #8 (account-money, 375, walked 2026-12-01): a Helpr with 13 jobs under way read "Working · None yet" on You > Your
 * activity while Money said "In progress right now · 13 jobs". The tile counted only the Scheduled bucket, so every
 * hired job already under way (Needs you or Waiting) was missing. Working now counts every booked job that is live.
 *
 * @mutate src/components/job-card/bookedWork.ts |     return bucket === "scheduled" \|\| bucket === "needs_you" \|\| bucket === "waiting"; |     return bucket === "scheduled";
 * @mutate src/components/profile/profileLanding/YourActivity.tsx |   const counts = { ...summary.counts, working: bookedWorkCount(applied.appliedApps ?? []) }; |   const counts = { working: 0, ...summary.counts };
 */
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { appliedActivityBucket } from "@/components/job-card/activityFilters";
import { bookedWorkCount } from "@/components/job-card/bookedWork";

const applied = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: null }) }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k !== "rentals" }));
vi.mock("@/hooks/useActivityData", () => ({ useActivityData: () => ({ appliedApps: applied.value }) }));
vi.mock("@/components/profile/profileLanding/useMyShopId", () => ({ useMyShopId: () => undefined }));
vi.mock("@/pages/home/homeDashboard/useHomeSummary", () => ({
  useHomeSummary: () => ({ counts: { posted: 0, selling: 0, shopOrders: 0, buying: 0 }, countsKnown: { posted: true, working: true, selling: true, shopOrders: true, buying: true } }),
}));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS, prefs: { order: SECTIONS.map((s) => s.key), hidden: [] } }) };
});

import { YourActivity } from "@/components/profile/profileLanding/YourActivity";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
// SHO-030: YourActivity reads the cached has-a-shop answer; the shop's id comes from this stub, never the network.
const myShop = vi.hoisted(() => ({ id: "shop-1" as string | null }));
vi.mock("@/lib/shops/api", () => ({ fetchMyShopId: async () => myShop.id }));
function QC({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const FAR = "2099-01-02";
const job = (over: Partial<Job>): Job =>
  ({
    id: "j", title: "Move a couch", status: "in_progress", payment_status: "escrow", helper_id: "h",
    customer_id: "p", date_needed: FAR, start_time: null, created_at: "2098-12-01T00:00:00Z", updated_at: "2099-01-01T00:00:00Z",
    helper_confirmed_at: "2098-12-30T00:00:00Z", helper_on_the_way_at: null, helper_arrived_at: null,
    poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, helper_completed_at: null, poster_completed_at: null,
    revision_requested_at: null, is_group_job: false, ...over,
  }) as Job;
const app = (id: string, status: string, j: Partial<Job> | null): AppliedApp =>
  ({ id, job_id: id, helper_id: "h", status, created_at: "2098-12-01T00:00:00Z", job: j ? job({ id, ...j }) : null }) as unknown as AppliedApp;

const UNDER_WAY = app("a", "accepted", {});
const SUBMITTED = app("b", "accepted", { helper_arrived_at: "t", poster_confirmed_arrival_at: "t", helper_completed_at: "2099-01-02T12:00:00Z" });
const STILL_APPLIED = app("c", "pending", { status: "open", helper_id: null });
const DONE = app("d", "accepted", { status: "completed" });
const CANCELLED = app("e", "accepted", { status: "cancelled" });

afterEach(() => { cleanup(); applied.value = []; });

describe("12-1 #8: the You page's Working tile counts every booked job, under way ones included", () => {
  it("the fixtures are what they say: under way jobs are not in the Scheduled bucket", () => {
    expect(["needs_you", "waiting"]).toContain(appliedActivityBucket(UNDER_WAY));
    expect(["needs_you", "waiting"]).toContain(appliedActivityBucket(SUBMITTED));
    expect(appliedActivityBucket(STILL_APPLIED)).toBe("waiting");
  });

  it("counts hired, live jobs only: not an open application, a finished job or a cancelled one", () => {
    expect(bookedWorkCount([UNDER_WAY, SUBMITTED, STILL_APPLIED, DONE, CANCELLED])).toBe(2);
    expect(bookedWorkCount([STILL_APPLIED, DONE, CANCELLED])).toBe(0);
  });

  it("a Helpr with jobs under way reads 'Working · 2 booked', not 'None yet'", () => {
    applied.value = [UNDER_WAY, SUBMITTED, STILL_APPLIED];
    render(<QC><MemoryRouter><YourActivity /></MemoryRouter></QC>);
    const tiles = screen.getAllByRole("button").map((t) => t.textContent);
    expect(tiles).toContain("Jobs I'm doing · 2 booked");
    expect(tiles).not.toContain("Jobs I'm doing · None yet");
  });
});

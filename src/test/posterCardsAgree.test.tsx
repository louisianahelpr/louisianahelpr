/**
 * JOB-159: Browse's job sheet and the job page draw the poster from the same reads, so one person never has two ratings,
 * and both say how fast they reply (get_reply_speed) when the server has a bucket.
 *
 * @mutate src/components/dashboard/JobPosterCard.tsx | rating={stats.data?.avg ?? job.posterAvgRating} | rating={job.posterAvgRating}
 * @mutate src/components/dashboard/JobPosterCard.tsx | {memberReads && <ReplySpeedLine userId={posterId} | {false && <ReplySpeedLine userId={posterId}
 * @mutate src/components/declutter/DeclutterSellerCard.tsx | {noun !== "seller" && <ReplySpeedLine | {false && <ReplySpeedLine
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/usePaidTierBadge", () => ({ usePaidTierBadge: () => () => null }));
vi.mock("@/components/UserAvatar", () => ({ default: () => null }));

import { JobPosterCard } from "@/components/dashboard/JobPosterCard";
import { DeclutterSellerCard } from "@/components/declutter/DeclutterSellerCard";
import type { EnrichedJob } from "@/components/dashboard/types";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

const job = { id: "j-1", customer_id: "p-1", posterName: "Hallie B.", posterAvgRating: 3.2, posterReviewCount: 2 } as unknown as EnrichedJob;
let bucket: string | null;

beforeEach(() => {
  bucket = "few_hours";
  rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fn === "get_public_profile_stats") return { data: [{ user_id: "p-1", avg_rating: 4.8, review_count: 9 }], error: null };
    if (fn === "get_safe_profiles") return { data: [{ id: "x-1", user_id: "p-1", full_name: "Hallie Broussard", created_at: "2025-03-10T15:00:00Z" }], error: null };
    if (fn === "get_reply_speed") return { data: [{ user_id: "p-1", reply_bucket: bucket }], error: null };
    return { data: [], error: null };
  });
});
afterEach(async () => { await act(async () => { setLang("en"); }); });

const show = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const cards: [string, () => ReactElement][] = [
  ["the job sheet", () => <JobPosterCard job={job} repeatJobs={0} />],
  ["the job page", () => <DeclutterSellerCard sellerId="p-1" noun="poster" />],
];

describe("JOB-159: the two poster cards agree", () => {
  for (const [where, card] of cards) {
    it(`${where}: the shared rating, the join date and the reply speed`, async () => {
      const { container } = show(card());
      expect(await screen.findByText("Usually replies in a few hours")).toBeInTheDocument();
      await waitFor(() => expect(container.textContent).toContain("4.8"));
      expect(container.textContent).not.toContain("3.2");
      expect(container.textContent).toContain("Member since Mar 2025");
    });

    it(`${where}: no reply words when the server has no bucket`, async () => {
      bucket = null;
      const { container } = show(card());
      await waitFor(() => expect(container.textContent).toContain("Member since"));
      expect(container.querySelector("[data-reply-speed]")).toBeNull();
    });

    it(`${where}: the reply speed reads in Spanish`, async () => {
      await act(async () => { setLang("es"); await ensureLangLoaded(); });
      show(card());
      expect(await screen.findByText("Suele responder en unas horas")).toBeInTheDocument();
    });
  }

  it("a guest's card asks for none of it", async () => {
    show(<JobPosterCard job={job} repeatJobs={0} guest />);
    await act(async () => {});
    expect(rpc).not.toHaveBeenCalled();
    expect(screen.getByText("3.2")).toBeInTheDocument();
  });

  it("a failed rating read keeps the feed's own rating", async () => {
    rpc.mockImplementation(async () => ({ data: null, error: { code: "XX000", message: "down" } }));
    show(<JobPosterCard job={job} repeatJobs={0} />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.getByText("3.2")).toBeInTheDocument();
  });
});

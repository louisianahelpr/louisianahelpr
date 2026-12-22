/**
 * Q2043 / Q2036 (owner 2026-10-17) made every Browse card photo-first with the poster's face under it. Replaced by the
 * owner 2026-12-21 (Quiet list): a feed row is words only, so no picture, category image, face or rating is drawn; the
 * job's own page shows them. The map pin card a member taps still carries the poster's face, first name and rating.
 *
 * @mutate src/components/dashboard/JobCard.tsx |   const row = !bare; |   const row = false;
 * @mutate src/components/dashboard/JobCardPosterFace.tsx |   const rated = (reviewCount ?? 0) > 0 && (avgRating ?? 0) > 0; |   const rated = false;
 * @mutate src/components/dashboard/JobCardPosterFace.tsx | return <div data-testid="job-card-poster" aria-hidden className={JOB_CARD_FACE_ROW} />; | return null;
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import JobCard from "@/components/dashboard/JobCard";
import type { EnrichedJob } from "@/components/dashboard/types";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));

const job = (o: Record<string, unknown> = {}) =>
  ({
    id: "j1", title: "Mow the front yard", description: "x", category: "yard_work", budget: 85,
    location: "Lafayette, LA", status: "open", expires_at: null, boost_expires_at: null, boosted_at: null,
    created_at: "2026-10-01T12:00:00Z", updated_at: "2026-10-01T12:00:00Z", date_needed: null, is_urgent: false,
    urgent_fee: 0, is_group_job: false, helpers_needed: 1, customer_id: "22222222-2222-2222-2222-222222222222",
    photos: [], posterName: "Bea Thibodeaux", posterAvatarUrl: null, posterAvgRating: 4.8, posterReviewCount: 6,
    ...o,
  }) as unknown as EnrichedJob;

const draw = (j: EnrichedJob, extra: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter>
      <JobCard job={j} effectiveFee={15} currentUserId="someone-else" onApply={() => {}} onReport={() => {}} onSelect={() => {}} index={1} {...extra} />
    </MemoryRouter>,
  ).container;

describe("a Browse feed row is words only", () => {
  it("draws no photo, category image, poster face or rating, with or without photos", () => {
    for (const photos of [[], ["https://example.test/p.jpg"]]) {
      const c = draw(job({ photos }));
      expect(c.querySelector("[data-feed-row]")).not.toBeNull();
      expect(c.querySelector("img, svg, [role=img], [data-testid=job-card-poster]")).toBeNull();
      expect(c.textContent).not.toMatch(/Bea|4\.8|Yard work/);
      expect(c.textContent).toContain("Mow the front yard");
    }
  });
});

describe("the map pin card carries the poster", () => {
  const pin = (o: Record<string, unknown> = {}) => draw(job(o), { bare: true });

  it("the poster's face, first name and rating are on the card", () => {
    const face = pin().querySelector("[data-testid=job-card-poster]");
    expect(face?.textContent).toContain("Bea");
    expect(face?.textContent).not.toContain("Thibodeaux");
    expect(face?.textContent).toContain("4.8");
  });

  // V-105/V-106 (visual audit 12-03): one review and fifty looked the same.
  it("the rating shows how many reviews it is from", () => {
    const face = pin({ posterReviewCount: 12 }).querySelector("[data-testid=job-card-poster]");
    expect(face?.querySelector("[data-poster-review-count]")?.textContent).toBe("(12)");
    expect(face?.querySelector("[role=img]")?.getAttribute("aria-label")).toBe("rated 4.8 from 12 reviews");
    const one = pin({ posterReviewCount: 1 }).querySelector("[data-testid=job-card-poster] [role=img]");
    expect(one?.getAttribute("aria-label")).toBe("rated 4.8 from 1 review");
  });

  it("no rating without reviews; the row keeps its place with no name", () => {
    expect(pin({ posterReviewCount: 0 }).querySelector("[data-testid=job-card-poster]")?.textContent).not.toContain("4.8");
    const empty = pin({ posterName: "a neighbor" }).querySelector("[data-testid=job-card-poster]");
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toBe("");
    expect(empty?.className).toContain("h-5");
  });
});

/**
 * JOB-403: the review reply editor on your own profile uses the shared Button (not hand-made pills), says the reply
 * is public with a character count, and the opener reads "Reply publicly".
 * @mutate src/pages/user/ReviewsSection.tsx | Reply publicly | Reply
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { ReviewsSection } from "@/pages/user/ReviewsSection";
import type { ProfileReview } from "@/pages/user/types";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
afterEach(cleanup);

const review: ProfileReview = {
  id: "rev-1", rating: 5, feedback: "Great", created_at: "2026-09-07T12:00:00.000Z", reviewerName: "Audit W.",
  jobTitle: "Cleaning", jobCategory: "cleaning", response_text: null, response_at: null,
};

function renderSection(responding: boolean) {
  const noop = () => {};
  return render(
    <ReviewsSection
      reviews={[review]} isOwnProfile profileFullName="Hallie H." reviewCategoryFilter={null} reviewRatingFilter="all"
      reviewVisibleCount={5} onSetReviewCategoryFilter={noop} onSetReviewRatingFilter={noop}
      onSetReviewVisibleCount={noop} onResetVisibleCount={noop} respondingToReview={responding ? "rev-1" : null}
      responseText="Thanks!" onSetResponseText={noop} onStartResponding={noop} onCancelResponding={noop}
      onSaveResponse={noop} savingResponse={false} reviewsHasMore={false} reviewsTotalCount={1} trueReviewCount={1}
      canReadReviewText loadMoreReviews={noop} loadingMoreReviews={false}
    />,
  );
}

describe("review reply editor (JOB-403)", () => {
  it("opener says Reply publicly", () => {
    renderSection(false);
    expect(screen.getByRole("button", { name: "Reply publicly" })).toBeTruthy();
  });
  it("says the reply is public and counts characters", () => {
    renderSection(true);
    expect(screen.getByTestId("review-reply-note").textContent).toBe("Your reply is public. 7/500");
    expect(screen.getByRole("button", { name: "Post reply" })).toBeTruthy();
  });
  it("uses the shared Button, no inline bark background", () => {
    const src = readFileSync("src/pages/user/ReviewsSection.tsx", "utf8");
    expect(src).not.toMatch(/backgroundColor: "hsl\(var\(--bark\)\)"/);
  });
});

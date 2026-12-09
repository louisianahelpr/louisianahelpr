/**
 * Fix queue 12-03, packet Q3-06, review 3.
 *
 * FTU-0418: "How reviews work" lived only in the empty state, so the explanation was gone once a member had one
 *   review. It is now one component (reviewsTab/HowReviewsWork.tsx) shown in the empty state AND under the rating
 *   summary when reviews exist.
 *
 * @mutate src/components/profile/ReviewsTab.tsx | {reviewCount > 0 && avgRating != null && !loading && (\n        <div className="flex justify-center | {false && (\n        <div className="flex justify-center
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ReviewsTab } from "@/components/profile/ReviewsTab";

vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null })); // Its top bar's Help needs the app's providers.
vi.mock("@/components/profile/reviewsTab/reviewsAboutYou", async (orig) => ({
  ...(await orig<object>()),
  useDeclutterReviewsAboutYou: () => ({ data: [], isLoading: false }),
  useShopReviewsAboutYou: () => ({ data: [], isLoading: false }),
}));

afterEach(cleanup);

describe("Q3-06 review 3: How reviews work stays once a member has reviews (FTU-0418)", () => {
  it("with one review, the How reviews work button shows under the rating and opens the same explanation", async () => {
    render(
      <MemoryRouter>
        <ReviewsTab
          reviews={[
            {
              rating: 5,
              feedback: "Great work.",
              created_at: "2026-09-07T12:00:00.000Z",
              reviewerName: "Hallie H.",
              jobTitle: "Rake the front yard",
              side: "helpr",
            },
          ]}
          loading={false}
          avgRating={5}
          reviewCount={1}
          onBack={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Great work\./)).toBeTruthy();
    const how = screen.getByRole("button", { name: "How reviews work" });
    expect(how.closest("[data-reviews-how-with-reviews]")).not.toBeNull();
    fireEvent.click(how);
    expect(await screen.findByText("After every job, both sides can leave one overall rating.")).toBeTruthy();
    expect(screen.getByText("Reviews stay private until you've both reviewed, or for 14 days. Then they show here and on your profile.")).toBeTruthy();
  });

  it("with no reviews, the empty state still has exactly one How reviews work button", () => {
    render(<MemoryRouter><ReviewsTab reviews={[]} loading={false} avgRating={0} reviewCount={0} onBack={() => {}} /></MemoryRouter>);
    expect(screen.getAllByRole("button", { name: "How reviews work" })).toHaveLength(1);
    expect(document.querySelector("[data-reviews-how-with-reviews]")).toBeNull();
  });
});

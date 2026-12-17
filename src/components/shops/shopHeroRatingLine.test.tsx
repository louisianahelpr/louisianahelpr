/**
 * SHO-434: with 1-2 reviews the rating line read "Not rated yet (2 reviews)" right above two starred reviews, and the
 * hero hid it while the browse card showed it. The line now says how many reviews so far and when the star average
 * shows, and the hero shows it from the first review as a link down to the reviews.
 *
 * @mutate src/components/shops/ShopProfile.tsx |           {(props.reviewCount ?? 0) > 0 ? ( |           {(props.reviewCount ?? 0) > 0 && props.rating != null ? (
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { ShopHero } from "./ShopProfile";

const hero = (over: { rating?: number | null; reviewCount?: number }) =>
  render(
    <MemoryRouter>
      <ShopHero name="Bayou Cakes" categoryLabel="Bakery" areaLabel="Mid City" storefront={false} photos={[]} badges={null} hours={[]} {...over} />
    </MemoryRouter>,
  );

describe("SHO-434: the rating line agrees with the reviews below it", () => {
  it("2 reviews, no average yet: the hero says '2 reviews so far' and links to the reviews", () => {
    hero({ rating: null, reviewCount: 2 });
    const link = screen.getByTestId("shop-hero-rating");
    expect(link.getAttribute("href")).toBe("#shop-reviews");
    expect(link.textContent).toBe("2 reviews so far · the star average shows at 3");
    expect(document.body.textContent).not.toMatch(/Not rated yet/);
  });

  it("1 review: singular wording", () => {
    hero({ rating: null, reviewCount: 1 });
    expect(screen.getByTestId("shop-hero-rating").textContent).toBe("1 review so far · the star average shows at 3");
  });

  it("3+ reviews: the star average, still a link to the reviews", () => {
    hero({ rating: 4.5, reviewCount: 3 });
    const link = screen.getByTestId("shop-hero-rating");
    expect(link.getAttribute("href")).toBe("#shop-reviews");
    expect(link.textContent).toContain("4.5");
  });

  it("no reviews: no rating line in the hero", () => {
    hero({ rating: null, reviewCount: 0 });
    expect(screen.queryByTestId("shop-hero-rating")).toBeNull();
  });
});

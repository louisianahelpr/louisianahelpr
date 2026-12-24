// @mutate src/pages/user/RatingBreakdown.tsx | count: counts ? counts[star as 1 \| 2 \| 3 \| 4 \| 5] : reviews | count: reviews
/** JOB-397: the rating breakdown counts every counted review (the server's histogram), not the first page of 20. */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { RatingBreakdown } from "@/pages/user/RatingBreakdown";
import { starCountsFrom } from "@/pages/user/useUserProfileData";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import type { ProfileReview } from "@/pages/user/types";

const page = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, rating: 5 }) as unknown as ProfileReview);
const counts = (el: HTMLElement) => [...el.querySelectorAll("span.tabular-nums.w-4")].map((s) => Number(s.textContent));

describe("JOB-397: rating breakdown", () => {
  it("with the server's histogram, the bars add up to every review (35), not the 20 loaded", () => {
    const { container } = render(<RatingBreakdown reviews={page} counts={{ 5: 25, 4: 6, 3: 2, 2: 1, 1: 1 }} />);
    const c = counts(container);
    expect(c).toEqual([25, 6, 2, 1, 1]);
    expect(c.reduce((a, b) => a + b, 0)).toBe(35);
  });
  it("without one (an older server), it falls back to the loaded page", () => {
    const { container } = render(<RatingBreakdown reviews={page} />);
    expect(counts(container)).toEqual([20, 0, 0, 0, 0]);
  });
  it("reads the histogram only when all five counts came back", () => {
    expect(starCountsFrom({ star_5_count: 3, star_4_count: 1, star_3_count: 0, star_2_count: 0, star_1_count: 0 })).toEqual({ 5: 3, 4: 1, 3: 0, 2: 0, 1: 0 });
    expect(starCountsFrom({ review_count: 4 })).toBeNull();
  });
  it("the server counts the histogram over the rows review_count counts", () => {
    const def = effectiveDefs("supabase/migrations").get("get_public_profile_stats");
    expect(def?.file).toMatch(/^20261217110740_/);
    const body = blankSqlComments(def?.stmt ?? "");
    for (const n of [5, 4, 3, 2, 1]) expect(body).toContain(`COUNT(v.rating) FILTER (WHERE round(v.rating) = ${n})::integer AS star_${n}_count`);
    expect(body).toContain("ra.star_5_count, ra.star_4_count, ra.star_3_count, ra.star_2_count, ra.star_1_count");
  });
});

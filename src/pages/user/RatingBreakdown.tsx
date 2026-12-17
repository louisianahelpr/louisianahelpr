import { Star } from "lucide-react";
import type { ProfileReview } from "./types";
import type { StarCounts } from "./useUserProfileData";

type Props = {
  reviews: ProfileReview[];
  /** JOB-397: the server's histogram over every counted review (get_public_profile_stats). Wins over `reviews`, which
   *  is only the first loaded page (20), so the bars add up to the review count the header shows. */
  counts?: StarCounts | null;
};

export const RatingBreakdown = ({ reviews, counts }: Props) => {
  const buckets = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: counts ? counts[star as 1 | 2 | 3 | 4 | 5] : reviews.filter((r) => Math.round(r.rating) === star).length,
  }));
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  if (total < 3) return null;

  // Sub-rating breakdown (Punctuality/Quality/Communication) removed (owner,
  // 2026-08-30: one overall rating only). Only the overall star distribution
  // renders below now.

  return (
    <div className="rounded-2xl liquid-glass p-card space-y-3">
      {/* Distribution chart */}
      <p
        className="text-ds-10 uppercase tracking-wide font-semibold"
        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
      >
        Rating breakdown
      </p>
      <div className="space-y-1.5">
        {buckets.map(({ star, count }) => (
          <div key={star} className="flex items-center gap-2">
            <span
              className="text-ds-11 font-semibold tabular-nums w-5 shrink-0 text-right"
              style={{ color: "hsl(var(--ink-deep))" }}
            >
              {star}
            </span>
            <Star
              className="w-2.5 h-2.5 shrink-0"
              style={{ color: "hsl(var(--bark))", fill: "hsl(var(--bark))" }}
            />
            {/* Track + fill */}
            <div
              className="relative flex-1 h-2 rounded-full overflow-hidden"
              style={{ background: "hsl(var(--bark) / 0.10)" }}
            >
              <div
                className="absolute inset-y-0 left-0 rounded-full transition-all"
                style={{
                  width: total > 0 ? `${(count / total) * 100}%` : "0%",
                  background: "hsl(var(--bark))",
                }}
              />
            </div>
            <span
              className="text-ds-11 tabular-nums w-4 shrink-0 text-right"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              {count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

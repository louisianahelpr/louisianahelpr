import { Star } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import { STAR_ON } from "@/lib/starColor";

const JOB_CARD_FACE_ROW = "mt-1 flex h-5 items-center gap-1.5 min-w-0 text-ds-11 text-muted-foreground";

/**
 * The poster's face on the card: photo (or initials on a colour circle),
 * first name and their rating when they have one. Hidden when the feed has no
 * real name for the poster (guest reads, a deleted account).
 */
export function JobCardPosterFace({
  posterId,
  name,
  avatarUrl,
  avgRating,
  reviewCount,
}: {
  posterId: string | null | undefined;
  name: string | null | undefined;
  avatarUrl: string | null | undefined;
  avgRating: number | null | undefined;
  reviewCount: number | null | undefined;
}) {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  // The row always holds its 20px, named or not, so every card is the same height.
  if (!first || name === "a neighbor") return <div data-testid="job-card-poster" aria-hidden className={JOB_CARD_FACE_ROW} />;
  const rated = (reviewCount ?? 0) > 0 && (avgRating ?? 0) > 0;
  return (
    <div data-testid="job-card-poster" className={JOB_CARD_FACE_ROW}>
      <UserAvatar userId={posterId} src={avatarUrl} name={name} pixelSize={40} className="h-5 w-5 shrink-0" />
      <span className="truncate font-sans font-medium text-foreground/80">{first}</span>
      {rated && (
        <span role="img" className="inline-flex shrink-0 items-center gap-0.5" aria-label={`rated ${(avgRating ?? 0).toFixed(1)} from ${reviewCount} review${reviewCount === 1 ? "" : "s"}`}>
          <Star aria-hidden className="w-2.5 h-2.5 shrink-0" style={{ color: STAR_ON, fill: STAR_ON }} />
          <span className="font-sans">{(avgRating ?? 0).toFixed(1)}</span>
          {/* V-105/V-106 (visual audit 12-03): "5.0" from 1 review and from 50 looked the same; the count shows beside it. */}
          <span data-poster-review-count="" className="font-sans text-muted-foreground">({reviewCount})</span>
        </span>
      )}
    </div>
  );
}

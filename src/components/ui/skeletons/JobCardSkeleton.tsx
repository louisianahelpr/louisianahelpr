import { Skeleton } from "@/components/ui/skeleton";
import { JOB_CARD_ROW_FRAME, JOB_CARD_TITLE_ROW, JOB_ROW_BODY, JOB_ROW_META } from "@/components/job/cardGeometry";

/** A zero-width character: gives a bone row the real text's line box without showing anything. */
const ZW = "\u200b";

/**
 * JobCardSkeleton: the placeholder for the feed's quiet row (`src/components/dashboard/JobQuietRow.tsx`): one title
 * bar, one price bar, one grey line. It imports the row's own geometry, and each bone sits in an invisible line box of
 * the real text's class, so the reservation is the row's real height at every text size and the list never jumps.
 */
export function JobCardSkeleton() {
  return (
    <div data-feed-row-skeleton="" className={JOB_CARD_ROW_FRAME} aria-hidden>
      <div className={JOB_ROW_BODY}>
        <div className={JOB_CARD_TITLE_ROW}>
          {/* No font-display: in index.html's /jobs shell it would inline the unused Bodoni faces past the block's byte
              cap (inline-shell-css.mjs). */}
          <span className="text-headline-card flex-1 min-w-0 font-bold leading-snug flex items-center">
            <span className="invisible w-0">{ZW}</span>
            <Skeleton className="h-4 w-[70%] rounded" style={{ background: "hsl(var(--olivewood) / 0.14)" }} />
          </span>
          {/* An invisible figure at the price's own size, so the bone is as tall as the price (Q169). */}
          <span className="relative inline-flex shrink-0 self-start rounded" style={{ background: "hsl(var(--olivewood) / 0.12)" }}>
            <span className="invisible font-sans leading-none tabular-nums text-ds-16">$000</span>
          </span>
        </div>
        <div className={`${JOB_ROW_META} flex items-center`}>
          <span className="invisible w-0">{ZW}</span>
          <Skeleton className="h-3 w-52 max-w-[80%] rounded" style={{ background: "hsl(var(--olivewood) / 0.10)" }} />
        </div>
      </div>
    </div>
  );
}

/** The "Picked for you" row is the same row with one more word in its grey line, so it is the same skeleton. */
export function RecommendedJobCardSkeleton() {
  return <JobCardSkeleton />;
}

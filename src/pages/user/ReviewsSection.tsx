import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ReviewFilterChip } from "@/components/ui/ReviewFilterChip";
import { formatName } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Star, ChevronDown } from "lucide-react";
import { getCategoryIcon } from "@/lib/categoryIcons";
import { formatShortDate, formatCategory } from "@/lib/format";
import type { ProfileReview } from "./types";
import ReportDialog from "@/components/ReportDialog";
import { ErrorState } from "@/components/ui/ErrorState";
// The ONE review-card design. See `src/components/profile/reviewCard.tsx` —
// the chip and the star row are shared with PublicReviewWall rather than drawn
// twice, which is the drift the owner caught on 2026-09-19.
import {
  ReviewCategoryChip,
  ReviewStars,
  ReviewTagChips,
  splitReviewTags,
} from "@/components/profile/reviewCard";
import { Textarea } from "@/components/ui/textarea";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";

type RatingFilter = "all" | "5" | "4" | "low";

type Props = {
  reviews: ProfileReview[];
  isOwnProfile: boolean;
  profileFullName: string | null;
  reviewCategoryFilter: string | null;
  reviewRatingFilter: RatingFilter;
  reviewVisibleCount: number;
  onSetReviewCategoryFilter: (value: string | null) => void;
  onSetReviewRatingFilter: (value: RatingFilter) => void;
  onSetReviewVisibleCount: (updater: (n: number) => number) => void;
  onResetVisibleCount: (value: number) => void;
  respondingToReview: string | null;
  responseText: string;
  onSetResponseText: (value: string) => void;
  onStartResponding: (reviewId: string, initial: string) => void;
  onCancelResponding: () => void;
  onSaveResponse: (reviewId: string) => void;
  savingResponse: boolean;
  reviewsHasMore: boolean;
  /** How many reviews this viewer can LOAD — the pagination denominator. */
  reviewsTotalCount: number;
  /**
   * How many reviews EXIST. Not the same number: review prose is granted to
   * signed-in members only (the `reviews` SELECT policy has always been
   * `TO authenticated`), so a signed-out visitor is told the true count by
   * `get_public_profile_stats` and can load none of the text.
   */
  trueReviewCount: number;
  /**
   * FALSE only for a viewer with no session. Without it this panel printed
   * "No reviews yet" over a profile with five — a flat untruth, and precisely
   * the failure mode this whole change exists to end.
   */
  canReadReviewText: boolean;
  /** The server's review list did not answer (lead 11-05): the shared error state with Try again, never an empty or
   *  unfiltered list. */
  reviewsLoadFailed?: boolean;
  onRetryReviews?: () => void;
  loadMoreReviews: () => void;
  loadingMoreReviews: boolean;
  /** DEC-491 (fix queue 12-03 Q1-07): this member's Declutter reviews. The rating tile counts them, this list holds job
   *  reviews only, so an empty list over Declutter reviews points to them instead of saying "No reviews yet". */
  declutterReviews?: number;
  onSeeDeclutterReviews?: () => void;
};

export const ReviewsSection = ({
  reviews,
  isOwnProfile,
  profileFullName,
  reviewCategoryFilter,
  reviewRatingFilter,
  reviewVisibleCount,
  onSetReviewCategoryFilter,
  onSetReviewRatingFilter,
  onSetReviewVisibleCount,
  onResetVisibleCount,
  respondingToReview,
  responseText,
  onSetResponseText,
  onStartResponding,
  onCancelResponding,
  onSaveResponse,
  savingResponse,
  reviewsHasMore,
  reviewsTotalCount,
  trueReviewCount,
  canReadReviewText,
  reviewsLoadFailed = false,
  onRetryReviews,
  loadMoreReviews,
  loadingMoreReviews,
  declutterReviews: declutterReviewCount = 0,
  onSeeDeclutterReviews,
}: Props) => {
  useLanguage();
  // Which review the report dialog is open for (null = closed).
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const PAGE_SIZE = 5;
  // Distinct categories that appear in this helper's reviews,
  // computed once per render. Sorted alphabetically with a
  // stable "other" bucket for nulls. Drives the filter chips.
  const distinctCategories = Array.from(
    new Set(reviews.map((r) => r.jobCategory).filter((c): c is string => !!c)),
  ).sort();
  const matchesRatingBucket = (rating: number) => {
    if (reviewRatingFilter === "all") return true;
    if (reviewRatingFilter === "5") return rating === 5;
    if (reviewRatingFilter === "4") return rating === 4;
    // "low" bucket = ≤3 — pulls all critical reviews together so
    // a viewer can audit the negatives in one tap.
    return rating <= 3;
  };
  const filteredReviews = reviews.filter((r) => {
    if (reviewCategoryFilter && r.jobCategory !== reviewCategoryFilter) return false;
    if (!matchesRatingBucket(r.rating)) return false;
    return true;
  });
  const hasActiveFilter = reviewCategoryFilter !== null || reviewRatingFilter !== "all";
  const visible = filteredReviews.slice(0, reviewVisibleCount);

  // ONE pagination control, two sources. There used to be two stacked
  // buttons here — a client-side "Show 5 more (5 of 12)" sitting directly on
  // top of a server-side "Load more reviews", different visual weight,
  // unrelated counts. Now a single button reveals reviews already held in
  // memory first, and only reaches for the next server page once those run
  // out.
  const hasLocalMore = filteredReviews.length > visible.length;
  // Server pages are only offered on the unfiltered list: the filter runs
  // against rows already in memory, so a fetched page whose rows may not
  // match would make the "(x of y)" count lie.
  const hasServerMore = !hasActiveFilter && reviewsHasMore;
  const canShowMore = hasLocalMore || hasServerMore;
  // Denominator: unfiltered, the honest total is the server's count, not
  // however many rows happen to be loaded right now.
  const knownTotal = hasActiveFilter
    ? filteredReviews.length
    : Math.max(filteredReviews.length, reviewsTotalCount);
  // How many rows the next tap actually reveals. A server fetch returns a
  // full page, so PAGE_SIZE is the honest promise there too.
  const nextRevealCount = hasLocalMore
    ? Math.min(PAGE_SIZE, filteredReviews.length - visible.length)
    : PAGE_SIZE;
  const handleShowMore = () => {
    // Always widen the window — after a server fetch appends rows, the
    // slice above would otherwise still cap at the old count and the newly
    // fetched reviews would stay invisible until a second tap.
    onSetReviewVisibleCount((n) => n + PAGE_SIZE);
    if (!hasLocalMore) loadMoreReviews();
  };

  return (
    <div className="space-y-2 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-200">
      {/* Filter row — only render when there's something to filter
          (at least one category beyond "other" OR more than one
          distinct rating). Avoids cluttering a 1-review profile. */}
      {reviews.length > 1 && (distinctCategories.length > 0 || new Set(reviews.map((r) => r.rating)).size > 1) && (
        // p-3, not the convention's p-5: this is a dense chip toolbar, not a
        // content card — p-5 gives it more presence than the reviews it
        // filters. Radius/material match the sibling cards.
        <div className="rounded-2xl liquid-glass p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ds-10 uppercase tracking-wide text-muted-foreground font-semibold">Filter</span>
            {hasActiveFilter && (
              <InlineTextButton
                onClick={() => {
                  onSetReviewCategoryFilter(null);
                  onSetReviewRatingFilter("all");
                  onResetVisibleCount(PAGE_SIZE);
                }}
                className="text-ds-11 underline text-muted-foreground hover:text-foreground"
              >
                Clear
              </InlineTextButton>
            )}
          </div>
          {distinctCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {distinctCategories.map((cat) => {
                const Icon = getCategoryIcon(cat);
                const active = reviewCategoryFilter === cat;
                return (
                  <ReviewFilterChip
                    pressed={active}
                    key={cat}
                    onClick={() => {
                      onSetReviewCategoryFilter(active ? null : cat);
                      onResetVisibleCount(PAGE_SIZE);
                    }}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{formatCategory(cat)}</span>
                  </ReviewFilterChip>
                );
              })}
            </div>
          )}
          {/* Star-bucket chips (#3): All / 5 / 4 / ≤3. Buckets
              hide themselves when no review matches — a profile
              with only 5★ reviews won't surface an empty "4★" tab. */}
          <div className="flex flex-wrap gap-1.5">
            {([
              // Q321: "All" is how many reviews EXIST (the header's number), not
              // how many of them this page has loaded so far (20 per page).
              { key: "all" as const, label: "All", count: Math.max(trueReviewCount, reviews.length), stars: 0 },
              { key: "5" as const, label: "", count: reviews.filter((r) => r.rating === 5).length, stars: 5 },
              { key: "4" as const, label: "", count: reviews.filter((r) => r.rating === 4).length, stars: 4 },
              { key: "low" as const, label: "≤3", count: reviews.filter((r) => r.rating <= 3).length, stars: 3 },
            ]).map((bucket) => {
              if (bucket.key !== "all" && bucket.count === 0) return null;
              const active = reviewRatingFilter === bucket.key;
              return (
                <ReviewFilterChip
                  pressed={active}
                  key={bucket.key}
                  onClick={() => {
                    onSetReviewRatingFilter(bucket.key);
                    onResetVisibleCount(PAGE_SIZE);
                  }}
                  className="tabular-nums"
                >
                  {bucket.key === "all" ? (
                    <span>{bucket.label}</span>
                  ) : (
                    <>
                      {bucket.key === "low" && <span>{bucket.label}</span>}
                      <Star className="w-3 h-3 fill-current" />
                      {bucket.key !== "low" && <span>{bucket.stars}</span>}
                    </>
                  )}
                  <span className="opacity-70">({bucket.count})</span>
                </ReviewFilterChip>
              );
            })}
          </div>
        </div>
      )}
      {reviewsLoadFailed ? (
        <ErrorState variant="inline" title="Couldn't load reviews" onRetry={onRetryReviews} />
      ) : filteredReviews.length > 0 ? (
        <>
          {visible.map((r) => {
            const { prose, tags } = splitReviewTags(r.feedback);
            return (
            // Keyed by review id, never array index: the category/star
            // filters reorder and re-slice this list, and an index key let
            // the inline response editor stay mounted on the wrong card.
            <div key={r.id} className="rounded-2xl liquid-glass p-card space-y-2" data-testid="profile-review-card">
              {/* TOP-DOWN, in the order the owner asked for (2026-09-19,
                  reading /user/:id): the person's NAME, then the stars with
                  the category CHIP, then their one-tap words, then the review
                  itself, then the date — with the report control tucked up
                  beside the name where it is reachable but not competing.

                  What this replaced, cramped into two lines: stars, then the
                  name beside them at the same weight, then a separate
                  `For: {jobTitle}` in plain muted text. That last line was the
                  category all along — `useUserProfileData` sets
                  `jobTitle = formatCategory(job_category)` on the RPC path, so
                  the screen was printing a chip's worth of data as prose while
                  a sibling component already had the chip. */}
              <div className="flex items-start justify-between gap-2">
                <span className="text-ds-13 font-semibold text-foreground min-w-0 break-words">
                  {r.reviewerName}
                </span>
                {/* Report a review — user-generated content must be
                    reportable (App Store guideline 1.2). The only
                    `reportedType="review"` caller in the codebase lived in
                    ReviewList.tsx, which is never mounted anywhere, so the
                    admin review-takedown queue could never receive anything.
                    Placed per-review so the report names which one. */}
                {/* Owner 11-01: a ⋯ that holds ONE action is not a menu: the action is its own visible text button. */}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  aria-label="Report this review"
                  data-review-report=""
                  onClick={() => setReportingReviewId(r.id)}
                  className="h-auto shrink-0 px-0 text-ds-13 font-semibold text-muted-foreground"
                >
                  Report
                </Button>
              </div>
              {/* Stars and the category chip on one line. `flex-wrap` rather
                  than a nowrap row: at 320 a long category ("Furniture
                  assembly") beside five stars has nowhere to go, and a chip
                  that overflows the card is worse than a chip on its own
                  line. */}
              <div className="flex items-center flex-wrap gap-2">
                <ReviewStars rating={r.rating} />
                <ReviewCategoryChip category={r.jobCategory} />
              </div>
              {/* The highlight — the reviewer's OWN one-tap words, lifted back
                  out of the comment they were comma-jammed into. See
                  `splitReviewTags`; nothing is summarised or invented. */}
              <ReviewTagChips tags={tags} />
              {prose && <p className="text-ds-13 text-foreground leading-relaxed">{prose}</p>}
              {/* Date last and quiet — "out of the way" (owner). It used to
                  sit top-right competing with the name. */}
              <p className="text-muted-foreground text-ds-11">{formatShortDate(r.created_at)}</p>
              {/* Existing public response — visible to everyone */}
              {r.response_text && (
                <div className="mt-3 pt-3 border-t border-[hsl(var(--bark)/0.10)]">
                  <p
                    className="text-ds-11 font-semibold uppercase tracking-[0.06em] mb-1.5"
                    style={{ color: "hsl(var(--olivewood)/0.8)" }}
                  >
                    Response from {formatName(profileFullName, "the Helpr")}
                  </p>
                  <p
                    className="text-ds-13 font-sans leading-relaxed"
                    style={{ color: "hsl(var(--olivewood)/0.80)" }}
                  >
                    {r.response_text}
                  </p>
                </div>
              )}
              {/* Add/Edit response — own profile only */}
              {isOwnProfile && !r.response_text && (
                <InlineTextButton
                  className="mt-2 text-ds-11 font-sans font-semibold underline underline-offset-2"
                  style={{ color: "hsl(var(--bark))" }}
                  onClick={() => {
                    onStartResponding(r.id, "");
                  }}
                >
                  Add response
                </InlineTextButton>
              )}
              {isOwnProfile && r.response_text && (
                <InlineTextButton
                  className="mt-2 text-ds-11 font-sans font-semibold underline underline-offset-2"
                  style={{ color: "hsl(var(--olivewood)/0.8)" }}
                  onClick={() => {
                    onStartResponding(r.id, r.response_text ?? "");
                  }}
                >
                  Edit response
                </InlineTextButton>
              )}
              {/* Inline response editor */}
              {isOwnProfile && respondingToReview === r.id && (
                <div className="mt-3 space-y-2">
                  <Textarea
                    value={responseText}
                    onChange={(e) => onSetResponseText(e.target.value)}
                    aria-label="Write a public response"
                    maxLength={500}
                    rows={3}
                    className="w-full rounded-ds-md border border-[hsl(var(--bark)/0.20)] bg-background/60 px-3 py-2 text-ds-13 font-sans resize-none focus:outline-none focus:ring-1 focus:ring-[hsl(var(--bark)/0.40)]"
                    style={{ color: "hsl(var(--ink-deep))" }}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveResponse(r.id)}
                      // Empty draft = nothing to save. Disabled outright so
                      // the button can't be tapped into a dead end (the save
                      // handler also guards, but that's a toast, not an
                      // affordance).
                      disabled={savingResponse || responseText.trim().length === 0}
                      className="btn-press px-4 py-1.5 rounded-full text-ds-12 font-semibold text-white disabled:opacity-50"
                      style={{ backgroundColor: "hsl(var(--bark))" }}
                    >
                      {savingResponse ? "Saving…" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={onCancelResponding}
                      className="btn-press px-4 py-1.5 rounded-ds-md text-ds-12 font-semibold"
                      style={{ color: "hsl(var(--olivewood)/0.8)" }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
            );
          })}
          {canShowMore && (
            // p-3 rather than the card convention's p-5: a full-width
            // pagination control, sized as a button, not a content card.
            <button
              onClick={handleShowMore}
              disabled={loadingMoreReviews}
              className="w-full rounded-2xl liquid-glass p-3 text-ds-13 font-medium text-foreground hover:bg-muted/30 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {loadingMoreReviews ? (
                <span>Loading…</span>
              ) : (
                <>
                  <ChevronDown className="w-4 h-4" />
                  Show {nextRevealCount} more
                  <span className="text-muted-foreground">({visible.length} of {knownTotal})</span>
                </>
              )}
            </button>
          )}
        </>
      ) : (
        // p-6 over the convention's p-5: an icon-over-caption empty state
        // wants the extra breathing room, matching the other empty cards.
        <div className="rounded-2xl liquid-glass p-6 text-center">
          <Star className="w-5 h-5 text-muted-foreground/30 mx-auto mb-2" />
          {!hasActiveFilter && canReadReviewText && declutterReviewCount > 0 ? (
            /* DEC-491: no job reviews, but Declutter reviews exist further on this page. Never "No reviews yet". */
            <div className="space-y-1" data-reviews-declutter-pointer="">
              <p className="text-ds-11 text-muted-foreground">{t("dsl.prof.noJobReviews")}</p>
              {onSeeDeclutterReviews && (
                <InlineTextButton className="text-ds-13 font-semibold underline" onClick={onSeeDeclutterReviews}>
                  {t("dsl.prof.seeDeclutter", { n: declutterReviewCount })}
                </InlineTextButton>
              )}
            </div>
          ) : (
            <p className="text-ds-11 text-muted-foreground">
              {hasActiveFilter
                ? "No reviews match this filter"
                : /* THE DISTINCTION THAT MATTERS. An empty list means one of two
                     completely different things, and saying the wrong one is a
                     trust claim made without knowing it is true. Reviews EXIST
                     but their prose is members-only → say that. Nothing exists →
                     say that. Never print "No reviews yet" over five reviews. */
                  !canReadReviewText && trueReviewCount > 0
                ? `Sign in to read ${trueReviewCount === 1 ? "the review" : `all ${trueReviewCount} reviews`}`
                : "No reviews yet"}
            </p>
          )}
        </div>
      )}

      {/* One dialog for the whole list, keyed by which review is being
          reported — mounting one per card would put N dialogs in the tree. */}
      <ReportDialog
        open={reportingReviewId !== null}
        onClose={() => setReportingReviewId(null)}
        reportedType="review"
        reportedId={reportingReviewId ?? ""}
      />
    </div>
  );
};

import { ListRow } from "@/components/ui/ListRow";
import { useState, useMemo, type ReactNode } from "react";
import { Star, Info, ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarClock } from "lucide-react";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
/* Board 179: each review's row is AboutYouRowCard (reviewsTab/reviewsAboutYou.tsx), which draws
   its stars with the SHARED ReviewStars from reviewCard.tsx (reviewCardOneDesign.test.tsx). */
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { Link } from "react-router-dom";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { TAB_TITLES } from "@/pages/profile/types";
import { STAR_ON } from "@/lib/starColor";
import {
  AboutYouChips,
  AboutYouRowCard,
  aboutYouRows,
  useDeclutterReviewsAboutYou,
  useShopReviewsAboutYou,
  type AboutYouFilter,
} from "@/components/profile/reviewsTab/reviewsAboutYou";

interface Review {
  /** JOB-375: Report and Reply need the review's id; the reply shows when there is one. */
  id?: string;
  responseText?: string | null;
  rating: number;
  feedback: string | null;
  created_at: string;
  reviewerName: string;
  jobTitle: string;
  side: "helpr" | "poster" | null;
}

interface ReviewsTabProps {
  reviews: Review[];
  loading: boolean;
  avgRating: number | null;
  reviewCount: number;
  onBack: () => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  /** FTU-0590 / FTU-1393 (Q3-03): a failed load's error, drawn under the title in place of the list or "No reviews yet". */
  sectionError?: ReactNode;
}

type SortKey = "newest" | "highest" | "lowest";

const sortOptions: { value: SortKey; label: string; icon: typeof Star }[] = [
  { value: "newest", label: "Newest", icon: CalendarClock },
  { value: "highest", label: "Highest first", icon: ArrowDownWideNarrow },
  { value: "lowest", label: "Lowest first", icon: ArrowUpNarrowWide },
];

export function ReviewsTab({ reviews, loading: jobsLoading, avgRating, reviewCount, onBack, onLoadMore, hasMore, loadingMore, sectionError }: ReviewsTabProps) {
  useLanguage(); // Area 04 #3 (11-18): redraw in the reader's language
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [filter, setFilter] = useState<AboutYouFilter>("all");
  // Board 179: Declutter reviews join the job reviews in ONE list. One loading gate for both
  // reads, so the list never arrives in two waves; a failed Declutter read shows the job reviews.
  const declutterQuery = useDeclutterReviewsAboutYou();
  // SHO-415: a shop's review of the member as a buyer joins the same list, under the same loading gate.
  const shopQuery = useShopReviewsAboutYou();
  const loading = jobsLoading || declutterQuery.isLoading || shopQuery.isLoading;
  const allRows = useMemo(
    () => aboutYouRows(reviews, declutterQuery.data ?? [], shopQuery.data ?? []),
    [reviews, declutterQuery.data, shopQuery.data],
  );
  // One overall rating only (owner, 2026-08-30 for display, 2026-09-07 for
  // collection). The punctuality / quality / communication columns are gone.

  // Sort lives in the tab (not the parent) so flipping order is instant
  // without a re-fetch. Default newest matches the source query.
  const sortedRows = useMemo(() => {
    const list = allRows.filter((r) => filter === "all" || r.side === filter);
    if (sortBy === "highest") return list.sort((a, b) => b.rating - a.rating);
    if (sortBy === "lowest") return list.sort((a, b) => a.rating - b.rating);
    return list; // aboutYouRows is newest first
  }, [allRows, filter, sortBy]);

  const activeSort = sortOptions.find((o) => o.value === sortBy) ?? sortOptions[0];
  const ActiveSortIcon = activeSort.icon;

  return (
    <ProfileTabBody>
      <ProfileTabHeader
        title={wordInLang("acct.reviewsTitle", TAB_TITLES.reviews)}
        onBack={onBack}
      />
      {sectionError}

      {/* No zero-state hero. It rendered an empty "— out of 5" card saying
          "No rating yet…" directly above the EmptyState below, which says
          "No reviews yet" and explains the same thing again — two headings
          narrating one emptiness, simultaneously on screen. The EmptyState
          (with its illustration and the how-reviews-work popover) is the
          better of the two, so it carries the zero case alone. */}

      {/* Hero summary — big rating number + stars + count. Anchors the
          page so the reader has the at-a-glance signal before they scroll
          into individual reviews. Hides when there are no reviews. */}
      {/* `!loading` (Q169): the count comes from a query that lands before
          the review list, so the real hero appeared ABOVE the loading
          skeleton — which already draws a hero bone — and pushed it 123px
          down (CLS 0.079 at 375). Hero and list now arrive together. */}
      {!loading && reviewCount > 0 && avgRating != null && (
        <div className="rounded-2xl liquid-glass px-5 py-4 flex items-center gap-4">
          <div className="shrink-0 text-center">
            <p
              className="font-sans font-bold tabular-nums leading-none text-ds-32"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.03em" }}
            >
              {avgRating.toFixed(1)}
            </p>
            <p
              className="font-sans mt-1 text-ds-11"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              {wordInLang("jh.r.outOf5", "out of 5")}
            </p>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-0.5 mb-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  className="w-4 h-4"
                  style={{
                    color: n <= Math.round(avgRating) ? STAR_ON : "hsl(var(--olivewood) / 0.25)",
                    fill: n <= Math.round(avgRating) ? STAR_ON : "transparent",
                  }}
                />
              ))}
            </div>
            <p
              className="font-sans text-ds-14"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              {/* What it counts: reviews (audit #60), not "completed jobs". */}
              <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>
                {reviewCount}
              </span>{" "}
              review{reviewCount !== 1 ? "s" : ""}
              {/* FTU-0418: the explanation stays once there are reviews, on the count's own line (no taller hero). */}
              <span aria-hidden className="mx-1.5">·</span>
              <HowReviewsWork inline />
            </p>
          </div>
        </div>
      )}

      {/* Per-category breakdown card removed (owner, 2026-08-30: "remove i
          think we should just do 1 overall rating"). It split the same four
          reviews into Punctuality / Quality / Communication averages that sat
          directly under the overall score — three more numbers saying the same
          thing, and on a handful of reviews the sub-averages are noise anyway.
          The overall rating card above is the one number. Individual reviews
          still show their own category rows further down. */}

      {sectionError ? null : loading ? (reviewCount === 0 ? (
        // DATA-AWARE (owner, Q722): the count lands before the list. Zero, or
        // not known yet (reads as 0), draws the same block the tab's chunk
        // fallback drew: since 2026-11-02 (owner) one neutral review row
        // (ReviewRowReserve), never the "No reviews yet" card's shape. The
        // populated skeleton below is drawn only when the count says there
        // ARE reviews.
        <ProfileTabBodyReserve key="reviews-loading-empty" tab="reviews" />
      ) : (
        // Content-shaped skeleton: hero summary card (matches the real
        // populated hero geometry: big rating number + star row + count
        // line) plus two review-row placeholders so the page doesn't
        // collapse to a single line of text mid-fetch.
        // key: a DIFFERENT element from the loaded list below (Q169). Both
        // are div.space-y-3, so React reused this one for the list and the
        // browser saw the skeleton slide 123px down under the new hero.
        <div key="reviews-loading" className="space-y-3">
          <div className="rounded-2xl liquid-glass px-5 py-4 flex items-center gap-4">
            <div className="shrink-0 text-center space-y-2">
              <Skeleton className="h-9 w-12" />
              <Skeleton className="h-2.5 w-12 mx-auto" />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center gap-0.5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-4 w-4 rounded-sm" />
                ))}
              </div>
              <Skeleton className="h-3.5 w-3/5" />
            </div>
          </div>
          {[0, 1].map((i) => (
            <div key={i} className="rounded-ds-md liquid-glass p-card space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-0.5">
                    {[0, 1, 2, 3, 4].map((s) => (
                      <Skeleton key={s} className="h-3.5 w-3.5 rounded-sm" />
                    ))}
                  </div>
                  <Skeleton className="h-3 w-8" />
                </div>
                <Skeleton className="h-3 w-20" />
              </div>
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-5/6" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      )) : allRows.length === 0 ? (
        <EmptyState
          variant="inline"
          icon={Star}
          title={wordInLang("jh.r.noneTitle", "No reviews yet")}
          // Area 04 #6 (11-18): true for a Helpr with 152 jobs done as well as for a new one.
          body={wordInLang("jh.r.noneBody", "After a job or a Declutter sale, the other person can rate you. Reviews show here once you've both reviewed, or after 14 days.")}
          action={
            /* How-reviews-work disclosure (HowReviewsWork, below): a small popover, no extra route.
               Fix queue 1203 V-391: a main button first, so the page is not a dead end. */
            <div className="flex flex-col items-center gap-1">
            <BarkPillButton asChild data-reviews-find-job="">
              <Link to="/jobs">{wordInLang("jh.r.findJob", "Find a job near you")}</Link>
            </BarkPillButton>
            <HowReviewsWork />
            </div>
          }
        />
      ) : (
        <div className="space-y-3">
          {/* Sort pills — Newest by default, with Highest/Lowest for
              triage when the feed has volume (e.g. responding to the
              worst recent review). */}
          {/* Board 179: the side chips and the sort share one row; the chips scroll, the sort stays. */}
          <div className="flex items-center gap-2">
            <AboutYouChips rows={allRows} value={filter} onChange={setFilter} />
          <div className="ml-auto shrink-0 flex items-center justify-end gap-2 px-1">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-full px-3 h-7 text-ds-11 font-sans font-semibold active:scale-[0.96] transition-all"
                  style={{
                    // The card surface's OWN colour, not literal white: in dark
                    // theme `hsla(0 0% 100% / .65)` painted a pale grey pill that
                    // read as disabled (Q179). --card is pure white in light, so
                    // light mode is unchanged. Guard: noLiteralWhiteSurfaces.test.ts.
                    background: "hsl(var(--card) / 0.65)",
                    border: "1px solid hsl(var(--olivewood) / 0.18)",
                    color: "hsl(var(--olivewood))",
                  }}
                >
                  <ActiveSortIcon className="w-3.5 h-3.5" />
                  {wordInLang(`jh.r.sort.${activeSort.value}`, activeSort.label)}
                </button>
              </PopoverTrigger>
              <PopoverContent
                // Radix gives PopoverContent role="dialog"; without a name a
                // screen reader announces this sort menu as bare "dialog".
                // Same reason as the disclosure popover above.
                aria-label={wordInLang("jh.r.sortAria", "Sort reviews")}
                className="w-[min(92vw,200px)] rounded-2xl border border-border/40 shadow-2xl bg-card p-1.5"
                align="end"
              >
                {sortOptions.map((opt) => {
                  const active = opt.value === sortBy;
                  const OptIcon = opt.icon;
                  return (
                    <ListRow variant="flush"
                      aria-pressed={active}
                      key={opt.value}
                      onClick={() => setSortBy(opt.value)}
                      className={`min-h-11 py-0 text-center w-full flex items-center gap-2 px-2.5 h-9 rounded-md text-ds-13 font-sans font-medium transition-colors ${
                        active ? "btn-grad-primary text-[hsl(var(--parchment))]" : "text-foreground hover:bg-secondary/70"
                      }`}
                    >
                      <OptIcon className="w-3.5 h-3.5" />
                      {wordInLang(`jh.r.sort.${opt.value}`, opt.label)}
                    </ListRow>
                  );
                })}
              </PopoverContent>
            </Popover>
          </div>
          </div>
          {sortedRows.map((row) => (
            <AboutYouRowCard key={row.key} row={row} />
          ))}
          {hasMore && (
            <Button
              variant="outline"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="w-full mt-2"
            >
              {loadingMore ? wordInLang("jh.r.loading", "Loading…") : wordInLang("jh.r.more", "Load more reviews")}
            </Button>
          )}
        </div>
      )}
    </ProfileTabBody>
  );
}

/**
 * FTU-0418 (first-time user audit 12-03): what reviews are and when they show. It said "Everything shows up here within
 * minutes", while a review is held until both sides review or 14 days pass (set_review_visibility, and
 * declutter_visible_reviews for Declutter), and "Everyone who hires you leaves one", while reviews are optional and also
 * come from people you hired and from Declutter. Shown under "No reviews yet" and on the rating card's count line.
 */
function HowReviewsWork({ inline = false }: { inline?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        {inline ? (
          <InlineTextButton className="font-sans font-semibold text-ds-14" style={{ color: "hsl(var(--bark))" }}>
            {wordInLang("jh.r.how", "How reviews work")}
          </InlineTextButton>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            // V-392 (audit 12-16): 15px and underlined; size="sm" is the 44px tap box (it was 11px olive, the only action on the page).
            data-how-reviews-link=""
            className="px-0 gap-1.5 text-ds-15 font-sans font-semibold tracking-normal underline underline-offset-2 active:opacity-70 [&_svg]:size-4"
            style={{ color: "hsl(var(--bark))" }}
          >
            <Info /> {wordInLang("jh.r.how", "How reviews work")}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        // Radix gives PopoverContent role="dialog", so without a name a
        // screen reader announces this disclosure as bare "dialog".
        aria-label={wordInLang("jh.r.how", "How reviews work")}
        className="w-[min(92vw,320px)] rounded-2xl border border-border/40 shadow-2xl bg-card p-4"
        align="center"
      >
        <p className="font-display font-bold leading-tight mb-2 text-ds-16" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}>
          {wordInLang("jh.r.how", "How reviews work")}
        </p>
        <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wordInLang("jh.r.howBody", "After a job or a Declutter sale, the other person can give you 1 to 5 stars and a few words.")}
        </p>
        <p className="font-sans text-ds-13 mt-2 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wordInLang("jh.r.howHeld", "Reviews stay hidden until you've both reviewed each other, or 14 days pass. Then they show here and on your public profile.")}
        </p>
      </PopoverContent>
    </Popover>
  );
}

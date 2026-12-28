/**
 * Shop reviews (Shops H9, migration 20261105230819; spec L46, L70). After a handover either side of the order leaves
 * one review: the buyer about the shop, the shop about the buyer ("Leave a review" on the order card, the same olive
 * StarRow sheet as Declutter's). Reviews stay hidden until both sides reviewed or 14 days after the handover. The shop
 * page shows its buyers' reviews and the shop's own rating, which appears only at 3 or more reviews. A low review is
 * never hidden for being low (16 CFR 465.7). Q1948 (L46): each review on the page has "Report" (ReportDialog type
 * 'shop_review'); the database takes only a review the member is shown, never their own words, and an admin can take it
 * down from the reports queue (shops_admin_remove_review, migration 20261112094500).
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { Star } from "lucide-react";
import { formatName } from "@/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StarRow } from "@/components/reviewPanel/StarRow";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { focusSheetItself } from "@/components/declutter/focusSheetItself";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopLocale } from "@/lib/shops/shopLocale";
import { clearReviewPrompt, reviewPromptWaiting } from "@/lib/declutter/reviewPrompt";
import { fetchMyOrderReview, fetchShopReviews, leaveShopReview, myOrderReviewKey, SHOP_REVIEWS_PAGE, shopReviewsKey, type ShopReview } from "@/lib/shops/reviews";
import { ShopCard } from "./ShopProfile";
import { ShopRating } from "./shopsUi";
import { ReviewStars } from "@/components/profile/reviewCard";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

// SHO-162: the review month in the reader's language ("Dec 2026" / "dic 2026").
const monthYear = (iso: string, lang: string) =>
  new Date(iso).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "short", year: "numeric", timeZone: "America/Chicago" });
/** A Chicago calendar day ("2026-12-18") read as that day, never shifted by the viewer's clock. */
const dayLong = (isoDate: string) => {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString(shopLocale(), { month: "long", day: "numeric" });
};

/** Today's Chicago calendar day ("2026-12-05"), to compare with shows_on. */
const todayChicago = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

/** "Leave a review" on a handed-over order's card, for either side. Nothing before the handover. */
export function ShopOrderReview({ orderId, handedOver }: { orderId: string; handedOver: boolean }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const state = useQuery({ queryKey: myOrderReviewKey(orderId), queryFn: () => fetchMyOrderReview(orderId), enabled: handedOver });
  const [open, setOpen] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const send = useMutation({
    mutationFn: () => leaveShopReview(orderId, stars, comment.trim() || null),
    onSuccess: () => {
      setOpen(false);
      toast(t("shb.rev.thanks"));
      void qc.invalidateQueries({ queryKey: myOrderReviewKey(orderId) });
      void qc.invalidateQueries({ queryKey: ["shops", "reviews"] });
    },
    onError: (err) => {
      if ((err as { message?: unknown })?.message === "already_reviewed") void qc.invalidateQueries({ queryKey: myOrderReviewKey(orderId) });
      toast.error(shopsErrorMessage(err));
    },
  });
  // SHO-290 (Shops audit 12-03): right after the buyer's "I got it" the sheet opens by itself, as Declutter's
  // (src/lib/declutter/reviewPrompt.ts, keyed shop:<order>); a reload or a later visit shows the button as before.
  const canReview = !!state.data?.can_review && !state.data?.mine;
  useEffect(() => {
    if (!canReview || !reviewPromptWaiting(`shop:${orderId}`)) return;
    clearReviewPrompt(`shop:${orderId}`);
    setOpen(true);
  }, [canReview, orderId]);
  if (!handedOver || !state.data) return null;
  const mine = state.data.mine;
  // SHO-436 (fix queue 12-03): the sent line says what the member gave and whether it shows yet (it read "Review
  // sent..." forever). Before 20261204071406 is deployed there is no public/shows_on, so the old line stays.
  if (mine) {
    // Review 12-05: a hidden review with no day, or a day already gone (a removed or hidden test review), keeps the
    // plain line rather than naming a past date.
    const noDay = !mine.public && (!mine.shows_on || mine.shows_on.slice(0, 10) < todayChicago());
    if (mine.public === undefined || noDay) return <p className="w-full text-ds-13 text-muted-foreground" data-shop-review-sent="">{t("shb.rev.sent")}</p>;
    const after = mine.public
      ? state.data.side === "buyer" ? t("shb.rev.sentPublicBuyer") : t("shb.rev.sentPublicShop")
      : t("shb.rev.sentWaiting", { day: mine.shows_on ? dayLong(mine.shows_on) : "" });
    return (
      <p className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-1 text-ds-13 text-muted-foreground" data-shop-review-sent="">
        <span>{t("shb.rev.gave")}</span>
        <ReviewStars rating={mine.stars} />
        <span>{after}</span>
      </p>
    );
  }
  if (!state.data.can_review) return null;
  const buyer = state.data.side === "buyer";
  return (
    <>
      {/* SHO-436: an outline pill the size of "Message" beside it, not a full-width primary button on every card. */}
      <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(true)} data-shop-review-open="">
        <Star className="mr-1.5 h-4 w-4" aria-hidden />
        {t("shb.rev.leave")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-shop-review-sheet="">
          <SheetHero title={t("shb.rev.leave")} />
          <div className="flex flex-col items-center gap-3 pt-1 text-center">
            <p className="text-ds-20 font-bold leading-snug">{buyer ? t("shb.rev.howShop") : t("shb.rev.howBuyer")}</p>
            <StarRow value={stars} onChange={setStars} label={t("shb.rev.stars")} />
          </div>
          <div className="space-y-2 pt-4">
            <label htmlFor={`shop-review-${orderId}`} className="block text-ds-15 font-semibold">
              {t("shb.rev.words")} <span className="font-normal text-muted-foreground">{t("shb.rev.optional")}</span>
            </label>
            <Textarea
              id={`shop-review-${orderId}`}
              className="w-full min-w-0 rounded-2xl border border-input bg-card px-4 py-3 text-ds-15 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              maxLength={1000}
              rows={3}
              value={comment}
              placeholder={buyer ? t("shb.rev.phShop") : t("shb.rev.phBuyer")}
              onChange={(e) => setComment(e.target.value)}
            />
            <p className="text-ds-13 text-muted-foreground">{t("shb.rev.shows")}</p>
          </div>
          <SheetFooter>
            <SheetPrimaryAction disabled={send.isPending || stars === 0} onClick={() => send.mutate()}>
              {t("shb.rev.send")}
            </SheetPrimaryAction>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** The shop page's reviews: its buyers' public reviews and the shop's own rating (shown at 3 or more). */
export function ShopReviewsCard({ shopId }: { shopId: string }) {
  const { t, lang } = useLanguage();
  const reviews = useQuery({ queryKey: shopReviewsKey(shopId), queryFn: () => fetchShopReviews(shopId) });
  const [reporting, setReporting] = useState<string | null>(null);
  // SHO-432: older reviews past the first 100, read on "Show more reviews".
  const [older, setOlder] = useState<{ rows: ShopReview[]; done: boolean; loading: boolean; failed: boolean }>({ rows: [], done: false, loading: false, failed: false });
  const d = reviews.data;
  const shown = d ? [...d.reviews, ...older.rows] : [];
  const canShowMore = !!d && !older.done && (older.rows.length > 0 || d.reviews.length >= SHOP_REVIEWS_PAGE);
  const showMore = async () => {
    const last = shown[shown.length - 1];
    if (!last) return;
    setOlder((o) => ({ ...o, loading: true, failed: false }));
    try {
      const page = await fetchShopReviews(shopId, { created_at: last.created_at, id: last.id });
      setOlder((o) => ({ rows: [...o.rows, ...page.reviews], done: page.reviews.length < SHOP_REVIEWS_PAGE, loading: false, failed: false }));
    } catch {
      // Shown, not swallowed: the alert below says it failed and Show more stays to try again (a read, no money).
      setOlder((o) => ({ ...o, loading: false, failed: true }));
    }
  };
  return (
    <ShopCard id="shop-reviews" title={t("shb.rev.title")}>
      {reviews.isError ? (
        <ErrorState variant="inline" title={t("shb.rev.loadFailed")} body={shopsErrorMessage(reviews.error)} onRetry={() => void reviews.refetch()} />
      ) : reviews.isPending || !d ? (
        // SHO-186: two placeholder rows the size of reviews, not a line of text that then jumps.
        <div className="space-y-2" role="status" aria-label={t("shb.rev.loading")} data-testid="shop-reviews-loading">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : d.reviews.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">{t("shb.rev.none")}</p>
      ) : (
        <div className="space-y-3" data-shop-reviews="">
          <ShopRating rating={d.rating} count={d.review_count} />
          <ul className="divide-y divide-border">
            {shown.map((r) => (
              // S052 (Shops audit 11-12): the profile review row's star icons (ReviewStars, "N of 5 stars" for screen
              // readers) and date on top, the words under them; it was the gray text "5 stars · Nov 2026" under them.
              // SHO-165: the buyer's "First L." (shops_shop_reviews' reviewer_name, "A neighbor" for a blocked, banned,
              // deleted or test reviewer) leads the row, so a review reads as a person's.
              <li key={r.id} className="py-2 text-ds-14" data-shop-review-row="">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate text-ds-13 font-semibold" data-shop-reviewer="">{formatName(r.reviewer_name, t("shb.rev.neighbor"))}</span>
                    <ReviewStars rating={r.stars} />
                    <span className="text-ds-12 text-muted-foreground">{monthYear(r.created_at, lang)}</span>
                  </div>
                  {/* SHO-430 (fix queue 12-03): the member's own review says so and has no Report (the server refuses it). */}
                  {r.mine ? (
                    <span className="shrink-0 text-ds-13 text-muted-foreground" data-shop-review-mine="">{t("shb.rev.yours")}</span>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" className="shrink-0 pl-4 pr-0 text-ds-13 font-normal text-muted-foreground" onClick={() => setReporting(r.id)} data-report="shop_review">
                      {t("shb.rev.report")}
                    </Button>
                  )}
                </div>
                {r.comment && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.comment}</p>}
              </li>
            ))}
          </ul>
          {canShowMore && (
            <Button type="button" variant="outline" className="w-full" onClick={() => void showMore()} disabled={older.loading} data-testid="shop-reviews-more">
              {older.loading ? t("shb.rev.moreLoading") : t("shb.rev.more")}
            </Button>
          )}
          {older.failed && <p className="text-ds-13 text-destructive-ink" role="alert">{t("shb.rev.moreFailed")}</p>}
        </div>
      )}
      {reporting && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(null)} reportedType="shop_review" reportedId={reporting} />
        </Suspense>
      )}
    </ShopCard>
  );
}

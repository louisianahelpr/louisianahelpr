/**
 * Deep audit 2026-10-28 #61 (and #28's "no Declutter reviews" on the seller's profile): the Declutter reviews others
 * left a member, for builder 3 to mount on /user/:userId right under SellingNowRow (which already lists what they
 * have for sale). By side: "From buyers" (about them as a seller) and "From sellers" (about them as a buyer), each
 * with the average, the count, the most-given quick tags and the three newest comments. No reviewer names: the
 * server's read never returns who wrote a review. No visible reviews, or a viewer without Declutter (the hidden
 * switch), renders nothing; a failed read says so with Try again. A "sold" count needs a server read first.
 */
import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useFeature } from "@/hooks/useFeature";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchProfileReviews, fetchSellerSoldCount, reviewSummary, type ProfileReview } from "@/lib/declutter/profile";
import { topReviewTags } from "@/lib/declutter/reviewTags";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enDeclReview";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

// DEC-503 (Q4-34): every word here in the reader's language, the month too.
const monthYear = (iso: string) => new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", year: "numeric", timeZone: "America/Chicago" });

function ReviewGroup({ title, mark, reviews }: { title: string; mark: string; reviews: ProfileReview[] }) {
  const [reporting, setReporting] = useState<string | null>(null);
  // DEC-510: the three newest first, then "See more" opens ten at a time.
  const [shown, setShown] = useState(3);
  const sum = reviewSummary(reviews);
  if (!sum) return null;
  const tags = topReviewTags(reviews.map((r) => r.tags));
  const commented = reviews.filter((r) => r.comment && r.comment.trim());
  const words = commented.slice(0, shown);
  return (
    <div className="space-y-2" data-profile-reviews={mark}>
      <p className="flex flex-wrap items-center gap-x-1.5 text-ds-14">
        <span className="font-semibold text-foreground">{title}</span>
        <Star className="h-3.5 w-3.5 fill-primary text-primary" aria-hidden />
        <span className="font-semibold tabular-nums">{sum.avg.toFixed(1)}</span>
        <span className="text-muted-foreground">
          <span className="sr-only"> {t("dcr.profile.starsFrom")} </span>
          <span aria-hidden>·</span> {sum.count === 1 ? t("dcr.profile.review1") : t("dcr.profile.reviews", { n: sum.count })}
        </span>
      </p>
      {tags.length > 0 && <p className="text-ds-13 text-foreground">{tags.map((x) => t(x.count === 1 ? "dcr.profile.tagCount1" : "dcr.profile.tagCount", { n: x.count, tag: x.label })).join(" · ")}</p>}
      {words.length > 0 && (
        <ul className="space-y-2">
          {words.map((r) => (
            <li key={r.id} className="rounded-xl bg-muted/50 px-3 py-2 text-ds-14">
              <p className="[overflow-wrap:anywhere]">{r.comment!.trim()}</p>
              {/* FTUD-281: the member's one public reply, under the review it answers. */}
              {r.response_text?.trim() ? (
                <p data-profile-review-reply="" className="mt-1 border-l-2 border-border pl-2 text-ds-13 [overflow-wrap:anywhere]">
                  <span className="font-semibold">{t("dcr.profile.sellerReplied")}: </span>{r.response_text.trim()}
                </p>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <p className="text-ds-12 text-muted-foreground">
                  {r.stars === 1 ? t("dcr.profile.star1") : t("dcr.profile.stars", { n: r.stars })} · {monthYear(r.created_at)}
                </p>
                {/* DEC-509: no Report on your own review (the server refuses it). */}
                {!r.mine && (
                  <Button type="button" variant="ghost" size="sm" className="shrink-0 pl-4 pr-0 text-ds-13 font-normal text-muted-foreground" onClick={() => setReporting(r.id)} data-report="declutter_review">
                    {t("dcr.profile.report")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {commented.length > words.length && (
        <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold" onClick={() => setShown((n) => n + (n === 3 ? 7 : 10))} data-see-more-reviews={mark}>
          {t("dcr.profile.seeMore")}
        </Button>
      )}
      {reporting && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(null)} reportedType="declutter_review" reportedId={reporting} />
        </Suspense>
      )}
    </div>
  );
}

export function DeclutterProfileSection({ userId }: { userId: string }) {
  useLanguage();
  const on = useFeature("declutter");
  const reviews = useQuery({ queryKey: ["declutter", "profile-reviews", userId], queryFn: () => fetchProfileReviews(userId), enabled: on });
  // Lead 2026-10-28: "N sold" in the heading area, from builder 1's one-number read (hidden at 0).
  const sold = useQuery({ queryKey: ["declutter", "profile-sold", userId], queryFn: () => fetchSellerSoldCount(userId), enabled: on });

  if (!on || reviews.isLoading || sold.isLoading) return null;
  if (reviews.isError || sold.isError) {
    return (
      <section aria-label={wordInLang("dpk.reviewsLabel", "Declutter reviews")} className="rounded-2xl border border-border bg-card p-4" data-profile-declutter="error">
        <ErrorState
          variant="inline"
          title={t("dcr.profile.loadFailed")}
          body={declutterErrorMessage(reviews.error ?? sold.error)}
          onRetry={() => { void reviews.refetch(); void sold.refetch(); }}
        />
      </section>
    );
  }
  const all = reviews.data ?? [];
  const soldCount = sold.data ?? 0;
  if (all.length === 0 && soldCount === 0) return null;
  return (
    // The same eyebrow and glass surface as its sibling SellingNowRow ("SELLING NOW · 3") right above it.
    <section aria-labelledby={`profile-declutter-${userId}`} className="space-y-2" data-profile-declutter="">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`profile-declutter-${userId}`} className="font-sans uppercase tracking-wider text-ds-11 font-semibold" style={{ color: "hsl(var(--olivewood) / 0.75)", letterSpacing: "0.14em" }}>
          {all.length > 0 ? t("dcr.profile.title", { n: all.length }) : "Declutter"}
        </h2>
        {soldCount > 0 && all.length > 0 && <p className="shrink-0 text-ds-13 font-semibold text-foreground" data-profile-sold="">{t("dcr.profile.sold", { n: soldCount })}</p>}
      </div>
      {/* Audit 11-21 (P21): with no reviews, "DECLUTTER · 6 sold" was a heading with nothing under it. The sold count is
          the section's content then, in the same glass card the reviews use. */}
      {all.length === 0 && (
        <p className="rounded-2xl liquid-glass p-card text-ds-14 text-foreground" data-profile-sold="">
          <span className="font-semibold">{t("dcr.profile.sold", { n: soldCount })}</span>
          <span className="text-muted-foreground"> · {t("dcr.profile.noneYet")}</span>
        </p>
      )}
      {all.length > 0 && (
        <div className="space-y-4 rounded-2xl liquid-glass p-card">
          <ReviewGroup title={t("dcr.profile.fromBuyers")} mark="From buyers" reviews={all.filter((r) => r.reviewer_side === "buyer")} />
          <ReviewGroup title={t("dcr.profile.fromSellers")} mark="From sellers" reviews={all.filter((r) => r.reviewer_side === "seller")} />
        </div>
      )}
    </section>
  );
}

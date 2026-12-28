/**
 * The reviews on /u/<handle> (share-profile audit M2, 2026-11-05). Before: up to 10 bare rows (stars and a name), with the
 * poster's reply, the job's category and the date returned but never shown, and no way past the first 10.
 * Now: "Reviews · N" in the header, each review with its kind of work and month and the member's reply under it,
 * the first REVIEWS_FIRST and then "See all N reviews" from the same read (public_profile_by_handle).
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { kindWord } from "./profileBits";
import type { PublicProfile } from "@/lib/profileLink/api";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { formatName } from "@/lib/utils";
import "@/lib/i18n/enPublic";

export type PublicReview = PublicProfile["helpr"]["reviews"][number];

/** How many reviews show before "See all N reviews". */
export const REVIEWS_FIRST = 3;

/** "March 2026", or "" for a bad date. */
function reviewMonth(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "long", year: "numeric", timeZone: "America/Chicago" });
}

/**
 * The true number of reviews: the read's review_total when the server sends one, else the stats' review count, never
 * fewer than the rows in hand.
 */
export function reviewTotal(p: Pick<PublicProfile, "stats" | "helpr">): number {
  const fromServer = p.helpr.review_total ?? p.stats.review_count ?? 0;
  return Math.max(Number(fromServer) || 0, p.helpr.reviews.length);
}

export function PublicProfileReviews({ reviews, total, first, title }: { reviews: PublicReview[]; total: number; first: string; title?: string }) {
  const [all, setAll] = useState(false);
  if (reviews.length === 0) return null;
  const shown = all ? reviews : reviews.slice(0, REVIEWS_FIRST);
  const hidden = total - shown.length;
  return (
    <div className="mt-3" data-testid="pp-reviews">
      <h3 className="text-ds-14 font-semibold text-foreground" data-testid="pp-reviews-title">
        {title ?? wordInLang("pub.pp.reviewsN", `Reviews · ${total}`, { n: total })}
      </h3>
      <ul className="mt-2 flex flex-col gap-3">
        {shown.map((r, i) => {
          const meta = [r.job_category ? kindWord(r.job_category) : "", reviewMonth(r.created_at)].filter(Boolean).join(" · ");
          const reply = (r.response_text ?? "").trim();
          // The server already sends "First L." (member_display_name); formatName keeps it that shape on any row.
          const by = formatName(r.reviewer_name);
          return (
            <li key={`${r.created_at}-${i}`} className="rounded-xl border border-border bg-background p-3" data-testid="pp-review">
              {/* V-182: gold stars, then who wrote it, and the words in quotes, so a review never reads like a status line. */}
              <p className="text-ds-13 font-semibold text-foreground">
                <span role="img" aria-label={wordInLang("pub.pp.starsOf5", `${r.rating} out of 5 stars`, { n: r.rating })} data-testid="pp-review-stars"><span className="text-[hsl(var(--gold-ink))]">{"★".repeat(r.rating)}</span><span className="text-muted-foreground">{"☆".repeat(Math.max(0, 5 - r.rating))}</span></span>
                {" · "}<span data-testid="pp-review-by">{wordInLang("pub.pp.reviewFrom", `Review from ${by}`, { name: by })}</span>
              </p>
              {meta && <p className="text-ds-13 text-muted-foreground" data-testid="pp-review-meta">{meta}</p>}
              {r.feedback && <p className="mt-1 text-ds-14 text-foreground [overflow-wrap:anywhere]" data-testid="pp-review-text"><span aria-hidden="true">“</span><span>{r.feedback}</span><span aria-hidden="true">”</span></p>}
              {reply && (
                <div className="mt-2 border-l-2 border-border pl-3" data-testid="pp-review-reply">
                  <p className="text-ds-13 font-semibold text-foreground">{wordInLang("pub.pp.replyFrom", `Reply from ${first}`, { first })}</p>
                  <p className="text-ds-14 text-foreground [overflow-wrap:anywhere]">{reply}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!all && reviews.length > shown.length && (
        <Button type="button" variant="outline" className="mt-3 w-full rounded-full" data-testid="pp-reviews-all" onClick={() => setAll(true)}>
          {wordInLang("pub.pp.seeAllReviews", `See all ${total} reviews`, { n: total })}
        </Button>
      )}
      {all && hidden > 0 && (
        <p className="mt-2 text-ds-13 text-muted-foreground" data-testid="pp-reviews-newest">
          {wordInLang("pub.pp.newestOf", `Showing the newest ${shown.length} of ${total}.`, { shown: shown.length, n: total })}
        </p>
      )}
    </div>
  );
}

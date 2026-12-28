/**
 * DEC-493 (fix queue 12-03 Q1-07): a member's Declutter reviews on /u/<handle>. The item page's seller card counts them,
 * and its link lands here, but this page never showed them, so nobody could read what past buyers wrote.
 * Two groups: "From buyers" (about them as a seller) and "From sellers" (about them as a buyer), each with its stars,
 * count, most-given tags and up to 3 comments ("Show more" opens the rest of the newest 20). Never a reviewer name:
 * the read (public_profile_by_handle's 'declutter') never returns who wrote one. Report only for a signed-in viewer.
 * Below lg it is the Reviews tab's plain panel; from lg a card under For sale.
 */
import { lazy, Suspense, useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { topReviewTags } from "@/lib/declutter/reviewTags";
import type { PublicDeclutter, PublicDeclutterReview } from "@/lib/profileLink/api";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

const FIRST = 3;

function monthYear(iso: string): string {
  return new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", year: "numeric", timeZone: "America/Chicago" });
}

/** "1 review" / "6 reviews", in the reader's language. */
function declutterReviewCount(n: number): string {
  return n === 1 ? wordInLang("pub.pp.dcCount1", "1 review") : wordInLang("pub.pp.dcCountN", `${n} reviews`, { n });
}

/** The trust line's Declutter part: "4.8 (6 Declutter reviews)", or "" with none. */
export function declutterTrustPart(d: PublicDeclutter | undefined): string {
  const n = d?.review_total ?? 0;
  if (!d || n <= 0 || d.avg_rating == null) return "";
  const avg = Number(d.avg_rating).toFixed(1);
  return n === 1 ? wordInLang("pub.pp.dcTrust1", `${avg} (1 Declutter review)`, { avg }) : wordInLang("pub.pp.dcTrustN", `${avg} (${n} Declutter reviews)`, { avg, n });
}

function Group({ title, total, avg, reviews, all, signedIn, onReport }: {
  title: string; total: number; avg: number | null; reviews: PublicDeclutterReview[]; all: boolean; signedIn: boolean; onReport: (id: string) => void;
}) {
  if (total <= 0 || avg == null) return null;
  const tags = topReviewTags(reviews.map((r) => r.tags));
  const said = reviews.filter((r) => r.comment && r.comment.trim());
  const words = all ? said : said.slice(0, FIRST);
  return (
    <div className="space-y-2" data-pp-dc-group={title}>
      <p className="flex flex-wrap items-center gap-x-1.5 text-ds-14">
        <span className="font-semibold text-foreground">{title}</span>
        <Star className="h-3.5 w-3.5 fill-primary text-primary" aria-hidden />
        <span className="font-semibold tabular-nums">{Number(avg).toFixed(1)}</span>
        <span className="text-muted-foreground"><span aria-hidden>·</span> {declutterReviewCount(total)}</span>
      </p>
      {tags.length > 0 && <p className="text-ds-13 text-foreground">{tags.map((t) => `${t.label} (${t.count})`).join(" · ")}</p>}
      {words.length > 0 && (
        <ul className="space-y-2">
          {words.map((r) => (
            <li key={r.id} className="rounded-xl bg-muted/50 px-3 py-2 text-ds-14" data-pp-dc-review="">
              <p className="[overflow-wrap:anywhere]">{r.comment!.trim()}</p>
              <div className="flex items-center justify-between gap-3">
                <p className="text-ds-12 text-muted-foreground">
                  {r.stars === 1
                    ? wordInLang("pub.pp.dcStars1", `1 star · ${monthYear(r.created_at)}`, { when: monthYear(r.created_at) })
                    : wordInLang("pub.pp.dcStarsN", `${r.stars} stars · ${monthYear(r.created_at)}`, { n: r.stars, when: monthYear(r.created_at) })}
                </p>
                {signedIn && (
                  <Button type="button" variant="ghost" size="sm" className="shrink-0 pl-4 pr-0 text-ds-13 font-normal text-muted-foreground" onClick={() => onReport(r.id)} data-report="declutter_review">
                    {wordInLang("pub.pp.dcReport", "Report")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** `headingOnPhone`: the section shares its tab with other reviews (PRO-21), so its heading shows there too. */
export function PublicProfileDeclutterReviews({ d, signedIn, className = "", headingOnPhone = false }: { d: PublicDeclutter; signedIn: boolean; className?: string; headingOnPhone?: boolean }) {
  const [all, setAll] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  if ((d.review_total ?? 0) <= 0) return null;
  const fromBuyers = d.reviews.filter((r) => r.side === "buyer");
  const fromSellers = d.reviews.filter((r) => r.side === "seller");
  const more = [fromBuyers, fromSellers].some((g) => g.filter((r) => r.comment && r.comment.trim()).length > FIRST);
  return (
    <section className={className} aria-labelledby="pp-dc-reviews" data-testid="pp-declutter-reviews" data-pp-plain="">
      <h2 id="pp-dc-reviews" className={`mb-3 flex items-center gap-2 text-ds-16 font-semibold text-foreground${headingOnPhone ? "" : " max-lg:sr-only"}`}>
        <Star className="h-4 w-4 text-muted-foreground" aria-hidden />
        {wordInLang("pub.pp.dcTitle", `Declutter reviews · ${d.review_total}`, { n: d.review_total })}
      </h2>
      {d.sold > 0 && <p className="mb-3 text-ds-14 font-semibold text-foreground" data-pp-dc-sold="">{wordInLang("pub.pp.dcSold", `${d.sold} sold`, { n: d.sold })}</p>}
      <div className="space-y-4">
        <Group title={wordInLang("pub.pp.dcFromBuyers", "From buyers")} total={d.buyer_total} avg={d.buyer_avg} reviews={fromBuyers} all={all} signedIn={signedIn} onReport={setReporting} />
        <Group title={wordInLang("pub.pp.dcFromSellers", "From sellers")} total={d.seller_total} avg={d.seller_avg} reviews={fromSellers} all={all} signedIn={signedIn} onReport={setReporting} />
      </div>
      {more && !all && (
        <Button type="button" variant="outline" className="mt-3 w-full rounded-full" data-testid="pp-dc-more" onClick={() => setAll(true)}>
          {wordInLang("pub.pp.dcMore", "Show more")}
        </Button>
      )}
      {reporting && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(null)} reportedType="declutter_review" reportedId={reporting} />
        </Suspense>
      )}
    </section>
  );
}

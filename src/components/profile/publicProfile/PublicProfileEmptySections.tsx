/**
 * Fix queue 1203 V-189: on a desktop, someone else's /u page with no listings, jobs or reviews was the header card and
 * then blank white for most of the screen. From lg each missing section still shows as a card with a short line, so
 * the page reads as finished. Phones keep their tabs (one section at a time), so this is desktop only.
 */
import { Briefcase, ShoppingBag, Star } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { postedJobsTitle } from "@/components/profile/publicProfile/profileCopy";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function EmptyCard({ id, title, icon: Icon, text }: { id: string; title: string; icon: typeof Star; text: string }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm" aria-labelledby={id} data-pp-empty-section={id}>
      <h2 id={id} className="mb-2 flex items-center gap-2 text-ds-16 font-semibold text-foreground">
        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
        {title}
      </h2>
      <p className="text-ds-14 text-muted-foreground">{text}</p>
    </section>
  );
}

export function PublicProfileEmptySections({ first, noListings, noJobs, noReviews }: { first: string; noListings: boolean; noJobs: boolean; noReviews: boolean }) {
  if (!noListings && !noJobs && !noReviews) return null;
  const First = cap(first);
  return (
    <div className="space-y-4 max-lg:hidden" data-testid="pp-empty-sections">
      {noListings && <EmptyCard id="pp-empty-sale" title={wordInLang("pub.pp.emptySaleTitle", "For sale")} icon={ShoppingBag}
        text={wordInLang("pub.pp.emptySale", `${First} has nothing for sale right now.`, { First })} />}
      {noJobs && <EmptyCard id="pp-empty-jobs" title={postedJobsTitle(first, false)} icon={Briefcase}
        text={wordInLang("pub.pp.emptyJobs", `No open jobs from ${first} right now.`, { first, First })} />}
      {noReviews && <EmptyCard id="pp-empty-reviews" title={wordInLang("pub.pp.emptyReviewsTitle", "Reviews")} icon={Star}
        text={wordInLang("pub.pp.emptyReviews", `No reviews yet. ${First} is new here.`, { First })} />}
    </div>
  );
}

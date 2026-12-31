import AppPage from "@/components/AppPage";
import { Skeleton } from "@/components/ui/skeleton";
import { StickyActionSpacer } from "@/components/ui/StickyActionBar";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { CARD } from "./blankCard";

/**
 * The job page while it loads, in the page's own boxes (JobPage's layout v2): the category across from the price, the
 * When and Where rows, the Details card, the next-step card and the side card with its button. It was one feed row,
 * 76px for a page of several cards ("row 22px -> 120px", loading-states run 52855920559, 2026-12-30), so the page
 * arrived all at once under a thumb. The grid and card classes are JobPage's, so a computer gets its two columns too.
 * Guard: src/test/jobPageSkeletonIsThePage.test.tsx.
 */
export function JobPageBones({ guest = false }: { /** GuestJobPage: its intro first, no next-step card. */ guest?: boolean }) {
  return (
    <div aria-hidden data-job-page-bones={guest ? "guest" : "member"}
      className={guest ? "space-y-5" : "flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-x-6 lg:gap-y-5"}>
      {guest && (
        <div data-bone="intro" className="space-y-2 rounded-xl border border-border bg-muted/40 px-3 py-3">
          <Skeleton className="h-3 w-full rounded" />
          <Skeleton className="h-3 w-11/12 rounded" />
          <Skeleton className="h-3 w-1/2 rounded" />
        </div>
      )}
      <section data-bone="head" className="space-y-2 lg:col-start-1">
        <div className="flex items-start justify-between gap-3">
          <p className="text-ds-14 flex items-center"><span className="invisible w-0">&#8203;</span><Skeleton className="h-3.5 w-28 rounded" /></p>
          <span className="relative shrink-0 rounded bg-[hsl(var(--olivewood)/0.12)]"><span className="invisible text-ds-24 font-bold leading-none tabular-nums">$000</span></span>
        </div>
        {/* FactRow's own box: py-2 around one text-ds-14 line, a hairline between the two. */}
        <div className="border-y border-border">
          {["w-32", "w-24"].map((w) => (
            <div key={w} data-bone="fact" className="flex items-center justify-between gap-4 border-b border-border py-2 text-ds-14 last:border-b-0">
              <span className="invisible w-0">&#8203;</span>
              <Skeleton className="h-3.5 w-12 rounded" />
              <Skeleton className={`ml-auto h-3.5 rounded ${w}`} />
            </div>
          ))}
        </div>
      </section>
      <section data-bone="details" className={`${CARD} p-4 lg:col-start-1 lg:p-5`}>
        <Skeleton className="h-5 w-20 rounded" />
        <div className="mt-3 space-y-3">
          <Skeleton className="h-3.5 w-full rounded" />
          <Skeleton className="h-3.5 w-3/5 rounded" />
        </div>
      </section>
      {guest ? (
        <Skeleton data-bone="button" className="h-12 w-full rounded-full" />
      ) : (
        <>
          <section data-bone="steps" className={`${CARD} space-y-4 p-4 lg:col-start-1 lg:p-5`}>
            <Skeleton className="h-4 w-4/5 rounded" />
            <Skeleton className="h-3 w-full rounded-full" />
            <Skeleton className="h-3.5 w-2/5 rounded" />
          </section>
          <section data-bone="side" className={`${CARD} space-y-4 p-4 lg:col-start-2 lg:row-start-1 lg:row-span-4 lg:self-start lg:p-5`}>
            <div className="flex items-center gap-3">
              <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-3.5 w-1/2 rounded" />
                <Skeleton className="h-3 w-1/3 rounded" />
              </div>
            </div>
            {/* On a phone the button is in the bar at the foot of the screen (StickyActionBar), not in the card. */}
            <Skeleton className="hidden h-12 w-full rounded-full sm:block" />
          </section>
        </>
      )}
    </div>
  );
}

/** The whole signed-in frame: the page's own header, then the bones, then the room its bottom bar covers. */
export function JobPageSkeleton() {
  useLanguage();
  return (
    <AppPage title={wordInLang("jobPage.title", "Job")} backTo="/jobs">
      <div role="status" aria-busy="true" aria-label={wordInLang("jobPage.loading", "Loading job")}><JobPageBones /></div>
      <StickyActionSpacer className="sm:hidden" />
    </AppPage>
  );
}

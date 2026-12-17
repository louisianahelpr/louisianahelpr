import { navIconFor } from "@/components/mobileNav/mobileNavHelpers";
import { EmptyState, MAIN_TAB_EMPTY_BODY_LINES } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import type { Tab } from "@/components/job-card/activityConstants";
import { useAgeGate } from "@/hooks/useAgeGate";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { wordInLang } from "@/lib/i18n/inLang";
import { EmptyJobsWaysOut } from "@/pages/jobs/EmptyJobsWaysOut";
import { Button } from "@/components/ui/button";
import { jobAwaitsBankPayment } from "@/lib/pendingBankPayment";
import { ASK_FOR_QUOTES_PATH } from "@/lib/quotes/homes";
import { clearSearchLabel } from "@/components/job-card/activityEmptyWords";

/** Area 03 L13: each empty Posted bucket's own title (the chip's word). */
const POSTED_EMPTY_TITLE_EN: Record<string, string> = {
  needs_you: "Nothing needs you right now",
  waiting: "Nothing waiting",
  scheduled: "No upcoming jobs",
  done: "No finished jobs yet",
  cancelled: "No cancelled jobs",
};
/** FTU-1131 (fix queue 12-03 Q3-23): every word on this panel reads the member's language (jw.empty.* in enJobWorking). */
const postedEmptyTitles = (): Record<string, string> =>
  Object.fromEntries(Object.entries(POSTED_EMPTY_TITLE_EN).map(([k, en]) => [k, wordInLang(`jw.empty.bucket.${k}`, en)]));

/**
 * ActivityEmptyState — the empty / error / no-matches panel shown when the
 * active tab has no visible cards. A failed fetch (loadError) takes
 * precedence over the "nothing yet" empty state.
 *
 * Each tab's empty state offers that tab's own next step (Jobs audit 1102b
 * rows 23-24, Q2609/Q2610): an empty Posted says "Post a job", an empty
 * Working says "Browse jobs". The old cross-tab swap sent a poster with
 * nothing posted off to earn ("browse open jobs near you and apply") with no
 * Post a job button on the Posted tab at all. Every account still does both;
 * the other tab is one tap away.
 */
export interface ActivityEmptyStateProps {
  tab: Tab;
  loadError: boolean;
  postedJobsCount: number;
  appliedAppsCount: number;
  /** Active status filter — drives the "no matches" copy. */
  statusFilter: string;
  /** Whether a search query is currently narrowing the list. */
  hasSearch: boolean;
  /**
   * Per-status counts for the active tab, plus the filter labels, so the
   * filtered-empty copy can name WHERE the hidden items actually are instead
   * of telling the user to go hunting through the filter menu themselves.
   */
  statusCounts?: Record<string, number>;
  statusLabels?: { key: string; label: string }[];
  /** Per-bucket counts of SEARCH MATCHES (empty without a query). On a search
   *  miss these, not `statusCounts`, say where to look: a jump to a bucket
   *  that holds matches lands on them with the query still applied. */
  searchMatchCounts?: Record<string, number>;
  onRetry: () => void;
  onNavigate: (to: string) => void;
  /** Switches the active status filter — lets the "your items are over
   *  there" line actually take the reader there. */
  onSelectStatusFilter?: (key: string) => void;
  /** Clears the search query — the only useful action on a search miss. */
  onClearSearch?: () => void;
  /** V-132: a link asked for the poster's quote requests (?quotes=1) and they have none. */
  noQuoteRequests?: boolean;
  /** V-130: how many jobs the member was hired on and finished (the Working tab's Done count). */
  workingDoneCount?: number;
  /** The signed-in member. On an empty Working tab it powers "Share your page" and "Notify me when one lands"
   *  (UX-4, owner approved 2026-10-29; JOB-217: they were only on a branch the page never drew). */
  userId?: string;
  /** JOB-219: the Posted tab's jobs; the ones whose bank payment is still on its way are not posts yet (not in
   *  postedJobsCount), so an empty tab says that job is almost posted. */
  bankPendingJobs?: readonly Parameters<typeof jobAwaitsBankPayment>[0][];
}

export function ActivityEmptyState({
  tab,
  loadError,
  postedJobsCount,
  appliedAppsCount,
  statusFilter,
  hasSearch,
  statusCounts,
  statusLabels,
  searchMatchCounts,
  onRetry,
  onNavigate,
  onSelectStatusFilter,
  onClearSearch,
  noQuoteRequests = false,
  workingDoneCount = 0,
  userId,
  bankPendingJobs,
}: ActivityEmptyStateProps) {
  // Q1586(c): the "Post a Job" pointer is greyed out under 18; a tap says why.
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  const isPosted = tab === "posted";
  const totalCount = isPosted ? postedJobsCount : appliedAppsCount;
  // A failed fetch of THIS tab shows a recoverable ErrorState rather than a
  // misleading "nothing posted yet". Gated on the ACTIVE tab's count only:
  // `loadError` is the active tab's query, and the other tab is warmed on idle
  // the moment this one settles (errors included), so requiring BOTH counts to
  // be zero let a poster's posts hide a failed My Jobs read behind "No
  // applications yet" (ActivityEmptyState.loadError.test.tsx).
  if (loadError && totalCount === 0) {
    return (
      <div className="flex-1 min-h-full flex">
        <ErrorState onRetry={onRetry} />
      </div>
    );
  }
  const isTrulyEmpty = totalCount === 0;
  // Q2609: "All" with nothing narrowing it is an empty tab, never a filtered one: "No jobs match the current view" read
  // as if a filter hid the jobs. Since JOB-202 / FTU-0316 (12-03) All holds every row on both tabs, so an empty All
  // means the tab is empty, and there is no left-out bucket to point at.
  // V-130 (audit 12-03): the Done link (/posts?filter=done) on an empty tab read "Nothing posted yet" and told a Helpr
  // to post a job. It names Done and says how jobs get there.
  const bucketEmpty = isTrulyEmpty && isPosted && !hasSearch && statusFilter === "done";
  const isLiveEmpty = !bucketEmpty && (isTrulyEmpty || (statusFilter === "all" && !hasSearch));
  // No eyebrow: "Nothing yet" / "No matches" said exactly what the title
  // below it already says ("Nothing posted yet" / "No jobs in this view"),
  // so it read as the same sentence twice in two type sizes.
  // Area 03 L13 (design audit 11-18): an empty Posted chip names itself ("No upcoming jobs"), not a generic "this view".
  // V-132 (audit 12-03): /posts?quotes=1 with no posts and no quote requests drew two empty boxes. One says both.
  const quotesEmpty = isPosted && isTrulyEmpty && !hasSearch && noQuoteRequests;
  // JOB-219: a poster whose job waits on a bank payment was told "Nothing posted yet" right under that job and handed a
  // primary "Post a job" (a second payment). Say the job is on its way; posting another is the quiet option.
  const bankPending = isPosted && isTrulyEmpty && !hasSearch && !!bankPendingJobs?.some(jobAwaitsBankPayment);
  const POSTED_EMPTY_TITLE = postedEmptyTitles();
  const title = bankPending
    ? wordInLang("jw.bankPendingTitle", "Your job is almost posted")
    : quotesEmpty
    // V-131 (Q3-30 review): a quotes link with no posts names quotes, not "Nothing here yet".
    ? wordInLang("jw.quotesEmptyNoneTitle", "No quote requests yet")
    : isLiveEmpty
    // FTU-0337 / V-136 (audit 12-03): "No jobs yet" read as if the site had no jobs at all. It says whose list this is.
    ? (isPosted ? wordInLang("jw.empty.postedTitle", "Nothing posted yet") : wordInLang("jw.emptyWorkingTitle", "You haven't applied to any jobs yet"))
    : isPosted && !hasSearch && POSTED_EMPTY_TITLE[statusFilter] ? POSTED_EMPTY_TITLE[statusFilter]
    : wordInLang("jw.empty.viewTitle", "No jobs in this view");
  // Cross-tab nudge: posted-empty hints at the helper side, applied-empty
  // hints at posting. For the filtered-but-empty case the copy depends on
  // *why* it's empty — a search with no hits, an "all" filter (no other
  // status to try), or a specific status filter that's hiding the rest.
  // "Try a different filter — there might be jobs in another status" makes the
  // user go and look. When we already know exactly which buckets hold their
  // items, the button offers the first of them (the status boxes above the
  // list already show every count, so the sentence does not repeat them).
  //
  // This is the same failure the /jobs default-filter bug produced — items
  // present, screen blank, the explanation one menu away — so the empty state
  // should point at them rather than shrug.
  const activeLabel =
    statusLabels?.find((f) => f.key === statusFilter)?.label ?? "this view";
  /* THE BUCKET TO OFFER: every other filter holding
     items. "Needs you" wins whenever it holds anything — it is the bucket
     whose whole point is that something is waiting on this person — and only
     then does the fullest one decide. It used to be fullest-only, and a
     poster whose helper had just marked the work done, standing on an empty
     Scheduled view, read "you have 2 in Needs You and 3 in Waiting" above a
     single button that said "Show Waiting (3)": the sentence named the
     approval that was waiting on them and the control walked past it
     (measured 2026-09-07 on /posts as Audit Weblane). */
  const jumpTo = (statusLabels ?? [])
    // TAB ORDER, not fullest (owner, 2026-10-08, the rule the page opens by:
    // needs you, then waiting, then scheduled...). Fullest offered "Show
    // Cancelled (4)" over 2 in Waiting on prod at 390 (helper-e2e).
    .filter((f) => f.key !== statusFilter && f.key !== "all" && (statusCounts?.[f.key] ?? 0) > 0)[0];
  /* WHERE THE MATCHES ARE. A search only narrows the bucket on screen, so
     "No jobs match your search" was false whenever the job sat in another
     bucket: the user read that it did not exist (OPEN.md, "My Posts search
     only searches the active status tab"). Name the buckets that hold
     matches, and offer the one to jump to; same Needs-you-first order. */
  const searchElsewhere = (statusLabels ?? [])
    .filter((f) => f.key !== statusFilter && f.key !== "all" && (searchMatchCounts?.[f.key] ?? 0) > 0);
  const searchJumpTo = searchElsewhere[0];
  const searchElsewhereText = searchElsewhere.map((f) => wordInLang("jw.empty.inBucket", `${searchMatchCounts?.[f.key]} in ${f.label}`, { n: searchMatchCounts?.[f.key] ?? 0, label: f.label }));
  const searchElsewhereLine =
    searchElsewhereText.length <= 1
      ? searchElsewhereText[0]
      : `${searchElsewhereText.slice(0, -1).join(", ")} ${wordInLang("jw.empty.and", "and")} ${searchElsewhereText[searchElsewhereText.length - 1]}`;
  const body = bankPending
    ? wordInLang("jw.bankPendingBody", "It goes live for Helprs as soon as your bank payment arrives, usually within 4 business days. Nothing else to do.")
    : quotesEmpty
    // V-124 (Q3-30 review): what a quote is and that asking is free, not the "Budget step" insider words.
    ? wordInLang("jw.quotesEmptyNoneBody", "Not sure what to pay? Ask for quotes. Describe the job, and local people who do this kind of work send you their price. Asking is free, and you don't have to accept any.")
    : bucketEmpty
    ? wordInLang("jw.emptyDoneBody", "Jobs move here once they're marked done.")
    : isLiveEmpty
    // FTU-0249 / V-125 / V-136 (audit 12-03): say what a job is, who does it and when the money moves (the landing page's own
    // payment line, hireSteps.ts), so a newcomer has a reason to tap the button.
    ? (isPosted
        ? wordInLang("jw.emptyPostedBody", "Need a hand? Post a job, like mowing, moving or cleaning, and local people can offer to do it. You pay when you hire (by card) or when you post (by bank).")
        : wordInLang("jw.emptyWorkingBody", "Neighbors post paid jobs like moving furniture or yard work. Apply to one and it shows up here, so you can follow it until you're paid."))
    : hasSearch
      ? (searchElsewhereLine
          ? wordInLang("jw.empty.searchElsewhere", `No matches under ${activeLabel.toLowerCase()}. ${searchElsewhereLine} ${
              searchElsewhere.length === 1 && searchMatchCounts?.[searchElsewhere[0].key] === 1 ? "matches" : "match"
            } your search.`, { label: activeLabel.toLowerCase(), where: searchElsewhereLine })
          : wordInLang("jw.empty.searchNone", "No jobs match your search. Try a different word."))
      // An empty "All" with no search is isLiveEmpty above (Q2609).
      : (
        // H4 (Cowork audit 2026-10-20): "Nothing under scheduled — but you
        // have 14 in Needs You, 2 in Waiting…" restated the status boxes right
        // above it, with an old label. Say what is empty, in the box's word;
        // the button below still jumps to where the jobs are.
        wordInLang("jw.empty.bucketBody", `Nothing in ${activeLabel} right now.`, { label: activeLabel }));
  // Each tab's own next step (Q2610): Posted -> Post a job, Working -> Browse jobs.
  // "job", not "task" — the nav, the feed heading and the Messages empty
  // state all say job.
  const ctaLabel = isPosted ? "Post a job" : "Browse jobs";
  const ctaTo = isPosted ? "/post-job" : "/jobs"; // JOB-203: the job feed is Jobs > Browse (/jobs), not Home
  const ctaButton = (
    <BarkPillButton
      onClick={ctaTo === "/post-job" ? ageGate("post", () => onNavigate(ctaTo)) : () => onNavigate(ctaTo)}
      {...(ctaTo === "/post-job" ? ageGatedProps("post") : {})}
    >
      {wordInLang(isPosted ? "jw.empty.postJob" : "jw.empty.browseJobs", ctaLabel)}
    </BarkPillButton>
  );
  // The page's own nav icon (owner, 2026-10-08, Q1558: "make sure the icon
  // matches that page"), the same circle on every empty page.
  const Icon = navIconFor(isPosted ? "/posts" : "/jobs");
  return (
    <div className="flex-1 min-h-full flex">
      <EmptyState
        icon={Icon}
        title={title}
        body={body}
        bodyLines={MAIN_TAB_EMPTY_BODY_LINES}
        action={
          /* WHEN WE KNOW WHERE THE ITEMS ARE, GO THERE.
             The body line has named them since this component was written
             ("Nothing under needs you — but you have 3 in Scheduled") but the
             only button on the panel pointed the other way, at Post a Job — so
             a reader was told exactly where their work was and handed a
             control that went somewhere else. Naming a place is not the same
             as offering it.

             The page now OPENS on the first bucket with items (owner,
             2026-10-08; JobListPage), so this pointer covers a bucket that
             empties later, or a link that named an empty one. */
          /* A SEARCH MISS IS NOT A BUCKET MISS. With a query active the body
             says "no jobs match your search", but the jump button below read
             the PRE-search bucket counts and offered "Show Waiting (2)" —
             tapping it switched bucket with the query still applied, landed
             on another zero, and offered the next bucket: a treadmill that
             never reaches the two jobs it promised (measured 2026-09-07 on
             /posts?q=zzz-nomatch). The one action that ends a search miss
             is clearing the search. */
          /* With matches in another bucket the jump is safe again: it reads
             the SEARCH counts, so it lands on the matches it names. */
          /* V-130: a Helpr with done Working jobs who opened Posted's Done is taken to the jobs they did. Only a job
             they were hired on and finished counts: an application never hired would open an empty Working > Done. */
          bankPending ? (
            <>
              <HideSectionCreateFab />
              <Button type="button" variant="outline" onClick={ageGate("post", () => onNavigate("/post-job"))} {...ageGatedProps("post")}>
                {wordInLang("jw.bankPendingPostAnother", "Post another job")}
              </Button>
            </>
          ) : quotesEmpty ? (
            /* V-124: the first-timer who came for quotes gets the button that asks; Post a job stays next to it. */
            <>
              <HideSectionCreateFab />
              <BarkPillButton onClick={ageGate("post", () => onNavigate(ASK_FOR_QUOTES_PATH))} {...ageGatedProps("post")}>
                {wordInLang("jw.quotesAskButton", "Ask for quotes")}
              </BarkPillButton>
              <Button type="button" variant="outline" onClick={ageGate("post", () => onNavigate("/post-job"))} {...ageGatedProps("post")}>
                {wordInLang("jw.quotesEmptyPostJob", "Post a job")}
              </Button>
            </>
          ) : bucketEmpty && workingDoneCount > 0 ? (
            <BarkPillButton onClick={() => onNavigate("/jobs?tab=working&filter=done")}>
              {wordInLang("jw.emptyDoneWorking", "See jobs you've done")}
            </BarkPillButton>
          ) : hasSearch && searchJumpTo && onSelectStatusFilter ? (
            <BarkPillButton onClick={() => onSelectStatusFilter(searchJumpTo.key)}>
              {wordInLang("jw.empty.show", `Show ${searchJumpTo.label} (${searchMatchCounts?.[searchJumpTo.key] ?? 0})`, { label: searchJumpTo.label, n: searchMatchCounts?.[searchJumpTo.key] ?? 0 })}
            </BarkPillButton>
          ) : hasSearch && onClearSearch ? (
            <BarkPillButton onClick={onClearSearch}>{clearSearchLabel()}</BarkPillButton>
          ) : !isLiveEmpty && jumpTo && onSelectStatusFilter ? (
            <BarkPillButton onClick={() => onSelectStatusFilter(jumpTo.key)}>
              {wordInLang("jw.empty.show", `Show ${jumpTo.label} (${statusCounts?.[jumpTo.key] ?? 0})`, { label: jumpTo.label, n: statusCounts?.[jumpTo.key] ?? 0 })}
            </BarkPillButton>
          ) : (
            // Posted's own "Post a job" is the create: the floating one steps aside (owner via the lead, 11-08).
            /* JOB-217: on the empty Working tab people actually see, two more ways to get work under Browse jobs. */
            <>{isPosted && <HideSectionCreateFab />}{ctaButton}{!isPosted && isLiveEmpty && userId && <EmptyJobsWaysOut userId={userId} onNavigate={onNavigate} />}</>
          )
        }
      />
    </div>
  );
}

/** JOB-212: the failed-refresh line over a list with cards, beside the empty state the page imports from here. */
export { ListRefreshFailed } from "./ListRefreshFailed";

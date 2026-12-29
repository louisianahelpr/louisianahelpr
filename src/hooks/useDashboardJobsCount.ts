import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { jobSearchOr } from "@/lib/browseSearch";
import { earlyAccessDelayMs } from "@/lib/earlyAccess";
import { jobWhenRange } from "@/lib/jobWhenFilter";
import { todayYmd } from "@/lib/jobDate";
import { categoriesForFilter } from "@/lib/jobCategoryGroups";

// True total of jobs matching the current Browse filters — NOT "how many
// have loaded into memory so far."
//
// The list feed (useDashboardData) is paginated via useInfiniteQuery, so
// `filteredJobs.length` (useDashboardFilters) only counts rows the
// infinite-scroll has fetched into `allJobs` up to this point. The map
// (BrowseMap.tsx) fetches every open job in ONE unpaginated RPC and reports
// `visibleJobs.length`, which is already a true total — so the two headers
// disagreed (owner: "13 jobs" on the list vs "14 Jobs" on the map). Rather
// than change the map to a paginated-style count, this hook gives the list
// its own true total via a `count: "exact", head: true` query against the
// same `open_jobs_browse` view, reapplying the filters that translate
// cleanly to SQL.
//
// Applied/blocked exclusion (added for B1): the list feed hides jobs the
// viewer already applied to (useDashboardData.ts) and jobs from blocked
// posters, but this count used to query the view WITHOUT those culls — so
// after applying to the one job matching your filters, the header read
// "1 job" over a list that correctly said "Nothing today," and the map pin
// stayed. The applied/blocked sets are already computed in
// useDashboardData's per-user context fetch, so the caller threads them
// down here (as arrays) and we reproduce the same `NOT IN (...)` cull with
// NO extra round-trip. Guarded to non-empty AND small sets (<= MAX_EXCLUDE)
// so a viewer who has applied to hundreds of jobs can't blow the request
// URL length — beyond that we fall back to the documented over-count.
//
// KNOWN GAP (documented, not a bug): a few of useDashboardFilters'
// predicates have no server-side equivalent here and are intentionally NOT
// reproduced —
//   - `matchAvailability` — scores against the helper's saved weekly
//     availability slots, which isn't a column on the view.
//   - the "Nearby" location-string fallback (no precise coords on the
//     masked view) — only the haversine-radius branch is server-expressible,
//     and that needs the viewer's resolved coordinates, so it's skipped here.
// Net effect: when either gap applies, this count can run slightly HIGH
// (a small over-count), never low — it never reports fewer jobs than are
// actually visible, which was the original bug.

// Cap on how many ids we inline into a `NOT IN (...)` filter. PostgREST puts
// the list in the query string; an unbounded set would eventually exceed the
// URL length limit. A viewer who has applied to more than this many open jobs
// is well past the point the over-count matters.
const MAX_EXCLUDE = 200;
export interface DashboardJobsCountFilters {
  userId?: string | null;
  selectedCategory: string | null;
  searchQuery: string;
  minBudget: string;
  maxBudget: string;
  urgentOnly: boolean;
  boostedOnly: boolean;
  expiresWithin: string;
  /** Board 24 "When" ("" | "today" | "next7"), the same value the list filters on. */
  jobWhen?: string;
  /** Same resolver output useDashboardFilters/useDashboardData use — keeps this layer in sync with both. */
  earlyAccessTier: string | null;
  /** False when the memberships switch is off: no early-access wait (owner 2026-10-27). */
  membershipsOn?: boolean;
  /**
   * Ids of jobs the viewer has already applied to, and user-ids of posters the
   * viewer has blocked — both already fetched by useDashboardData and threaded
   * down so this count excludes exactly what the feed excludes. Sorted arrays
   * (not Sets) so they hash stably into the query key.
   */
  appliedJobIds: string[];
  blockedUserIds: string[];
  /**
   * Ids the viewer swiped away with "Not interested" (localStorage
   * `helpr_dismissed_jobs`). The feed has always hidden these; this count did
   * not, which is the 2026-09-19 "map shows 7 jobs, list shows 4" report —
   * the list had three dismissed jobs culled out from under a header and a
   * map that still counted them. Purely client-side state, so it can only
   * arrive here by being threaded down. See
   * `src/pages/home/viewerFeedExclusions.ts`.
   */
  dismissedJobIds: string[];
  /**
   * The "Only saved jobs" toggle: `null` when it is OFF, otherwise the ids to
   * restrict to. An EMPTY array means the toggle is ON and nothing is saved —
   * the honest count is 0, NOT "unfiltered" (collapsing those two is exactly
   * how a list-only filter starts lying in the header again).
   */
  savedOnlyJobIds: string[] | null;
}

/**
 * The count itself (B90, 11-01: exported so Home's Jobs card counts "open near you" with Browse's own rules, the same
 * read, no second copy of the filters). Same contract as the hook's queryFn.
 */
export async function fetchDashboardJobsCount(filters: DashboardJobsCountFilters): Promise<number> {
  const {
    userId, selectedCategory, searchQuery, minBudget, maxBudget,
    urgentOnly, boostedOnly, expiresWithin, jobWhen = "", earlyAccessTier, membershipsOn = true,
    appliedJobIds, blockedUserIds, dismissedJobIds, savedOnlyJobIds,
  } = filters;
  const now = new Date();
  // Louisiana's day, as the list reads it (useDashboardFilters).
  const todayLocalDate = todayYmd();

  // "Only saved jobs" with an empty set is a real answer, zero (see the in() below).
  if (savedOnlyJobIds !== null && savedOnlyJobIds.length === 0) return 0;

  // Q2408: built twice at most. date_window_end is newer than the deploy that may serve this build
  // (BROWSE_VIEW_COLUMNS_AHEAD_OF_DB): a database without it refuses the count (a HEAD read has no body, so the 400 is
  // all there is), and the count is asked once more without the window terms, exactly as before the window existed.
  const build = (withWindow: boolean) => {
  let query = supabase
    .from("open_jobs_browse")
    .select("id", { count: "exact", head: true })
    .neq("payment_status", "abandoned")
    // Same past-due date_needed cull useDashboardFilters applies
    // unconditionally (no flexible/recurring exemption at this layer —
    // that exemption is applied earlier, in useDashboardData, before
    // useDashboardFilters even sees the row).
    // Q2408: a window job ("any day Nov 4-10") counts until its LAST day (date_window_end).
    .or(`date_needed.is.null,date_needed.gte.${todayLocalDate}${withWindow ? `,date_window_end.gte.${todayLocalDate}` : ""}`)
    // …and the EXPIRY cull the list applies too
    // (useDashboardData: `!j.expires_at || new Date(j.expires_at) > now`).
    // This filter was missing here, so the header counted expired
    // listings the feed below it had already dropped — "15 jobs" over 13
    // cards. A count that disagrees with the thing it counts is worse
    // than no count.
    .or(`expires_at.is.null,expires_at.gt.${now.toISOString()}`);

  // Early access applies to EVERY viewer, guests included — there is no
  // exemption any more (owner, 2026-09-01: the guest exemption was the
  // log-out bypass). Redundant with the server gate in
  // `public.early_access_cutoff()`; kept so the count matches the list it
  // counts during the db-deploy window.
  query = query.lte("created_at", new Date(Date.now() - earlyAccessDelayMs(earlyAccessTier, membershipsOn)).toISOString());
  if (userId) query = query.neq("customer_id", userId);
  // Exclude the jobs the feed itself hides (see the header comment): jobs
  // the viewer applied to, and jobs from posters they blocked. Only when
  // the set is non-empty (PostgREST rejects an empty `in.()`) and small
  // enough to inline safely. Ids are uuids, so no quoting/escaping needed.
  if (appliedJobIds.length > 0 && appliedJobIds.length <= MAX_EXCLUDE) {
    query = query.not("id", "in", `(${appliedJobIds.join(",")})`);
  }
  if (blockedUserIds.length > 0 && blockedUserIds.length <= MAX_EXCLUDE) {
    query = query.not("customer_id", "in", `(${blockedUserIds.join(",")})`);
  }
  // "Not interested" — same cull, same guard rails as applied/blocked.
  if (dismissedJobIds.length > 0 && dismissedJobIds.length <= MAX_EXCLUDE) {
    query = query.not("id", "in", `(${dismissedJobIds.join(",")})`);
  }
  // "Only saved jobs". A non-null empty set is a real answer — zero — and
  // must short-circuit: PostgREST rejects an empty `in.()`, and treating
  // it as "no filter" would print the whole board's count over an empty
  // list, which is the exact lie this hook exists to stop.
  if (savedOnlyJobIds !== null) {
    // Past MAX_EXCLUDE we fall back to the documented over-count rather
    // than blow the request URL — same trade as the exclusions above.
    if (savedOnlyJobIds.length <= MAX_EXCLUDE) {
      query = query.in("id", savedOnlyJobIds);
    }
  }
  // A group id (the filter sheet's 8 groups) counts every category in the
  // group, the same rule the list applies (categoryFilterMatches); an old
  // single-category value counts that one. Cast: `category` is a narrow
  // generated enum; the filter value is free-text state from the URL/UI.
  if (selectedCategory) query = query.in("category", categoriesForFilter(selectedCategory) as never);
  if (minBudget) query = query.gte("budget", parseFloat(minBudget));
  if (maxBudget) query = query.lte("budget", parseFloat(maxBudget));
  if (urgentOnly) query = query.eq("is_urgent", true);
  if (boostedOnly) query = query.gt("boost_expires_at", now.toISOString());
  const searchOr = jobSearchOr(searchQuery);
  if (searchOr) {
    // Q2350: a quoted value, so a comma or ")" in the search cannot break the `.or()` list (src/lib/postgrestIlike.ts).
    // The category a job sits under matches too ("yard" counts "Yard work", A2-C22), and the town and parish on the
    // card (JOB-002), as the list does: /search's own predicate (jobSearchOr).
    query = query.or(searchOr);
  }
  if (expiresWithin) {
    const hoursMap: Record<string, number> = { "24h": 24, "3d": 72, "7d": 168 };
    const hours = hoursMap[expiresWithin];
    query = query.not("expires_at", "is", null);
    if (hours) {
      const threshold = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
      query = query.lte("expires_at", threshold);
    }
  }

  const whenRange = jobWhenRange(jobWhen);
  // Q2408: a window job matches when any of its days is in range (its first day <= to, its last day >= from),
  // the same rule as jobMatchesWhen. One .or(): date_window_end is never before date_needed (its CHECK).
  if (whenRange) {
    query = query.lte("date_needed", whenRange.to);
    query = withWindow
      ? query.or(`date_needed.gte.${whenRange.from},date_window_end.gte.${whenRange.from}`)
      : query.gte("date_needed", whenRange.from);
  }
  return query;
  };

  // `head: true` requests return no `data` body — only `count` — so the
  // count is read off the result, after unwrap() has checked its error.
  // unwrap() is what carries the HTTP status to the retry policy: a
  // refused HEAD has no body, so postgrest-js's error is `{ message: "" }`
  // with no code, and a bare `throw error` had the refused count sent
  // twice (Q1182, src/lib/queryRetry.ts).
  let result = await build(true);
  if (result.error && result.status === 400) result = await build(false);
  unwrap(result);
  return result.count ?? 0;
}

/**
 * `enabled` false while the viewer's own exclusions are still being read: they are part of the key, so a count asked
 * before them is thrown away and asked again (three HEAD reads on every /jobs load, 2026-12-29).
 */
export function useDashboardJobsCount(filters: DashboardJobsCountFilters, enabled = true) {
  const {
    userId, selectedCategory, searchQuery, minBudget, maxBudget,
    urgentOnly, boostedOnly, expiresWithin, jobWhen = "", earlyAccessTier, membershipsOn = true,
    appliedJobIds, blockedUserIds, dismissedJobIds, savedOnlyJobIds,
  } = filters;

  return useQuery({
    queryKey: [
      "dashboardJobsCount", userId, selectedCategory, searchQuery, minBudget, maxBudget,
      urgentOnly, boostedOnly, expiresWithin, jobWhen, earlyAccessTier, membershipsOn,
      appliedJobIds, blockedUserIds, dismissedJobIds, savedOnlyJobIds,
    ],
    queryFn: () => fetchDashboardJobsCount(filters),
    // A guest (no userId) never reaches the header this feeds (Dashboard.tsx
    // is an authed-only route), but the RLS-safe view still answers fine
    // without one, so `enabled` is only the caller's wait for the exclusions.
    enabled,
    staleTime: 30 * 1000,
  });
}

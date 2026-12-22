import { useState, useMemo, useCallback } from "react";
import { categoryFilterMatches } from "@/lib/jobCategoryGroups";
import { categoriesMatchingSearch } from "@/lib/jobCategories";
import { browseSearchMatches } from "@/lib/browseSearch";
import { useSearchParams } from "react-router-dom";
import { useSearchParamMirror } from "@/hooks/useSearchParamMirror";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { Database } from "@/integrations/supabase/types";
import { haversineMiles, parseNearbyFilter } from "@/lib/geo";
import { jobAreaPoint } from "@/lib/jobAreaPoint";
import { useUserLocation } from "@/hooks/useUserLocation";
import { useProfileDerivedLocation } from "@/hooks/useProfileDerivedLocation";
import { sortJobsSmart, compareJobsBySortMode } from "@/lib/smartSort";
import { displayedPayDollars } from "@/lib/jobDisplayPay";
import { earlyAccessDelayMs, resolveEarlyAccessTier } from "@/lib/earlyAccess";
import { useMembershipsOn } from "@/hooks/useMembershipsOn";
import type { MapJobFilterInput } from "@/components/browseMap/mapFilter";
import { useDashboardJobsCount } from "@/hooks/useDashboardJobsCount";
import { jobMatchesWhen, jobWhenRange } from "@/lib/jobWhenFilter";
import { useDaysOff } from "@/hooks/useDaysOff";
import { everyDayOff, jobLastDay } from "@/lib/jobDateWindow";
import { isJobExcludedForViewer, type ViewerFeedExclusions } from "@/pages/home/viewerFeedExclusions";

/**
 * Extra miles a job placed only by its parish gets in a radius filter (see the Nearby filter below). 40: Cameron's
 * centre in parishCentroids.ts (-93.17) is about 37 miles from the parish's west end at the Sabine River (~-93.84),
 * the widest spread found, so a job really within the radius is not hidden for being placed at its parish centre.
 */
const APPROX_SLACK_MI = 40;

// Persisted browse-feed sort key. Stored in localStorage so a helper's
// pick survives reloads; defaults to "smart" the very first time the
// browse feed is opened so signal-ranked jobs surface before time-only.
const BROWSE_SORT_STORAGE_KEY = "helpr_browse_sort";
const DEFAULT_BROWSE_SORT = "smart";

function readPersistedSort(): string {
  if (typeof window === "undefined") return DEFAULT_BROWSE_SORT;
  try {
    const stored = window.localStorage.getItem(BROWSE_SORT_STORAGE_KEY);
    return stored && stored.length > 0 ? stored : DEFAULT_BROWSE_SORT;
  } catch {
    // localStorage can throw in Safari private mode / sandboxed contexts;
    // fall back to the smart default rather than crash the dashboard.
    return DEFAULT_BROWSE_SORT;
  }
}

function writePersistedSort(value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BROWSE_SORT_STORAGE_KEY, value);
  } catch {
    // Same fallback — silently ignore write failures.
  }
}

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

interface UseDashboardFiltersOptions {
  allJobs: EnrichedJob[];
  userId?: string;
  profile: Profile | null;
  /**
   * The viewer's own tier. No longer read by this hook — the poster-tier lift
   * it used to gate is a bounded term in `smartScore` now, applied for every
   * viewer alike — but callers still pass it and the field is kept so the
   * option shape stays stable. Do not reintroduce viewer-gated ranking here.
   */
  helprTier?: string | null;
  helperAvailability: { day_of_week: number; is_available: boolean; start_time: string; end_time: string }[];
  /**
   * The VIEWER's platform commission percent — the same value the feed passes
   * to `JobPrice` as `effectiveFee`. Required because the "Highest pay" /
   * "Lowest pay" modes order by the take-home figure the card renders, and
   * that figure depends on the viewer's tier. See `jobDisplayPay.ts`.
   */
  effectiveFee: number;
  /**
   * The viewer's applied-to job ids and blocked-poster user-ids, straight from
   * useDashboardData's per-user context fetch. The feed hides these rows;
   * threading them here lets the header count (useDashboardJobsCount) exclude
   * exactly the same rows instead of over-counting an applied job (B1).
   * Optional: a guest (DashboardGuest) has neither, so both default to empty.
   */
  appliedJobIds?: Set<string>;
  blockedUserIds?: Set<string>;
  /**
   * Jobs the viewer swiped away with "Not interested" (localStorage
   * `helpr_dismissed_jobs`). This cull used to live ONLY in BrowseTasksFeed,
   * which meant `filteredJobs` — the set the header falls back to counting,
   * and the set the map is supposed to agree with — still contained them.
   * Owner, 2026-09-19: "map shows 7 jobs. list shows 4."
   * See `src/pages/home/viewerFeedExclusions.ts`.
   */
  dismissedJobIds?: ReadonlySet<string>;
  /**
   * "Only saved jobs": `null`/omitted = the toggle is off; a set = show only
   * those ids. An EMPTY set means the toggle is on and nothing is saved.
   * Also previously list-only, for the same reason.
   */
  savedOnlyJobIds?: ReadonlySet<string> | null;
  /**
   * Every job id the viewer saved, whether or not the toggle is on (Q1739).
   * The bookmark's count is how many of these are still shown to the viewer
   * (`savedShownCount`), not how many were ever saved.
   */
  savedJobIds?: ReadonlySet<string>;
  /**
   * FTU-0357: turns "Only saved jobs" off. It lives in the caller's state, so Clear all reaches it through this.
   */
  onClearSavedOnly?: () => void;
}

const EMPTY_ID_SET: ReadonlySet<string> = new Set();
const NO_DAYS: readonly string[] = [];

/** The filters a view stands on, as one comparable string (JOB-037). */
const filterKeyOf = (read: (key: string) => string): string =>
  ["q", "cat", "min", "max", "loc", "exp", "when", "avail", "boost", "urgent"].map((k) => read(k).trim()).join("\u0000");

export function useDashboardFilters({ allJobs, userId, profile, helperAvailability, effectiveFee, appliedJobIds = EMPTY_ID_SET as Set<string>, blockedUserIds = EMPTY_ID_SET as Set<string>, dismissedJobIds = EMPTY_ID_SET, savedOnlyJobIds = null, savedJobIds = EMPTY_ID_SET, onClearSavedOnly }: UseDashboardFiltersOptions) {
  // The live viewer-exclusion object the list filters with — same fields, same
  // values the header count is keyed on and the map is handed.
  const viewerExclusions = useMemo<ViewerFeedExclusions>(
    () => ({ appliedJobIds, blockedUserIds, dismissedJobIds, savedOnlyJobIds }),
    [appliedJobIds, blockedUserIds, dismissedJobIds, savedOnlyJobIds],
  );
  // Browse state lives in the URL, not only in React state.
  //
  // It used to be plain `useState`, which made every history entry for the
  // browse feed IDENTICAL: filter to Yard work near you, open a job, tap back,
  // and the feed rebuilt from scratch with no category, no search, no budget —
  // the "everything is all over the place" report. A history entry has to
  // carry the view it represents, so each durable filter is mirrored into
  // `?…` and re-read when the browser pops back to that entry.
  //
  // The writes are `replace: true`: choosing a filter refines the entry you're
  // already on rather than minting a new one (otherwise Back would step
  // backwards through every chip tap before leaving the page). Sort is
  // deliberately NOT here — it is a lasting preference, persisted in
  // localStorage across sessions, not a property of one history entry.
  const [searchParams] = useSearchParams();
  const param = (key: string) => searchParams.get(key) ?? "";
  const [searchQuery, setSearchQuery] = useState(() => param("q"));
  const [selectedCategory, setSelectedCategory] = useState<string | null>(
    () => searchParams.get("cat"),
  );
  const [minBudget, setMinBudget] = useState(() => param("min"));
  const [maxBudget, setMaxBudget] = useState(() => param("max"));
  const [locationFilter, setLocationFilter] = useState(() => param("loc"));
  const [sortBy, setSortByRaw] = useState<string>(() => readPersistedSort());
  const setSortBy = useCallback((next: string) => {
    setSortByRaw(next);
    writePersistedSort(next);
  }, []);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The search field starts open when the entry carries a query, so a
  // restored search is visible and editable rather than silently applied.
  const [searchOpen, setSearchOpen] = useState(() => !!param("q"));
  const [expiresWithin, setExpiresWithin] = useState(() => param("exp"));
  // Board 24 "When": which day the job is on (jobWhenFilter.ts).
  const [jobWhen, setJobWhen] = useState(() => param("when"));
  const [matchAvailability, setMatchAvailability] = useState(() => param("avail") === "1");
  // JOB-251: days marked off on Schedule. Read only while the filter that uses them is on.
  const daysOff = useDaysOff(userId, matchAvailability).data ?? NO_DAYS;
  const [boostedOnly, setBoostedOnly] = useState(() => param("boost") === "1");
  const [urgentOnly, setUrgentOnly] = useState(() => param("urgent") === "1");

  // JOB-037: a saved search opens Browse with `new=<when the member last looked>`. The New marks describe that search as
  // it opened, so they (and the param) go once any filter moves.
  const [newFor, setNewFor] = useState(() => ({ raw: param("new"), key: filterKeyOf(param) }));
  const filterKey = filterKeyOf((k) => ({
    q: searchQuery.trim(), cat: selectedCategory ?? "", min: minBudget, max: maxBudget, loc: locationFilter, exp: expiresWithin,
    when: jobWhen, avail: matchAvailability ? "1" : "", boost: boostedOnly ? "1" : "", urgent: urgentOnly ? "1" : "",
  } as Record<string, string>)[k] ?? "");
  const newSinceAt = newFor.key === filterKey ? Date.parse(newFor.raw) : NaN;
  const newSince = Number.isFinite(newSinceAt) ? newSinceAt : null;

  // ── URL ⇄ state ─────────────────────────────────────────────────────────
  // See useSearchParamMirror for the rationale: a history entry has to carry
  // the view it represents, or Back rebuilds the feed unfiltered.
  useSearchParamMirror(
    {
      q: searchQuery.trim(),
      cat: selectedCategory ?? "",
      min: minBudget,
      max: maxBudget,
      loc: locationFilter,
      exp: expiresWithin,
      when: jobWhen,
      avail: matchAvailability ? "1" : "",
      boost: boostedOnly ? "1" : "",
      urgent: urgentOnly ? "1" : "",
      new: newSince !== null ? newFor.raw : "",
    },
    (read) => {
      setNewFor({ raw: read("new"), key: filterKeyOf(read) });
      setSearchQuery(read("q"));
      if (read("q")) setSearchOpen(true);
      setSelectedCategory(read("cat") || null);
      setMinBudget(read("min"));
      setMaxBudget(read("max"));
      setLocationFilter(read("loc"));
      setExpiresWithin(read("exp"));
      setJobWhen(read("when"));
      setMatchAvailability(read("avail") === "1");
      setBoostedOnly(read("boost") === "1");
      setUrgentOnly(read("urgent") === "1");
    },
    "dashboard-filters",
  );

  const nearbyMiles = parseNearbyFilter(locationFilter);
  // JOB-019: bumping the attempt re-asks for the location ("Try again" on the feed's no-location line).
  const [locAttempt, setLocAttempt] = useState(0);
  const retryLocation = useCallback(() => setLocAttempt((n) => n + 1), []);
  const userLoc = useUserLocation(nearbyMiles !== null, "location", locAttempt);
  // FTU-0355: distances on Browse before any Distance chip, from the profile (no device prompt).
  const profileLoc = useProfileDerivedLocation(profile);

  /**
   * A radius is selected but we have no viewer coordinates to measure from —
   * permission denied, still resolving, or geolocation unavailable. The feed
   * deliberately keeps every job in that case (a denied permission must not
   * empty the browse surface), which means the radius is genuinely NOT being
   * applied, and no part of the UI may say otherwise.
   *
   * This exists because the toolbar used to print "Filtered Results" over an
   * unfiltered feed. Silently doing nothing is a bug; announcing that you did
   * it is a lie to the user, and the announcement is what made BD-001 hard to
   * notice — the screen looked like it was working.
   */
  const nearbyUnavailable = nearbyMiles !== null && userLoc.status !== "ready";
  // The radius is actually narrowing the feed. Every piece of copy that words
  // a distance result ("That's everything nearby.", "Widen to 25 mi") reads
  // this, never the raw radius: before location is shared a picked 5 mi keeps
  // every job, and the end card said "nearby" over a job 58.8 mi away (A2-B5).
  const nearbyApplied = nearbyMiles !== null && !nearbyUnavailable;
  // The radius DID run, but from a parish centroid derived from the signup ZIP
  // rather than a device fix (see useUserLocation's fallback chain). Callers
  // must not quote a small mileage off this as though it were measured — it is
  // parish-scale. Same principle as `nearbyUnavailable`: the UI never claims
  // more precision than it has (BD-001).
  const nearbyApproximate =
    nearbyMiles !== null && userLoc.status === "ready" && userLoc.approximate;

  /**
   * True when a predicate that ONLY exists client-side is actually removing
   * jobs — an applied radius (approximate or not), or the availability match.
   * Neither has a server-side equivalent in useDashboardJobsCount, so while
   * either is on, that count describes a different set from the rendered one.
   */
  // JOB-016: the price filter compares the take-home the card prints, which the server count cannot, so it steps aside.
  const clientOnlyNarrowing =
    nearbyApplied || matchAvailability || Boolean(minBudget || maxBudget);

  // Budget is ONE filter even though it occupies two state slots: the sheet's
  // budget bands ("$50 – $150") write min AND max together, so counting them
  // separately made a single tapped chip report "2 filters active" in the
  // badge, the sheet subtitle, and the "Filtered · N active" eyebrow.
  // A typed search query counts as one active filter too — otherwise
  // `hasFilters` (which DOES factor in search) and `activeFilterCount`
  // (which didn't) disagreed, and the "Filtered · N active" eyebrow could
  // read "Filtered · 0 active" while a search query was the only thing
  // filtering the feed.
  // `nearbyUnavailable ? "" : locationFilter` — a radius with no coordinates
  // behind it is NOT an active filter, because it is provably changing
  // nothing. Counting it lit the Filters badge and printed "Filtered · N
  // active" over a feed in which every job had been kept — the same lie
  // `nearbyUnavailable` above exists to prevent, just told by a different
  // control. The chip stays visibly selected inside the sheet, beside the
  // message saying why it is not applied; that is the one place the user can
  // still see what they picked.
  const activeFilterCount = [selectedCategory, minBudget || maxBudget, nearbyUnavailable ? "" : locationFilter, expiresWithin, jobWhen, matchAvailability ? "on" : "", boostedOnly ? "on" : "", urgentOnly ? "on" : "", searchQuery ? "on" : "",
    // FTU-0357: "Only saved jobs" narrows the list too, so it lights the badge and Clear all.
    savedOnlyJobIds !== null ? "on" : ""].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0;

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedCategory(null);
    setMinBudget("");
    setMaxBudget("");
    setLocationFilter("");
    setExpiresWithin("");
    setJobWhen("");
    setMatchAvailability(false);
    setBoostedOnly(false);
    setUrgentOnly(false);
    onClearSavedOnly?.();
  };

  // Smart-sort proximity input — reuse the helper's coords ONLY when the
  // location filter has already prompted-and-resolved them. We never
  // trigger the OS location prompt just for sort ranking; if coords
  // aren't already known the smart score falls back to recency + budget
  // + urgency, which still ranks well without the proximity bonus.
  const helperLocationForSort = useMemo(
    () => (userLoc.status === "ready" ? { lat: userLoc.lat, lng: userLoc.lng } : null),
    [userLoc],
  );

  // A job whose poster deleted their account survives with `customer_id` NULL —
  // 20260901033011 anonymises rather than deletes, so the job stays as a
  // financial record. It must not stay BROWSABLE. The escrow may still be
  // funded, but there is nobody left to answer a question, approve the work or
  // release the money, so an application to it could never be acted on.
  //
  // Discovery only. Anyone already attached to the job — the assigned helper,
  // their activity feed, admin — still sees it, because hiding an in-flight job
  // from the person working it would strand them and their payout. Everything
  // downstream in this hook derives from this list, so the rule holds for the
  // feed, the smart ranking, the map and the nearby row without being restated.
  const browsableJobs = useMemo(() => allJobs.filter((j) => !!j.customer_id), [allJobs]);

  // When sorting by Smart we pre-rank the prefiltered list with the
  // composite score so the per-pair comparator below can fall back to
  // "earlier index wins" (i.e. preserve the smart order) on ties. The
  // global priorities (urgent / boost / parish / poster-sub) still
  // override that, which keeps Smart consistent with the other modes.
  const smartIndexByJobId = useMemo(() => {
    if (sortBy !== "smart") return null;
    const ranked = sortJobsSmart(browsableJobs, helperLocationForSort);
    const map = new Map<string, number>();
    ranked.forEach((j, i) => map.set(j.id, i));
    return map;
  }, [sortBy, browsableJobs, helperLocationForSort]);

  // The tier the early-access gate runs at — resolved from the PROFILE with
  // the shared resolver (null expiry = active, the tierFeePercent
  // convention), so this client gate and the SQL cutoff in useDashboardData
  // grade the same tier. It used to read `helprTier` (the
  // check-pro-subscription edge result) here while the server layer derived
  // from the profile with the opposite null-expiry rule — two layers, two
  // answers. `helprTier` is no longer read by this hook at all.
  const earlyAccessTier = resolveEarlyAccessTier(
    profile?.subscription_tier,
    profile?.subscription_expires_at,
  );
  // Memberships off: no early-access wait for anyone (owner 2026-10-27).
  const membershipsOn = useMembershipsOn();

  // Local "YYYY-MM-DD" for today — used to hide past-dated jobs. Built from
  // local date parts (not toISOString, which is UTC and would flip the day
  // near midnight for US timezones).
  const todayLocalDate = useMemo(() => {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${m}-${day}`;
  }, []);

  const whenRange = useMemo(() => jobWhenRange(jobWhen), [jobWhen]);
  const searchCategories = useMemo<string[]>(() => categoriesMatchingSearch(searchQuery), [searchQuery]);

  const filteredJobs = useMemo(() => browsableJobs
    .filter((job) => {
      if (userId && job.customer_id === userId) return false;
      // EVERY viewer-local cull (applied, blocked, dismissed, saved-only), at
      // RENDER, through the ONE predicate the map also calls, from the SAME
      // live object the header count is keyed on. See viewerFeedExclusions.ts.
      //
      // The applied cull used to run inside useDashboardData's queryFn, baked
      // into the fetched (and persisted) page, while the count and the map read
      // the live set. Two copies of "applied", taken at different moments: on
      // prod 2026-10-05 a reload restored a page fetched under the optimistic
      // applied set next to a context snapshot from before the apply, so the
      // list said "Nothing today" while the header said "1 job" and the map
      // pinned it (edge logs: the count went out with `id=not.in.(<old job>)`
      // only). Read here, from the live set, the three cannot disagree.
      if (isJobExcludedForViewer(job, viewerExclusions)) return false;
      // Drop stale posts whose needed date has already passed — a job
      // wanted yesterday is noise in the browse feed. date_needed is a
      // "YYYY-MM-DD" date string, so a lexicographic compare against
      // today's local date is correct and timezone-safe. Unparseable /
      // empty values are kept (better to show than silently hide).
      // Q2408: a window job ("any day Nov 4-10") is past only once its LAST day is.
      const lastDay = jobLastDay(job);
      if (lastDay && lastDay.slice(0, 10) < todayLocalDate) return false;
      if (boostedOnly && !job.isBoosted) return false;
      if (urgentOnly && !job.is_urgent) return false;
      // The category it sits under counts too ("yard" finds "Yard work", A2-C22), and so does the town on the card
      // (JOB-002: "Houma" finds Houma jobs), the same fields the count and the map ask for (browseSearchMatches).
      if (searchQuery && !browseSearchMatches(job, searchQuery, searchCategories)) return false;
      // A group id (the filter sheet's 8 groups) or one legacy category value.
      if (!categoryFilterMatches(selectedCategory, job.category)) return false;
      // JOB-016 / FTU-0354: "Filter by what the job pays." compares the take-home on the card (in whole dollars, like the slider), the same
      // figure "Highest pay" sorts by, never the posted price.
      if (minBudget || maxBudget) {
        const pay = Math.floor(displayedPayDollars(job, effectiveFee));
        if (minBudget && pay < parseFloat(minBudget)) return false;
        if (maxBudget && pay > parseFloat(maxBudget)) return false;
      }
      // "Nearby" radius. Three distinct cases, kept apart deliberately —
      // collapsing the last two into one `else` is what made this filter a
      // silent no-op for every logged-out visitor (BD-001).
      if (nearbyMiles !== null) {
        const jPoint = jobAreaPoint(job);
        if (userLoc.status === "ready" && jPoint) {
          // 1. The real filter. Both ends have a position, so measure.
          //    The job's is the view's 2dp-masked pair (~1.1km), which is
          //    well inside the error a phone's own fix already carries — it
          //    cannot move a job across a 5-mile boundary, let alone a 25.
          //    A job whose address never geocoded (owner bug 2026-11-10) is
          //    measured from its parish's centre instead, with APPROX_SLACK_MI
          //    of slack (the widest parish's half-width): wrongly hiding a
          //    real listing is worse than one extra card.
          const limit = jPoint.approximate ? nearbyMiles + APPROX_SLACK_MI : nearbyMiles;
          if (haversineMiles(userLoc.lat, userLoc.lng, jPoint.lat, jPoint.lng) > limit) return false;
        } else if (userLoc.status === "ready") {
          // 2. We know where the VIEWER is, but this job has no geocode and no
          //    parish we can place — geocoding failed, is still pending, or the
          //    poster deleted their account (which nulls the coordinates). We
          //    cannot measure it.
          //
          //    It is kept, not hidden: a poster whose geocode failed silently
          //    losing their listing is a worse failure than one extra card in
          //    a radius result, and it is invisible to them. The location
          //    string narrows it where the viewer has a saved location.
          const myLoc = profile?.location?.trim().toLowerCase();
          if (myLoc) {
            const jobLoc = (job.location ?? "").toLowerCase().trim();
            const near = jobLoc.length > 0 && (jobLoc.includes(myLoc) || myLoc.includes(jobLoc));
            if (!near) return false;
          }
        }
        // 3. `userLoc` is idle / loading / denied — there is no "here" to
        //    measure from, so no radius can be honest. Every job is kept, so
        //    denying the location permission leaves a usable feed rather than
        //    an empty one. What must NOT happen is the UI claiming a filter
        //    ran: `nearbyUnavailable` below is returned for exactly that, and
        //    the toolbar heading reads it.
      }
      if (expiresWithin && job.expires_at) {
        const hoursLeft = (new Date(job.expires_at).getTime() - Date.now()) / (1000 * 60 * 60);
        if (expiresWithin === "24h" && hoursLeft > 24) return false;
        if (expiresWithin === "3d" && hoursLeft > 72) return false;
        if (expiresWithin === "7d" && hoursLeft > 168) return false;
      }
      if (expiresWithin && !job.expires_at) return false;
      if (!jobMatchesWhen(job.date_needed, whenRange, job.date_window_end)) return false;
      // Subscription-tier "early access" perk — applies to ALL viewers
      // equally, signed-in or not. Free/no-tier users (and guests) see
      // brand-new jobs after a 20-minute delay; Basic shaves 5 min off, Pro
      // 10, Elite the full 20.
      //
      // There is no longer an exemption. This filter used to be skipped
      // entirely for the logged-out guest feed, on the reasoning that the
      // delay shouldn't be imposed on prospects evaluating signup. That
      // exemption WAS the bypass: any free member could sign out, or open a
      // private window, and read the same "early" jobs the perk was being
      // sold for — so the thing being charged for was free to anyone who
      // clicked Log out. Guests wait the same 20 minutes (owner, 2026-09-01).
      // This is now a redundant client pre-filter in any case: the server
      // enforces it via `public.early_access_cutoff()`.
      const jobAge = Date.now() - new Date(job.created_at).getTime();
      if (jobAge < earlyAccessDelayMs(earlyAccessTier, membershipsOn)) return false;
      // JOB-251: a day marked off on Schedule beats the weekly hours.
      if (matchAvailability && everyDayOff(job, daysOff)) return false;
      if (matchAvailability && helperAvailability.length > 0) {
        const jobDate = new Date(job.date_needed + "T12:00:00");
        const jobDow = jobDate.getDay();
        const slot = helperAvailability.find(s => s.day_of_week === jobDow);
        if (!slot || !slot.is_available) return false;
        if (job.start_time && job.start_time !== "flexible" && slot.start_time && slot.end_time) {
          if (job.start_time < slot.start_time || job.start_time > slot.end_time) return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      // An EXPLICIT sort choice (Highest pay / Lowest pay / Newest /
      // Ending soon) must dominate the visible order — the list has to
      // LOOK sorted by what the user picked. The urgent / boosted /
      // parish / poster-tier lifts below are ranking heuristics for the
      // default "smart" feed; layering them ahead of an explicit sort
      // left "Highest pay" sorting only within each priority stratum,
      // which read as the control doing nothing (2026-08-28 regression).
      if (sortBy !== "smart") return compareJobsBySortMode(a, b, sortBy, effectiveFee);
      // Boosted is the ONE true pin-to-top (owner, 2026-08-29: "that's the
      // whole point of boosted") — it's a paid placement, so it has to
      // actually place. Urgent is a badge, not a queue-jump: an urgent job
      // sorts wherever it would anyway (by post time, parish, etc. below),
      // it just gets the ⚡ label to signal it's time-sensitive.
      if (a.isBoosted && !b.isBoosted) return -1;
      if (!a.isBoosted && b.isBoosted) return 1;
      // Parish-proximity priority — jobs in the user's own parish float
      // above jobs in other parishes. Same-parish helpers can drive faster
      // and the marketplace runs faster when posts find local takers.
      // Skipped if the user hasn't set a parish on their profile.
      if (profile?.parish) {
        const aParishMatch = a.parish === profile.parish;
        const bParishMatch = b.parish === profile.parish;
        if (aParishMatch && !bParishMatch) return -1;
        if (!aParishMatch && bParishMatch) return 1;
      }
      // The poster-tier lift lives in `smartScore` now, NOT here.
      //
      // This slot used to hold a hard priority stratum: if the VIEWER held any
      // tier, every job from a subscribed poster sorted above every job from a
      // non-subscribed one — an unbounded override sitting above the smart
      // rank, so it swamped freshness, budget and distance completely. It also
      // graded any tier at all (Basic included), while `priorityPlacement` is
      // a Pro/Elite perk, and it only applied for subscribed viewers, so the
      // same feed ranked differently for two helpers looking at it side by
      // side. Now the perk is a bounded additive term inside `smartScore`
      // (POSTER_PLACEMENT_MAX_POINTS, capped below the smallest discrete
      // signal there), applied identically for every viewer, and it reaches
      // the order through `smartIndexByJobId` below.
      switch (sortBy) {
        case "smart": {
          // Use the pre-computed rank map so the comparator stays O(1).
          // Unknown ids (shouldn't happen because the map is built from
          // `allJobs`) fall to the end of the list rather than crashing.
          const ai = smartIndexByJobId?.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const bi = smartIndexByJobId?.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return ai - bi;
        }
        default: return compareJobsBySortMode(a, b, sortBy, effectiveFee);
      }
    }), [browsableJobs, userId, searchQuery, searchCategories, selectedCategory, minBudget, maxBudget, locationFilter, nearbyMiles, userLoc, expiresWithin, whenRange, earlyAccessTier, matchAvailability, helperAvailability, daysOff, sortBy, boostedOnly, urgentOnly, profile?.parish, profile?.location, smartIndexByJobId, todayLocalDate, effectiveFee, viewerExclusions, membershipsOn]);

  // The same filter state, shaped for the Browse map. The map runs its own
  // (unpaginated) fetch against a narrow PII-safe row, so it can't reuse
  // `filteredJobs` — it re-applies the predicate to its own rows. Built here
  // so there is exactly ONE place the filter state is defined; before this
  // the map ignored filters entirely and a tapped category chip changed the
  // list while the pins stayed put.
  const mapFilter = useMemo<MapJobFilterInput>(
    () => ({
      selectedCategory,
      searchQuery,
      minBudget,
      maxBudget,
      urgentOnly,
      boostedOnly,
      expiresWithin,
      whenRange,
      matchAvailability,
      nearbyMiles,
      userLoc: userLoc.status === "ready" ? { lat: userLoc.lat, lng: userLoc.lng } : null,
      // Mirrors the list's early-access gate. Without it the map leaked
      // exactly the brand-new jobs the subscription perk exists to hold back.
      earlyAccessDelayMs: earlyAccessDelayMs(earlyAccessTier, membershipsOn),
      // The map evaluates `matchAvailability` itself now (2026-09-21). It
      // needs only `date_needed` + `start_time`, which the map RPC has
      // returned since 20260823120000 — the filter was never unsupportable
      // there, just never wired up, and the map went on showing every pin
      // while the list narrowed.
      helperAvailability,
      daysOff,
      // JOB-016: the price filter compares the card's take-home, which depends on the viewer's rate.
      effectiveFee,
    }),
    [
      selectedCategory, searchQuery, minBudget, maxBudget, urgentOnly, boostedOnly,
      expiresWithin, whenRange, matchAvailability, nearbyMiles, userLoc, earlyAccessTier,
      helperAvailability, daysOff, effectiveFee,
    ],
  );

  // True total of jobs matching the current filters — not "how many the
  // infinite-scroll feed has loaded so far" (which is all `filteredJobs`
  // can honestly say, since `allJobs` is paginated). See
  // useDashboardJobsCount.ts for exactly which filters are, and are not,
  // reproduced server-side, and why.
  // Sorted arrays (not the Sets) so they hash into the count's react-query key
  // stably — a Set serializes to `{}` and would collapse every distinct set to
  // one cache entry. Sorting makes the key order-independent across refetches.
  const appliedIdsKey = useMemo(() => [...appliedJobIds].sort(), [appliedJobIds]);
  const blockedIdsKey = useMemo(() => [...blockedUserIds].sort(), [blockedUserIds]);
  const dismissedIdsKey = useMemo(() => [...dismissedJobIds].sort(), [dismissedJobIds]);
  // `null` (toggle off) must survive the trip — an empty ARRAY is a distinct,
  // meaningful state ("Only saved" on, nothing saved → the count is 0).
  const savedOnlyIdsKey = useMemo(
    () => (savedOnlyJobIds === null ? null : [...savedOnlyJobIds].sort()),
    [savedOnlyJobIds],
  );

  const { data: totalMatchingCount, isLoading: totalMatchingCountLoading } = useDashboardJobsCount({
    userId,
    selectedCategory,
    searchQuery,
    minBudget,
    maxBudget,
    urgentOnly,
    boostedOnly,
    expiresWithin,
    jobWhen,
    earlyAccessTier,
    membershipsOn,
    appliedJobIds: appliedIdsKey,
    blockedUserIds: blockedIdsKey,
    dismissedJobIds: dismissedIdsKey,
    savedOnlyJobIds: savedOnlyIdsKey,
  });

  // The saved count (Q1739): saved jobs STILL SHOWN to this viewer, read from
  // the server with the same culls as the header count and none of the
  // viewer's filters. savedJobIds.size counted closed, filled, applied-to,
  // dismissed and blocked-poster saves too, so the bookmark said 1 over a
  // saved-only feed that said "Nothing saved yet" (measured on prod
  // 2026-10-15: the one saved_jobs row is on a job open_jobs_browse no longer
  // shows). Undefined until read, so no number is shown before it is known.
  const savedAllIdsKey = useMemo(() => [...savedJobIds].sort(), [savedJobIds]);
  const { data: savedShownCount } = useDashboardJobsCount({
    userId,
    selectedCategory: null,
    searchQuery: "",
    minBudget: "",
    maxBudget: "",
    urgentOnly: false,
    boostedOnly: false,
    expiresWithin: "",
    jobWhen: "",
    earlyAccessTier,
    membershipsOn,
    appliedJobIds: appliedIdsKey,
    blockedUserIds: blockedIdsKey,
    dismissedJobIds: dismissedIdsKey,
    savedOnlyJobIds: savedAllIdsKey,
  });

  const nearbyJobs = useMemo(() => {
    const userLocation = profile?.location?.toLowerCase() || "";
    return userLocation
      ? browsableJobs
          .filter((j) => {
            // Guard the row OUT rather than coalescing to "". This comparison
            // runs in both directions, and `userLocation.includes("")` is true
            // for every string — so a null location coalesced to "" would make
            // an address-less job match EVERY nearby search instead of none.
            const loc = j.location?.toLowerCase();
            if (!loc) return false;
            return loc.includes(userLocation) || userLocation.includes(loc);
          })
          .slice(0, 5)
      : [];
  }, [allJobs, profile?.location]);

  return {
    searchQuery, setSearchQuery,
    selectedCategory, setSelectedCategory,
    minBudget, setMinBudget,
    maxBudget, setMaxBudget,
    locationFilter, setLocationFilter,
    sortBy, setSortBy,
    filtersOpen, setFiltersOpen,
    searchOpen, setSearchOpen,
    expiresWithin, setExpiresWithin,
    jobWhen, setJobWhen,
    matchAvailability, setMatchAvailability,
    boostedOnly, setBoostedOnly,
    urgentOnly, setUrgentOnly,
    activeFilterCount, hasFilters, clearFilters, newSince,
    filteredJobs, nearbyJobs, mapFilter,
    // NULL whenever a filter the server count cannot express is actually
    // narrowing the feed, which falls the header back to the rendered count.
    // useDashboardJobsCount reproduces only the predicates that translate
    // cleanly to SQL and skips the haversine radius and matchAvailability, so
    // with a 5-mile radius applied it answered 3 over a list of 1 and did not
    // move when a card left. Its own comment calls that an acceptable
    // over-count; "3 jobs match your filters" above one card is not an
    // over-count, it is a false statement about the set on screen. An
    // undercount while infinite-scroll is still loading is the lesser lie —
    // it is never more than the reader can already see.
    totalMatchingCount: clientOnlyNarrowing ? null : totalMatchingCount,
    totalMatchingCountLoading,
    savedShownCount,
    userLoc, profileLoc, nearbyMiles, nearbyUnavailable, nearbyApplied, nearbyApproximate, retryLocation,
  };
}

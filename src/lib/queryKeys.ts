/**
 * Centralized React Query key factory.
 *
 * Convention: ['domain', 'entity', ...params]
 *
 * - Every key under a domain shares the same string prefix, so a single
 *   `invalidateQueries({ queryKey: queryKeys.<domain>.all })` invalidates
 *   every related query in one call (React Query uses prefix matching).
 * - All factory functions return `as const` tuples so TypeScript can prove
 *   key shapes are stable across prefetcher / consumer / invalidator sites.
 *   Drift between a prefetcher's key and a consumer hook's key means the
 *   consumer always misses the cache — co-locating keys here removes that
 *   class of bug.
 * - Per-user keys take an explicit `userId` so one user's cache stays out
 *   of another user's on account switch.
 *
 * When adding a key: prefer extending an existing domain over inventing a
 * new top-level entry. Domains map to product areas, not data tables.
 *
 * A handful of legacy literal-array shapes (e.g. `["dashboardContext",
 * userId]`) predate this file and are still in use across the cache, so
 * the corresponding factory entries preserve those exact tuples rather
 * than re-prefixing under a shared domain string. Changing the shape
 * would invalidate every existing in-flight cache entry that uses it.
 */
export const queryKeys = {
  currentUser: {
    /** Domain-wide prefix — invalidates every currentUser-keyed query. */
    all: ["currentUser"] as const,
    byId: (userId: string | undefined | null) => ["currentUser", userId] as const,
  },
  profile: {
    all: ["profile"] as const,
    byId: (userId: string) => ["profile", userId] as const,
  },
  /**
   * Public-facing profile lookup for /user/:userId. Distinct from
   * `profile` (the signed-in user's own row) because the data shape is
   * also different — public view aggregates reviews/jobs/applications.
   */
  userProfile: {
    all: ["user-profile"] as const,
    byId: (userId: string | undefined | null) => ["user-profile", userId] as const,
  },
  /** JOB-508: when crew parts began to be approved on their own (crew_auto_approval_since). The same for everyone. */
  crewAutoApprovalSince: ["crew-auto-approval-since"] as const,
  jobs: {
    all: ["jobs"] as const,
    open: () => ["jobs", "open"] as const,
    publicDetail: (jobId: string) => ["jobs", "publicDetail", jobId] as const,
    petSummary: (jobId: string) => ["jobs", "petSummary", jobId] as const,
  },
  /**
   * Activity is FOUR keys, not one — see the header comment in
   * `useActivityData.ts`. `all` is the prefix every one of them shares, so the
   * realtime channel can invalidate the whole family in a single call.
   *
   * The two `*Detail` keys carry the id sets their fetch will look up, so a
   * detail refetches exactly when what it would ask for has changed.
   */
  activity: {
    all: ["activity"] as const,
    /** Q1180: the caller's accepts waiting on Stripe setup (job_accept_pending, own rows). Under the activity prefix so its realtime refresh covers it. */
    acceptPending: (userId: string | undefined | null) => ["activity", "acceptPending", userId] as const,
    /** Owner 2026-10-25: may the caller open a payout account yet (payout_setup_hire_allowed_for_me)? Under the activity prefix so a hire's realtime refresh re-asks. */
    payoutSetupHire: (userId: string | undefined | null) => ["activity", "payoutSetupHire", userId] as const,
    posted: (userId: string) => ["activity", "posted", userId] as const,
    /**
     * Q2812: Home's and the nav badge's LEAN posted core (only the posted jobs Home can act on; fetchLeanPostedCores).
     * Under the posted key as a prefix, so every invalidation and setQueriesData of the posted core covers it too.
     */
    postedLean: (userId: string) => ["activity", "posted", userId, "lean"] as const,
    postedDetail: (userId: string, inputs: unknown) =>
      ["activity", "postedDetail", userId, inputs] as const,
    applied: (userId: string) => ["activity", "applied", userId] as const,
    appliedDetail: (userId: string, inputs: unknown) =>
      ["activity", "appliedDetail", userId, inputs] as const,
  },
  referral: {
    all: ["referral"] as const,
    byUser: (userId: string) => ["referral", userId] as const,
  },
  /**
   * Messages inbox. `conversations` is the whole enriched thread list the
   * Messages screen renders — cached so re-entering the tab paints the last
   * known inbox instantly instead of blanking to a skeleton on every visit.
   *
   * User-scoped, and the call site sets `meta: { persist: false }`: the rows
   * carry message previews plus short-lived signed attachment URLs, neither of
   * which should sit in IndexedDB for 24h (privacy + expired thumbs). The
   * in-memory cache is what makes the revisit instant.
   */
  messages: {
    all: ["messages"] as const,
    conversations: (userId: string | undefined | null) =>
      ["messages", "conversations", userId] as const,
    /** JOB-161: has the poster written to this applicant about this job (usePosterWroteFirst). */
    posterWroteFirst: (viewerId: string | undefined | null, jobId: string | undefined | null, posterId: string | undefined | null) =>
      ["messages", "poster-wrote-first", viewerId, jobId, posterId] as const,
  },
  payoutSetup: {
    all: ["payout-setup"] as const,
    /**
     * User-scoped — the persisted React Query cache (24h IDB) would
     * otherwise rehydrate the prior user's Stripe connect status on a
     * shared device. Same goes for `methods` below.
     */
    status: (userId: string | undefined | null) => ["payout-setup", "status", userId] as const,
    methods: (userId: string | undefined | null) => ["payout-setup", "methods", userId] as const,
  },
  /**
   * Helper job history — every key under this domain is user-scoped.
   * The IDB persister keeps successful queries for 24h, so a literal
   * `["job-history"]` would survive sign-out and rehydrate into the
   * next user's session on a shared device. See removePersistedClient
   * (queryPersister.ts) for the belt-and-suspenders cleanup on signout.
   */
  jobHistory: {
    all: ["job-history"] as const,
    byUser: (userId: string | undefined | null) => ["job-history", userId] as const,
  },
  /**
   * Stripe payouts — auth-sensitive. Must include the helper's user.id
   * so a shared-device sign-out can't leak the prior user's payouts.
   */
  stripePayouts: {
    all: ["stripe-payouts"] as const,
    byUser: (userId: string | undefined | null) => ["stripe-payouts", userId] as const,
  },
  /** JOB-336: what the member was paid besides jobs (get_other_earnings_export). */
  otherEarnings: {
    byHelper: (helperId: string | undefined | null) => ["other-earnings", helperId] as const,
  },
  /**
   * payout_transfers ledger — the authoritative record of every
   * stripe.transfers.create() to a helper. User-scoped so a shared
   * device can't surface the prior helper's ledger after sign-out.
   */
  payoutTransfers: {
    all: ["payout-transfers"] as const,
    byHelper: (helperId: string | undefined | null) => ["payout-transfers", helperId] as const,
  },
  /**
   * Helper-side profile credentials (license, insurance). Keyed by
   * userId so two helpers on the same device don't share cached
   * docs/status.
   */
  credentials: {
    all: ["credentials"] as const,
    byUser: (userId: string) => ["credentials", userId] as const,
  },
  /** JOB-108: the member's saved cards (wallet-cards). */
  walletCards: {
    all: ["wallet-cards"] as const,
    byUser: (userId: string | undefined) => ["wallet-cards", userId] as const,
  },
  /** Customer's saved/favorited helpers for one-tap re-booking. */
  savedHelpers: {
    all: ["savedHelpers"] as const,
    byUser: (userId: string | undefined | null) => ["savedHelpers", userId] as const,
  },
  /**
   * Five-star streak count surfaced on the helper's earnings tab. The
   * value is read out-of-band by useHelperMilestones via the cache, so
   * the key shape MUST stay `[<prefix>, helperId]` for that getQueryData
   * lookup to hit.
   */
  helperStreak: {
    all: ["helper-five-star-streak"] as const,
    byHelper: (helperId: string | undefined | null) => ["helper-five-star-streak", helperId] as const,
  },
  /** Forward-looking 7-day schedule strip on the earnings tab. */
  helperSchedule: {
    all: ["helper-schedule-strip"] as const,
    forWindow: (
      helperId: string | undefined | null,
      startISO: string,
      endISO: string,
    ) => ["helper-schedule-strip", helperId, startISO, endISO] as const,
  },
  /** Projected weekly earnings (accepted/in-progress jobs in window). */
  earningsForecast: {
    all: ["earnings-forecast"] as const,
    forWindow: (
      helperId: string | undefined | null,
      startISO: string,
      endISO: string,
      feeFallbackPercent: number,
    ) => ["earnings-forecast", helperId, startISO, endISO, feeFallbackPercent] as const,
  },
  /** The reviews the signed-in member wrote on one job (F278 "See your review"). */
  yourReviews: {
    forJob: (userId: string, jobId: string) => ["your-reviews", userId, jobId] as const,
  },
  /** Public review wall rendered on /user/:userId. */
  publicReviewWall: {
    all: ["public-review-wall"] as const,
    byHelper: (helperId: string | undefined | null, limit: number) =>
      ["public-review-wall", helperId, limit] as const,
  },
  /** Landing-page payout ticker — public, no user param. */
  publicPayouts: {
    all: ["public-payouts-ticker"] as const,
    ticker: () => ["public-payouts-ticker"] as const,
  },
  /**
   * Dashboard slices. Each key intentionally keeps the legacy
   * `["dashboardContext", userId]`-style shape rather than re-prefixing
   * under a shared "dashboard" string — Dashboard.tsx's onSettled
   * predicate matches `q.queryKey?.[0]` against those literals, and the
   * cache is already populated with them.
   */
  dashboard: {
    context: (userId: string | undefined | null) => ["dashboardContext", userId] as const,
    jobs: (userId: string | undefined | null) => ["dashboardJobs", userId] as const,
    /** JOB-251: the days the member marked "not available" on Schedule. */
    daysOff: (userId: string | undefined | null) => ["daysOff", userId] as const,
    proTier: (userId: string | undefined | null) => ["proTier", userId] as const,
    savedSearches: (userId: string | undefined | null) => ["savedSearches", userId] as const,
    lastApplication: (userId: string | undefined | null) => ["lastApplication", userId] as const,
    savedJobs: (userId: string | undefined | null) => ["savedJobs", userId] as const,
    guestJobs: () => ["guestDashboardJobs"] as const,
    /** The guest list past its first page (useGuestJobFeed). */
    guestJobsMore: () => ["guestDashboardJobsMore"] as const,
    /** Poster names/avatars/ratings for the guest feed — a SEPARATE key so
     *  the cards can render on the job list alone and let this fill in. */
    guestJobPosters: (posterIds: string[]) =>
      ["guestDashboardJobPosters", [...posterIds].sort().join(",")] as const,
  },
  /**
   * Admin-only queries — keyed by the *admin's* user.id so two admins
   * on the same device don't share cached views, and so the persister
   * doesn't surface admin data to a non-admin who logs in afterwards.
   * These additionally opt out of disk persistence via
   * `meta: { persist: false }` at the call site for extra defense.
   *
   * `helperVerifications` and `helperVerificationActors` are keyed by
   * the AUDITED user (not the admin) because the underlying data is
   * the same regardless of which admin is looking — RLS already gates
   * SELECT, so a same-device admin handoff is the only concern, and
   * the persister's signout sweep handles that.
   */
  admin: {
    all: ["admin"] as const,
    payoutLedger: (adminId: string | undefined | null) =>
      ["admin-payout-ledger", adminId] as const,
    notificationLogs: (
      adminId: string | undefined | null,
      filters: { search: string; category: string; status: string; channel: string; page: number },
    ) => ["admin-notification-logs", adminId, filters] as const,
    notificationLogsAll: ["admin-notification-logs"] as const,
    helperVerifications: (userId: string) => ["helper-verifications", userId] as const,
    helperVerificationActors: (actorIdsKey: string) =>
      ["helper-verifications-actors", actorIdsKey] as const,
    support: (filter: string) => ["admin-support", filter] as const,
    fraudFlags: (filter: string, showResolved: boolean) =>
      ["admin-fraud-flags", filter, showResolved] as const,
  },
  /** Per-applicant helper stats computed in PostedJobsTab bulk-fetch queries. */
  helperStats: {
    // Keyed by JOB, not by coordinates: the RPC no longer accepts a probe
    // point, because a caller-supplied point and radius together were a
    // position oracle (migration 20260907051731).
    neighborCount: (helperId: string, jobId: string | undefined) =>
      ["neighbor-count", helperId, jobId] as const,
    completedCounts: (helperIdsKey: string) =>
      ["helper-completed-counts", helperIdsKey] as const,
    repeatHirePercents: (helperIdsKey: string) =>
      ["helper-repeat-hire-percents", helperIdsKey] as const,
    onTimePercents: (helperIdsKey: string) =>
      ["helper-on-time-percents", helperIdsKey] as const,
    distanceBands: (jobId: string | undefined, helperIdsKey: string) =>
      ["helper-distance-bands", jobId, helperIdsKey] as const,
    jobViewCounts: (jobIdsKey: string) =>
      ["job-view-counts", jobIdsKey] as const,
  },
  /**
   * /analytics — the Pro/Elite Advanced Analytics payload. Keyed by user AND
   * window, because the RPC's answer changes with `p_days` and a shared key
   * would serve the 90-day answer under the 365-day label.
   */
  helperAnalytics: {
    all: ["helper-analytics"] as const,
    byUser: (userId: string | undefined | null, days: number) =>
      ["helper-analytics", userId, days] as const,
  },
} as const;

/**
 * Where the "are fixture/demo jobs visible on public surfaces?" switch lives.
 *
 * THE SWITCH IS NOT IN THIS FILE ANY MORE, AND THAT IS THE FIX.
 *
 * ── What was here, and why it didn't work ───────────────────────────────────
 *
 * This module used to export `SHOW_SEED_JOBS_PUBLICLY = true` with a docstring
 * promising "flip to `false` and every public surface that reads it stops
 * showing fixtures." Measured against prod on 2026-09-01, it reached ONE of
 * the three surfaces a person can browse jobs on:
 *
 *   /jobs      `get_ranked_open_jobs(p_include_seed)`  honoured it
 *   the map    `get_open_jobs_for_map()`               `Args: never` — the RPC
 *                                                      takes no arguments, so
 *                                                      nothing could be passed
 *   dashboard  `open_jobs_browse` (view)               no `is_seed` column at
 *                                                      all (42703)
 *
 * Prod's open-job population was 20 rows, every one of them a fixture. So
 * flipping the constant would have emptied `/jobs` while leaving every fixture
 * pin on the map and every fixture card on the browse list — three surfaces
 * disagreeing, which is worse than the honest "fixtures everywhere" they show
 * today.
 *
 * ── Why the switch moved into the database ─────────────────────────────────
 *
 * 1. THIS IS A NATIVE APP. A `const` in `src/config` only changes what a
 *    shipped bundle does. Flipping it for iOS means a build, a submission and
 *    App Review; the web would flip immediately and the native app days later.
 *    "Every public surface stops showing fixtures" would be false on the
 *    surface that matters most for as long as review takes. Same reason the
 *    since-deleted `src/lib/featureFlags.ts` read its switch from the database
 *    rather than from a bundled constant.
 * 2. A CLIENT-SUPPLIED FILTER IS ONE THE CLIENT CAN DROP. That shape had just
 *    been removed from these exact three surfaces one migration earlier
 *    (20260901022522), because it was how the paid Early Access window leaked
 *    to any anon caller on `/jobs`.
 * 3. THREE CALL SITES IS THREE CHANCES TO DRIFT. The map and the dashboard
 *    list are read by `BrowseMap` and `useDashboardData`, neither of which
 *    ever knew this flag existed. A gate in the row filter is inherited by
 *    every future surface for free; a gate in three hooks is inherited by
 *    none.
 *
 * The authority is now `public.seed_jobs_hidden_publicly()`, read by all three
 * browse surfaces AND by the saved-search alert trigger, exactly as
 * `public.early_access_cutoff()` is read by all three. See migration
 * 20260901035245.
 *
 * ── How to flip it ─────────────────────────────────────────────────────────
 *
 * One statement. Takes effect on web and native at once, no release:
 *
 *     UPDATE public.platform_settings
 *        SET feature_flags = feature_flags
 *                            || '{"seed_jobs_hidden_publicly": true}'::jsonb;
 *
 * To put fixtures back, write `false` (or delete the key). The flag is named
 * for the EXCEPTION — `…_hidden_…`, not `show_…` — because every way of
 * failing to read it (key absent,
 * blob reset, no settings row, a replay onto a fresh database) has to land on
 * TODAY'S behaviour, which is fixtures visible. A `show_…` flag defaulting to
 * false would empty the public marketplace the moment the key went missing,
 * which is precisely the outcome the owner rejected when they chose to keep
 * fixtures visible while testing.
 *
 * The owner's chosen value is unchanged: fixtures are VISIBLE. The migration
 * seeds the key as `false` and never overwrites an existing value.
 *
 * Admin aggregates are deliberately NOT behind this switch — they exclude
 * `is_seed` unconditionally (migration 20260825184500), because a money figure
 * that counts fixtures is wrong at every stage, testing included.
 */

/** The `platform_settings.feature_flags` key the operator writes. */
export const SEED_VISIBILITY_FLAG_KEY = "seed_jobs_hidden_publicly";

/** The single SQL function every gated surface asks. */
export const SEED_VISIBILITY_AUTHORITY = "public.seed_jobs_hidden_publicly";

/**
 * Every surface that must consult the authority, by the SQL object that
 * implements it. `showSeedJobs.parity.test.ts` grades the migration against
 * this list, so adding a browse surface here fails the build until the SQL
 * catches up — which is the failure mode that let the map and the dashboard
 * list drift away from the flag for good.
 */
export const SEED_GATED_SURFACES = [
  // Was labelled "/jobs" until 2026-09-07, when that page was deleted. The
  // ROW STAYS: this list is what the parity test grades the migration against,
  // so dropping an entry makes the suite pass vacuously for that object (see
  // the note below about the landing teaser). And the object is still
  // reachable — get_ranked_open_jobs is granted to anon, so it can be called
  // directly whether or not a screen renders it. It simply has no client
  // caller any more (src/pages/jobs/useOpenJobsFeed.ts went with the page).
  { surface: "anon ranked-jobs RPC (no client caller)", object: "public.get_ranked_open_jobs", via: "public.seed_hidden_in_discovery" },
  { surface: "dashboard browse list", object: "public.open_jobs_browse", via: "public.seed_hidden_in_discovery" },
  { surface: "map", object: "public.get_open_jobs_for_map", via: "public.seed_hidden_in_discovery" },
  // MISSING UNTIL 2026-09-02, and the omission was the whole bug. The parity
  // test below asserts the seed gate on every surface in THIS list, so a
  // surface absent from it is not merely unchecked — it makes the suite pass
  // vacuously for the one place that is broken. `get_public_open_jobs` never
  // referenced `is_seed`, so flipping the flag at launch would have silenced
  // the three surfaces above while the anon landing teaser kept advertising
  // fixture jobs to the public. Gate added in 20260902163216.
  { surface: "landing teaser", object: "public.get_public_open_jobs" },
  { surface: "saved-search alerts", object: "public.notify_saved_searches_on_new_job" },
  // V-008 (2026-09-25): the trigger only queues; this is the one send path,
  // and it re-checks the seed gate at send time. Since 20261217110300 (JOB-027) it asks through
  // job_announceable_to, like the parish alert below (`via`).
  { surface: "saved-search alerts (queued send)", object: "public.deliver_saved_search_alert", via: "public.job_announceable_to" },
  // Q2275 (20261021042132): Declutter saved-search alerts, sent from the same sweep, skip a test item.
  { surface: "Declutter saved-search alerts (queued send)", object: "public.deliver_saved_search_item_alerts" },
  // Q225 (20260926041132): the parish-match alert queue's send path re-checks
  // the seed gate at send time, like the saved-search send above. Since
  // 20260926195608 (Q392) it asks through job_announceable_to (registered
  // below), so the parity test checks for that call instead (`via`).
  {
    surface: "parish match alert (queued send)",
    object: "public.deliver_parish_match_alert",
    via: "public.job_announceable_to",
  },
  // MISSING UNTIL 2026-09-03, and found the other way round. Every check here
  // used to discover surfaces by NAME (`public.*open_jobs*`) and ask whether
  // each was registered — which cannot see this one, or the saved-search entry
  // above it. Asking the REVERSE question instead ("what calls the gate, and is
  // it all registered?") is decidable with no false positives, and it turned
  // this up immediately: `notify_helpers_on_job_post` consults
  // `seed_jobs_hidden_publicly()` and was absent from the list.
  //
  // Nothing was visibly broken — the surface honours the gate today. The gap
  // was that the parity suite proves its claim only over registered surfaces,
  // so removing the gate from this one would have failed no test at all.
  // That is the same shape as the `get_public_open_jobs` omission above: a
  // registry that is both the test's input and its definition of correctness.
  { surface: "new-job Helpr push", object: "public.notify_helpers_on_job_post" },
  // Q1185 (20261003214350): a direct offer's accept is refused on a seed job
  // the launch switch hides, at the tap and at the deferred completion; this
  // is the one list both consult.
  { surface: "direct offer accept (tap and deferred completion)", object: "public.direct_accept_block_reason", via: "public.seed_hidden_for" },
  // MISSING UNTIL 2026-09-03, and it never had the gate at all — unlike the
  // entry above it, which was gated but unregistered. The daily per-parish
  // digest email counted fixture jobs, and at the time it was found EVERY open
  // job with a parish was a fixture (9 of 9). Flipping the launch switch would
  // have silenced all six surfaces above while this email kept telling users
  // there were jobs in their parish that they could not find anywhere.
  //
  // Found by the BEHAVIOURAL half of the discovery below ("what selects open
  // jobs?"), not the caller half ("what calls the gate?") — a feed that never
  // had a gate is invisible to a check that starts from callers of the gate.
  // That is why both halves are kept. Gate added in 20260903081713.
  { surface: "daily parish digest email", object: "public.sweep_daily_job_digest" },
  // ADDED 2026-09-07 with 20260907063128. Not a feed — the WRITE side of the
  // same switch. Every surface above HIDES fixture jobs once the flag flips;
  // this BEFORE INSERT trigger on `applications` REFUSES an apply to one, so
  // the gate governs discovery and the write path together (AR-013: six feed
  // filters were hidden in the feed and never refused at apply). It calls
  // `seed_jobs_hidden_publicly()` directly, which is why the caller-half of
  // the parity discovery found it the moment it landed.
  { surface: "apply-path refusal (write side)", object: "public.enforce_application_job_state", via: "public.seed_hidden_for" },
  // ADDED 2026-09-26 with 20260926193006 (Q392). The one predicate every job
  // announcement (instant parish push, saved-search and parish alerts) asks
  // before telling a Helpr about a job; it calls `seed_jobs_hidden_publicly()`
  // so a fixture job is never announced once the launch switch flips.
  { surface: "job announcement predicate", object: "public.job_announceable_to" },
  // ADDED 2026-10-07 with 20261007033530 (Q552, owner: "hide test profiles and
  // test jobs NOW"). The same switch hides test ACCOUNTS: one predicate (false
  // for an admin and for a test account, so the journeys between two test
  // accounts keep working) asked by the four profile read paths and, through
  // seed_review_hidden, by the reviews read policy (that policy's own guard is
  // src/test/seedSwitchHidesProfiles.test.ts; a policy is not a function).
  { surface: "test-account visibility predicate", object: "public.seed_hidden_from_caller" },
  { surface: "review visibility (reviews read policy)", object: "public.seed_review_hidden", via: "public.seed_hidden_from_caller" },
  // Discovery hides test rows from admins too (the owner browses as an admin).
  { surface: "test-account discovery predicate", object: "public.seed_hidden_in_discovery" },
  { surface: "member search by name", object: "public.search_profiles_by_name", via: "public.seed_hidden_in_discovery" },
  { surface: "public profile rows", object: "public.get_safe_profiles", via: "public.seed_hidden_from_caller" },
  { surface: "public profile stats", object: "public.get_public_profile_stats", via: "public.seed_hidden_from_caller" },
  { surface: "public profile reviews list", object: "public.get_public_profile_reviews", via: "public.seed_hidden_from_caller" },
  // Q552 (B): the write gates ask about the APPLICANT / offered Helpr, not the caller.
  { surface: "test-account carve-out by user (write gates)", object: "public.seed_hidden_for" },
  { surface: "parish activity card", object: "public.get_parish_activity", via: "public.seed_hidden_in_discovery" },
  // Shops slice 1 (20261017061155): a test account's shop is hidden from other
  // members while seeds are hidden; the shops read policy and every shops_* RPC
  // ask through this one predicate.
  // Since 20261019042744 (SH2b) the hidden / seed / standing rule lives in
  // ONE helper, shop_state_ok, which both the members' predicate and the
  // public link page's predicate call (`via`).
  { surface: "shop state rule (members and anyone with the link)", object: "public.shop_state_ok" },
  { surface: "shop visibility (shops read policy, browse, shop page)", object: "public.shop_publicly_visible", via: "public.shop_state_ok" },
  { surface: "public shop page for anyone with the link (SH2b)", object: "public.shop_link_visible", via: "public.shop_state_ok" },
  // SHO-002 (20261203154420): the shop chat RPCs' copy of shop_state_ok, with the test-shop clause relaxed only for an
  // enrolled test account (seed_hidden_for); a real member still gets shop_not_found on a test shop.
  { surface: "shop chat state rule (every shops_* chat RPC)", object: "public.shop_state_ok_for" },
  // Shops H9 (20261105230819): a test order's review stays out of every shop review reader while seeds are hidden.
  { surface: "shop review blind rule (every shop review reader)", object: "public.shop_review_public" },
] as const;

/**
 * Which Supabase RPC POSTs are READS.
 *
 * PostgREST answers every `supabase.rpc()` with a POST, so a test firewall
 * that refuses all POSTs refuses the app's reads too. On 2026-09-20 that put
 * SEVEN prod-audit explore cases into their screens' own load-failure states
 * and filed them as production defects — /jobs, the three helper-side job
 * details (`get_jobs_for_my_applications`, `get_my_pending_direct_offers`,
 * `get_safe_profiles`), /profile?tab=saved_helpers (`get_my_saved_helpers`)
 * and /admin?view=payouts (`get_payout_batches`). Worse than the false alarm:
 * a screen stuck in its error state has no controls left to press, so those
 * screens were not being explored at all.
 *
 * The rule is this codebase's own naming convention, CHECKED against the
 * database rather than assumed: on prod 2026-09-20, of every `public` function
 * named `get_ / list_ / count_ / search_ / admin_get_ / admin_list_`, exactly
 * two were VOLATILE. Both are named below and stay refused.
 *
 * Kept free of imports (no Playwright, no Supabase) so `src/test` can hold the
 * convention to account — `src/test/readNamedRpcsAreNotVolatile.test.ts` reads
 * the migrations and fails the day a read-named function is not declared
 * STABLE or IMMUTABLE.
 */

/** Read-verb prefixes on an RPC path. */
export const READ_RPC_PREFIX = /^\/rest\/v1\/rpc\/(get_|list_|count_|search_|admin_get_|admin_list_)/;

/**
 * Read-NAMED but VOLATILE, verified `pg_proc.provolatile = 'v'` on prod
 * 2026-09-20: it records something as a side effect (a rate-limited search),
 * so the name alone is not enough to let it through. The Earnings file was
 * here too until 20261229040413 declared it STABLE: it only ever read.
 */
export const READ_NAMED_BUT_VOLATILE = new Set(["search_profiles_by_name"]);

/**
 * Reads whose NAME does not follow the prefix convention, each verified
 * `pg_proc.provolatile = 's'` on prod 2026-10-19 and held STABLE/IMMUTABLE in
 * its newest migration by src/test/readNamedRpcsAreNotVolatile.test.ts. The
 * app calls each on page load or on opening a screen, so the press sweep's
 * network gate aborted them as "writes" of whatever control opened that page
 * (press-every-control 39225521269 leg 1: feature_enabled_for x15,
 * my_schedule_clashes x25, shops_browse, rentals_my_identity,
 * rentals_my_homes, shops_my_shop_id), and the screen loaded broken.
 */
export const READ_RPCS_BY_NAME = new Set([
  "feature_enabled_for",
  "feature_switches_for_me",
  "features_open_to_everyone",
  "my_schedule_clashes",
  "rentals_my_homes",
  "rentals_my_identity",
  "shops_browse",
  "shops_my_shop_id",
  "shops_own_shop_id",
  // press-every-control 39376366289 (2026-10-20, nightly-red #2353): aborted
  // as "writes" of the control that opened their page. Each verified
  // pg_proc.provolatile = 's' on prod 2026-10-21 (Builder 5).
  "admin_gift_card_paid_job_ids",
  "admin_last_activity",
  "admin_last_logins",
  "admin_stalled_job_queue",
  "admin_support_queue",
  "declutter_haul_away_state",
  "declutter_my_cart",
  "my_closed_chat_partners", // SEC-07 (20261226052633, STABLE): the inbox and the nav badge ask it on every signed-in load
  "declutter_my_offers",
  "declutter_seller_moving_sale",
  "has_pre_verification_wipe",
  // 2026-10-28 (Builder 10): STABLE (20261025162003_payout_after_hire.sql), a
  // plain SELECT. Refused, it hid Money's "Set up payouts with Stripe" from
  // every firewalled sweep, so its 320 px cut-off was never measured.
  "payout_setup_hire_allowed_for_me",
  "poster_crew_block_fee_cents",
  "rentals_browse_listings",
  "rentals_my_ended_deposits",
]);

/** True for a Supabase RPC POST a write firewall may let through as a read. */
export function isReadRpcPath(pathname: string): boolean {
  if (!pathname.startsWith("/rest/v1/rpc/")) return false;
  const name = pathname.slice("/rest/v1/rpc/".length).split("?")[0];
  if (READ_RPCS_BY_NAME.has(name)) return true;
  if (!READ_RPC_PREFIX.test(pathname)) return false;
  return !READ_NAMED_BUT_VOLATILE.has(name);
}

/**
 * A Storage SIGN request (`createSignedUrl`) is a POST, but it only issues a
 * short-lived read link to an object the caller's RLS already lets it see.
 * On 2026-09-24 both firewalls refused it: admin-views put /admin?view=credentials
 * into "Couldn't load preview", and after that spec was fixed alone, the
 * messy-input explore (run 35987833531) filed the same screen as a "section/data
 * load failure" 8 times. Only `/object/sign/` — an upload is POST `/object/<bucket>/…`.
 */
export function isStorageSignPath(pathname: string): boolean {
  return /^\/storage\/v1\/object\/sign\//.test(pathname);
}

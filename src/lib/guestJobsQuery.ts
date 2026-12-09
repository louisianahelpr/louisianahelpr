/**
 * DashboardGuest's job-list query, and the hand-over from the entry's
 * prefetch of it (Q206 b, src/boot/guestJobsPrefetch.ts).
 *
 * Imported by DashboardGuest ONLY. It is in src/lib, so a second importer
 * would move it into the app-shared chunk (vite.config.ts); the entry must
 * never import it, see the boot module for why.
 */

/**
 * `latitude, longitude` are the view's MASKED coordinates (20260903031231). No `photos` or `scope_video_url`: a guest
 * gets neither (JOB-014, 20261208051500; the view returns NULL to anon), so the guest card draws the category picture.
 */
export const GUEST_JOBS_SELECT =
  "id, title, description, category, budget, date_needed, location, latitude, longitude, customer_id, status, created_at, updated_at, is_urgent, urgent_fee, is_flexible_schedule, date_window_end, is_recurring, is_group_job, helpers_needed, estimated_hours, materials_note, boosted_at, boost_expires_at, expires_at, start_time, recurrence_interval, recurrence_end_date, parent_job_id, payment_status, pricing_mode, credential_tier, parish, helper_fee_flat_cents, helper_fee_percent";
export const GUEST_JOBS_LIMIT = 40;

/**
 * JOB-013: one guest page. `rowsRead` is how many rows the server returned, before the client dropped expired ones
 * (open_jobs_browse does not filter expires_at). It lives IN the cached page, not beside it, so it survives what makes
 * new page objects: the 24 h IndexedDB persist of this query and a refetch's structural sharing.
 */
export type GuestJobsPage<T> = { jobs: T[]; rowsRead: number };
/** useInfiniteQuery's getNextPageParam for the guest feed: another page only after a full one. */
export function guestJobsNextPage(lastPage: { rowsRead: number }, allPages: readonly unknown[]): number | undefined {
  return lastPage.rowsRead >= GUEST_JOBS_LIMIT ? allPages.length : undefined;
}

/** Same string as GUEST_JOBS_PREFETCH_KEY in the boot module (the test pins it). */
const KEY = "__lhGuestJobsPrefetch";
/** A prefetch older than this is not handed out: the queryFn asks afresh. */
export const GUEST_JOBS_PREFETCH_MAX_AGE_MS = 30_000;

/**
 * The prefetched rows, ONCE (a refetch must reach the server), or null when
 * there is none, it is too old, or it failed.
 */
export function takeGuestJobsPrefetch(now: number = Date.now()): Promise<unknown[] | null> | null {
  const w = window as unknown as Record<string, { at: number; rows: Promise<unknown[] | null> } | undefined>;
  const p = w[KEY];
  w[KEY] = undefined;
  if (!p || now - p.at > GUEST_JOBS_PREFETCH_MAX_AGE_MS) return null;
  return p.rows;
}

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

/** JOB-013: how many rows the server returned for each guest page, before the client drops expired ones. */
const pageReads = new WeakMap<object, number>();
export function noteGuestPageRead<T extends object>(page: T, rowsRead: number): T {
  pageReads.set(page, rowsRead);
  return page;
}
/** Rows the server returned for this page (its length when it was not noted, e.g. a test's stub). */
export function guestPageRead(page: readonly unknown[]): number {
  return pageReads.get(page) ?? page.length;
}
/** useInfiniteQuery's getNextPageParam for the guest feed: another page only after a full one. */
export function guestJobsNextPage(lastPage: readonly unknown[], allPages: readonly unknown[]): number | undefined {
  return guestPageRead(lastPage) >= GUEST_JOBS_LIMIT ? allPages.length : undefined;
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

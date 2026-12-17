import { safeStorage } from "@/lib/safeStorage";

/**
 * FTU-0374: Browse's "Not interested" jobs, stored PER ACCOUNT. The list used to live under one device-wide key
 * (`helpr_dismissed_jobs`), so one account's swipes hid jobs from every other account signed in on that phone (the
 * same class as the owner's 2026-10-09 pitch leak). Every reader and writer goes through here. The old shared list
 * belongs to no account we can name, so it is never read; the first write removes it.
 *
 * @public (dismissedJobsStorage.test.ts seeds the old key with it)
 */
export const LEGACY_DISMISSED_JOBS_KEY = "helpr_dismissed_jobs";

export function dismissedJobsKey(userId: string): string {
  return `${LEGACY_DISMISSED_JOBS_KEY}_${userId}`;
}

/** This account's dismissed job ids; signed out or unreadable storage hides nothing. */
export function readDismissedJobIds(userId: string | null | undefined): string[] {
  if (!userId) return [];
  try {
    const stored = safeStorage.getItem(dismissedJobsKey(userId));
    const ids: unknown = stored ? JSON.parse(stored) : [];
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch {
    // Unreadable storage (bad JSON, private mode): nothing is dismissed, as Browse reads it.
    return [];
  }
}

export function writeDismissedJobIds(userId: string | null | undefined, ids: Iterable<string>): void {
  if (!userId) return;
  safeStorage.setItem(dismissedJobsKey(userId), JSON.stringify([...ids]));
  safeStorage.removeItem(LEGACY_DISMISSED_JOBS_KEY);
}

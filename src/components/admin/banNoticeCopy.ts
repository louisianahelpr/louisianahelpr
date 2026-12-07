// Copy helpers for the ban tools (fix queue 1203, Q3-36). Kept out of
// BanDialog / AdminBanReview so those files stay small.

/** FTU-1627: the member-facing ban reason is capped at this many characters. */
export const MEMBER_REASON_MAX = 300;

/** "Tue, Dec 9, 3:00 PM CT": the member and the admin both read Central time. */
export function formatCtDateTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const text = d.toLocaleString("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${text} CT`;
}

/**
 * FTU-1633: when a ban-review case's 7-day restriction lifts, from
 * profiles.auto_suspended_until. Null when there is no end on file.
 */
export function restrictionEndsLabel(until: string | null | undefined, now: Date = new Date()): string | null {
  if (!until) return null;
  const end = new Date(until);
  if (Number.isNaN(end.getTime())) return null;
  const ms = end.getTime() - now.getTime();
  if (ms <= 0) return `Restriction ended ${formatCtDateTime(end)}`;
  const days = Math.ceil(ms / 86_400_000);
  const inText = days <= 1 ? "in under a day" : `in ${days} days`;
  return `Restriction ends ${formatCtDateTime(end)} (${inText})`;
}

/** FTU-1633: soonest restriction end first; cases with no end on file go last. */
export function bySoonestRestrictionEnd<T extends { restriction_ends_at: string | null }>(a: T, b: T): number {
  const ta = a.restriction_ends_at ? new Date(a.restriction_ends_at).getTime() : Number.POSITIVE_INFINITY;
  const tb = b.restriction_ends_at ? new Date(b.restriction_ends_at).getTime() : Number.POSITIVE_INFINITY;
  if (ta === tb) return 0;
  return ta < tb ? -1 : 1;
}

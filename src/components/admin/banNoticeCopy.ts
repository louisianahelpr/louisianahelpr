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
 * FTU-1633: when a ban-review case needs a decision, from
 * profiles.auto_suspended_until. The restriction never lifts on its own while
 * the case is open (sweep_expired_auto_bans holds it, 20261209120000), so the
 * label says the decision is due, not that the restriction ends. Null when
 * there is no end on file.
 */
export function restrictionEndsLabel(until: string | null | undefined, now: Date = new Date()): string | null {
  if (!until) return null;
  const end = new Date(until);
  if (Number.isNaN(end.getTime())) return null;
  const ms = end.getTime() - now.getTime();
  if (ms <= 0) return `Past due since ${formatCtDateTime(end)}. The restriction stays on until you decide.`;
  const days = Math.ceil(ms / 86_400_000);
  const inText = days <= 1 ? "in under a day" : `in ${days} days`;
  return `Decide by ${formatCtDateTime(end)} (${inText}). The restriction stays on until you do.`;
}

/** FTU-1633: soonest restriction end first; cases with no end on file go last. */
export function bySoonestRestrictionEnd<T extends { restriction_ends_at: string | null }>(a: T, b: T): number {
  const ta = a.restriction_ends_at ? new Date(a.restriction_ends_at).getTime() : Number.POSITIVE_INFINITY;
  const tb = b.restriction_ends_at ? new Date(b.restriction_ends_at).getTime() : Number.POSITIVE_INFINITY;
  if (ta === tb) return 0;
  return ta < tb ? -1 : 1;
}

/**
 * FTU-1640: what the admin is told when the server applied the action but the
 * member's email or bell notice didn't go out. Null when both went out.
 */
export function accountNoticeMissedToast(delivery: { emailSent: boolean; notified: boolean }): string | null {
  if (delivery.emailSent && delivery.notified) return null;
  if (!delivery.emailSent && !delivery.notified) {
    return "The action is in place, but the member wasn't told. Their email and app notice both failed.";
  }
  if (!delivery.emailSent) {
    return "The action is in place, but their email didn't go out. They got the app notice only.";
  }
  return "The action is in place and their email went out, but the app notice failed.";
}

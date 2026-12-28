import "@/lib/i18n/enAccount";
import { t } from "@/lib/i18n/language";

/**
 * The second line of an Active sessions row (Account and security).
 *
 * Q2649 (account audit 1102d row 8): the row of the device in use read "Last seen Oct 20" while it was signed in
 * right then (it read login_history then, which only records sign-ins, so its newest row can be weeks old), and the parts were joined
 * by a margin, not a space ("Oct 20· 22 sign-ins" to a screen reader and to copy-paste). The device in use says
 * "Active now"; every part is joined by " · ".
 */
export function sessionSeenWords(opts: {
  isThisDevice: boolean;
  lastSeenAt: string | number | Date;
  ipAddress?: string | null;
  /** Fix queue 1203 V-404: Account and security no longer passes it ("31 sign-ins" read like a break-in). */
  count?: number;
  now?: number;
  /** SET-04: the time is a past log-in, not the last use (the list falls back to login_history). */
  loggedIn?: boolean;
}): string {
  const now = opts.now ?? Date.now();
  const lastSeen = new Date(opts.lastSeenAt);
  const minsAgo = Math.floor((now - lastSeen.getTime()) / 60_000);
  const when =
    minsAgo < 2 ? "just now" :
    minsAgo < 60 ? `${minsAgo}m ago` :
    minsAgo < 60 * 24 ? `${Math.floor(minsAgo / 60)}h ago` :
    minsAgo < 60 * 24 * 7 ? `${Math.floor(minsAgo / (60 * 24))}d ago` :
    lastSeen.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const parts = [opts.isThisDevice ? "Active now" : `${opts.loggedIn ? "Logged in" : "Last seen"} ${when}`];
  if (opts.ipAddress) parts.push(opts.ipAddress);
  if (opts.count !== undefined && opts.count > 1) parts.push(`${opts.count} sign-ins`);
  return parts.join(" · ");
}

/**
 * Audit 11-30 High #8: sessionSeenWords' line in the member's language. The English is built above (its tests read it);
 * each part is looked up by its shape, the IP address and the date are kept as written.
 */
export function sessionSeenInLang(words: string, lang: "en" | "es"): string {
  if (lang !== "es") return words;
  const when = (w: string): string => {
    if (w === "just now") return t("sec.seen.justNow");
    const m = w.match(/^(\d+)([mhd]) ago$/);
    return m ? t(m[2] === "m" ? "sec.seen.m" : m[2] === "h" ? "sec.seen.h" : "sec.seen.d", { n: m[1] }) : w;
  };
  return words
    .split(" · ")
    .map((part) => {
      if (part === "Active now") return t("sec.seen.active");
      const seen = part.match(/^Last seen (.+)$/);
      if (seen) return t("sec.seen.last", { when: when(seen[1]) });
      const logged = part.match(/^Logged in (.+)$/);
      if (logged) return t("sec.seen.loggedIn", { when: when(logged[1]) });
      const n = part.match(/^(\d+) sign-ins$/);
      return n ? t("sec.seen.signIns", { n: n[1] }) : part;
    })
    .join(" · ");
}

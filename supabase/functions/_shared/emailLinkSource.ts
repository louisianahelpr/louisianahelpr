/**
 * GRO-19 (audit 2026-12-27): we could not tell which of our emails brings anyone back. Every link to our own site in an
 * email that invites someone back now carries utm_source=email and the email's own name (utm_campaign=come_back_2),
 * which src/lib/analytics.ts already keeps. process-email-queue adds it at send time, so no template builds it.
 *
 * Never the person: only the email's name goes in, never an address or an id. Never on an account email (confirm,
 * reset, a code), and never on a link that carries a token or leads to an unsubscribe, a file or a function.
 * Guard: src/test/emailLinkSource.test.ts.
 */
const INVITES = /^(re_engagement|welcome_|come_back_|signup_lead_reminder|notification_)/;
/** Links that must arrive exactly as they were made. */
const LEAVE_ALONE = /[?&;](utm_[a-z]+|token|token_hash|code|claim|sig|e|key|secret|invite)=|\/(auth|functions|unsubscribe|storage|reset-password|signup-pending)\b|\.(png|jpe?g|gif|webp|svg|ico|pdf)\b/i;

function mark(link: string, name: string, amp: string): string {
  if (LEAVE_ALONE.test(link)) return link;
  const hashAt = link.indexOf("#");
  const page = hashAt < 0 ? link : link.slice(0, hashAt);
  return `${page}${page.includes("?") ? amp : "?"}utm_source=email${amp}utm_campaign=${name}${hashAt < 0 ? "" : link.slice(hashAt)}`;
}

/** `html`: only the links behind buttons and words (href), so an address printed in the email stays short. */
export function markEmailLinks(body: string, emailName: string | null | undefined, siteUrl: string, kind: "html" | "text"): string {
  const name = (emailName ?? "").toLowerCase();
  if (!body || !INVITES.test(name) || !/^[a-z0-9._-]{1,64}$/.test(name)) return body;
  const site = `${siteUrl.replace(/\/+$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w.-])`;
  if (kind === "html") return body.replace(new RegExp(`(href=")(${site}[^"]*)`, "g"), (_all, start: string, link: string) => start + mark(link, name, "&amp;"));
  // In plain text a link ends at a space or a bracket; a full stop or comma right after it belongs to the sentence.
  return body.replace(new RegExp(`${site}[^\\s"'<>()]*`, "g"), (found) => {
    const link = found.replace(/[.,;:!]+$/, "");
    return mark(link, name, "&") + found.slice(link.length);
  });
}

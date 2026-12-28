/**
 * FTU-0017: scanner-safe password-reset links. The recovery email (auth-email-hook, resetLinkUrl in
 * supabase/functions/_shared/confirmLink.ts) opens /reset-password?token_hash=<hash>&type=recovery. A GET only draws
 * "Continue"; the member's tap spends the one-time token (supabase.auth.verifyOtp), so a mail scanner's pre-fetch
 * no longer burns it.
 */

/** The token hash a scanner-safe reset link carries, or null when the address has none. */
export function recoveryTokenHash(search: string): string | null {
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const hash = q.get("token_hash") ?? "";
  return q.get("type") === "recovery" && /^[A-Za-z0-9_-]{8,200}$/.test(hash) ? hash : null;
}

/** How long after its email link a session may still open the reset form without one (a refresh, a slow hand). */
const LINK_IS_FRESH_S = 60 * 60;

/**
 * HSU-10: did an email link start this session, within the last hour? The token's own `amr` says so (GoTrue writes "otp"
 * for a link; a password or Apple/Google sign-in says "password" or "oauth"). Supabase's client takes a
 * `#type=recovery` link out of the address before the page can see it, so the address alone cannot tell. A token that
 * cannot be read counts as yes: someone with a real link must never be locked out by this.
 */
export function cameFromEmailLink(accessToken: string | undefined, now: number = Date.now()): boolean {
  try {
    const part = accessToken!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const amr = (JSON.parse(atob(part)) as { amr?: { method?: string; timestamp?: number }[] }).amr;
    if (!Array.isArray(amr)) return true;
    return amr.some((a) => a.method !== "password" && a.method !== "oauth" && a.method !== "totp" && now / 1000 - (a.timestamp ?? 0) < LINK_IS_FRESH_S);
  } catch {
    // No readable token: the auth server still decides whether the change is allowed.
    return true;
  }
}

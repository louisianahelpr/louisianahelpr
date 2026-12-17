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

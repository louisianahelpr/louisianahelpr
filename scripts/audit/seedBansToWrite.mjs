/**
 * ADM-04 (admin audit 12-27): every seed run saved its two ban rows again, and trg_audit_user_bans wrote an audit row each
 * time (164 in the week to 2026-12-29), all about nothing that changed. Only a ban that is missing, was changed by
 * something else, or runs out within RENEW_DAYS is written.
 */
export const RENEW_DAYS = 10;
const SAME = ["user_id", "ban_type", "reason", "banned_by", "is_active"];

/** @param wanted the fixture's rows  @param stored the same ids as they are now  @returns the rows worth writing */
export function seedBansToWrite(wanted, stored, now = Date.now()) {
  const byId = new Map(stored.map((r) => [r.id, r]));
  return wanted.filter((w) => {
    const s = byId.get(w.id);
    if (!s || SAME.some((k) => s[k] !== w[k])) return true;
    if (!w.expires_at) return !!s.expires_at;
    return !(Date.parse(s.expires_at ?? "") - now > RENEW_DAYS * 86_400_000);
  });
}

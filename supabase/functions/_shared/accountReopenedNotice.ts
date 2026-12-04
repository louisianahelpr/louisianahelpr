/**
 * FTU-1649: ONE "your account is open again" notice for every path that lifts
 * a restriction: the ban review dismiss (admin-user-actions), the auto-restrict
 * reverse (AutoRestrictedRail), the unban button (useAdminUserActions) and the
 * expiry sweep (public.sweep_expired_auto_bans, which restates these words in
 * SQL; src/test/fixQueue1203/q5-156-notices.test.ts keeps them equal).
 * Each path passes only its one-line why.
 */
export const ACCOUNT_REOPENED_TITLE = 'Your account is open again'
export const ACCOUNT_REOPENED_LINK = '/home'
export const ACCOUNT_REOPENED_TAIL = 'You can post, apply and message as usual.'

/** "<why>. You can post, apply and message as usual." plus optional advice. */
export function accountReopenedMessage(why: string, advice?: string): string {
  const base = `${why.replace(/[.\s]+$/, '')}. ${ACCOUNT_REOPENED_TAIL}`
  return advice ? `${base} ${advice}` : base
}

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

/**
 * FTU-1648: an admin lifting a ban (the Users "Lift Ban" button or a ban
 * settlement review lift) also emails the member, since a banned member may
 * never open the app again. A settlement review is opened by an automatic
 * card, bank, email or ID match, so lifting one means the match was wrong:
 * say so, and say sorry.
 */
export const BAN_LIFT_FALSE_MATCH_WHY =
  'Your account was linked to another account by mistake, so our team lifted the ban'
export const BAN_LIFT_SORRY = 'Sorry for the trouble.'

/** Bell body for a lifted ban settlement review (the false-match case). */
export function banLiftFalseMatchMessage(): string {
  return accountReopenedMessage(BAN_LIFT_FALSE_MATCH_WHY, BAN_LIFT_SORRY)
}

/** The email an admin ban lift queues. Plain sentences, no em dashes. */
export function banLiftEmail(falseMatch: boolean): { subject: string; preheader: string; paragraphs: string[] } {
  return {
    subject: ACCOUNT_REOPENED_TITLE,
    preheader: 'Your Louisiana Helpr account is open again.',
    paragraphs: [
      `Your Louisiana Helpr account is open again. ${BAN_LIFT_SORRY}`,
      ...(falseMatch ? ['It was linked to another account by mistake.'] : []),
      ACCOUNT_REOPENED_TAIL,
    ],
  }
}

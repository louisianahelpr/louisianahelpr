/**
 * FTU-1640: what a member is told when an admin warns, suspends or bans them
 * from BanDialog (apply_account_action). Pure (no Deno, no I/O) so a vitest
 * test reads the real copy.
 *
 * These used to go out from the browser through create-notification, whose
 * email sits behind the member's "System alerts" email setting. A member who
 * turned that off got no email about losing their account, and a banned member
 * can't open the bell. Account standing is transactional, so admin-user-actions
 * now writes the bell row AND always queues this email itself.
 */

export type AccountActionKind = 'warning' | 'temporary' | 'permanent'

/** The last line of every account-action email (replies reach support). */
export const ACCOUNT_ACTION_MISTAKE_LINE = 'Think this is a mistake? Reply to this email.'

/** "Tue, Dec 9, 3:00 PM CT": the same shape BanDialog shows the admin (banNoticeCopy.formatCtDateTime). */
function ctDateTime(when: Date): string {
  const text = when.toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
  return `${text} CT`
}

export interface AccountActionNotice {
  /** Bell title, email heading and email subject. */
  title: string
  /** Bell body. */
  bellMessage: string
  link: string
  preheader: string
  /** Email paragraphs before the reason box. */
  lead: string
  ctaPath: string
  ctaLabel: string
}

/**
 * `reason` is the member-facing reason (BanDialog's "Reason they'll read"),
 * never the admin's private note. `until` is the suspension end for 'temporary'.
 */
export function accountActionNotice(kind: AccountActionKind, reason: string, until: Date | null): AccountActionNotice {
  const why = reason.trim()
  if (kind === 'warning') {
    return {
      title: 'Final warning on your account',
      bellMessage: why || 'Something on your account broke our community rules. One more problem could mean a ban.',
      link: '/profile?tab=warnings',
      preheader: 'Something on your account broke our community rules.',
      lead: 'Something on your account broke our community rules. This is a final warning. One more problem could mean a ban.',
      ctaPath: '/rules',
      ctaLabel: 'Read the rules',
    }
  }
  if (kind === 'temporary' && until) {
    const end = ctDateTime(until)
    return {
      title: `Account suspended until ${end}`,
      bellMessage: why ? `Your account is suspended until ${end}. Reason: ${why}` : `Your account is suspended until ${end}.`,
      link: '/profile?tab=warnings',
      // One word for it in the bell and the email ('suspended'). No promise that it opens on its own: an open
      // ban-review case holds it past this date (FTU-1633, sweep_expired_auto_bans).
      preheader: `Your account is suspended until ${end}.`,
      lead: `Your account is suspended until ${end}. Until then you can't post, apply or send messages. We'll let you know when it opens again.`,
      ctaPath: '/account-banned',
      ctaLabel: 'See your account',
    }
  }
  return {
    title: 'Account permanently banned',
    bellMessage: why ? `Your account has been permanently banned. Reason: ${why}` : 'Your account has been permanently banned.',
    link: '/account-banned',
    preheader: 'Your Louisiana Helpr account is closed.',
    lead: "Your account is closed for good. You can't post, apply or send messages anymore.",
    ctaPath: '/account-banned',
    ctaLabel: 'See your account',
  }
}

// APNs action-button category inference.
//
// Split out of index.ts so it can be unit-tested: index.ts calls `Deno.serve`
// at module load, so importing it from vitest is not possible, and this is the
// one piece of that file whose correctness is decidable from data alone.

// Action-button category identifiers. The actual UNNotificationCategory
// + UNNotificationAction registration happens on the iOS side (typically
// in AppDelegate or a Capacitor plugin). The strings below are the
// contract — both sides must agree on the spelling.
//
//   JOB_APPLY    → Apply, Save           (browse-notifications)
//   MESSAGE      → Reply                 (incoming chat messages)
//   JOB_ACCEPTED → Message, View         (a job you are already on)
//
// Future categories should be added here AND registered on the iOS
// side; an unknown category falls back to a tappable notification with
// no action buttons (no error — APNs ignores unknown identifiers).
export type PushCategory = 'JOB_APPLY' | 'MESSAGE' | 'JOB_ACCEPTED'

/**
 * Infer a category from the payload's link when the caller didn't set one
 * explicitly. Keeps existing callers (DB triggers, edge functions) working
 * without a code change while still picking up sensible action buttons.
 * Returns undefined when no inference applies — callers can always override by
 * passing `category` explicitly.
 *
 * Written against the links that actually exist. Almost every push here is
 * fanned out from a `notifications` row by fan_out_push_on_notification
 * (20260506150000), which forwards `notifications.link` verbatim, so that
 * column IS the inventory. Measured in production on 2026-09-01 over all
 * 1,709 rows:
 *
 *   /admin 627 · /home 619 · /posts 150 · /messages 120 · /post-job 72
 *   · /jobs 48 · /jobs/:id 28 · /earnings 16 · /profile 11 · /activity 6
 *   · /support 3 · /warnings 3 · null 5
 *
 * Two things the old three-line version made look true and were not:
 *
 *   1. `link.includes('accepted')` never matched anything. ZERO of the 1,709
 *      links contain that substring — the notification that reads
 *      "Application accepted!" links to `/home`, not to a URL with the
 *      word in it — so JOB_ACCEPTED was genuinely unreachable and the
 *      Message/View pair had never once been attached to a push.
 *   2. `startsWith('/jobs/')` was NOT dead (28 rows), but every one of those
 *      is a lifecycle ping on a job you are already on — "Starting soon",
 *      "Did you start this job?", "Has your helpr arrived?" — and they were
 *      handed Apply/Save, buttons for a job you have not got yet.
 *
 * So the split is by RELATIONSHIP to the job, which is what the two job button
 * pairs actually differ on. Everything else (/admin, /earnings, /profile,
 * /post-job, /support, /warnings) stays uncategorised on purpose: there is no
 * honest pair of buttons for "your payout landed" or "email delivery failed",
 * and APNs renders an absent or unknown category as a plain tappable
 * notification.
 *
 * THE iOS REGISTRATION NOW EXISTS. This note used to say the opposite — that
 * no UNNotificationCategory / UNNotificationAction registration existed
 * anywhere in the iOS project and APNs therefore dropped every identifier
 * below. That has been false since `ios/App/App/AppDelegate.swift:55-83`
 * landed: it builds all three categories with the exact spellings here and
 * registers them in the app's ONE `setNotificationCategories` call.
 *
 * Two things follow, and both matter more than the correction itself.
 * `setNotificationCategories` REPLACES the whole set, so a second call added
 * "to register the missing categories" silently unregisters these — do not
 * add one. And MESSAGE's Reply is a plain `UNNotificationAction`, NOT a text
 * input: AppDelegate deliberately does not register `UNTextInputNotification-
 * Action` because nothing consumes the typed string.
 *
 * @public (the edge push-routing tests call it directly; it is also the fallback when a notice has no type)
 */
/**
 * FTU-1578: the job-link pushes include money and status notices ("Payment secured", "Your card was not charged",
 * "Refund issued", "Job cancelled", "Application withdrawn"), where "Message" opens the inbox, not a person. When the
 * caller says what the push is about (fan_out_push_on_notification sends notifications.type as thread_id), a job
 * link gets Message/View only for these job-progress types; any other type is a plain tap.
 */
export const JOB_PROGRESS_PUSH_TYPES: readonly string[] = ['job_update', 'job_updates', 'transit_updates', 'work_status']

export function inferCategoryFromLink(link: string | null | undefined, type?: string | null): PushCategory | undefined {
  // Strip the query string first: many live links carry `?job=<uuid>`.
  const path = (link?.toLowerCase() ?? '').split('?')[0]

  if (path.startsWith('/messages')) return 'MESSAGE'

  // A job you already hold: the poster's own posts (/posts), the helper's own
  // jobs (/jobs) and the per-job page the reminder crons link to (/jobs/<id>).
  if (path.startsWith('/posts') || path.startsWith('/jobs')) {
    if (type && !JOB_PROGRESS_PUSH_TYPES.includes(type)) return undefined
    return 'JOB_ACCEPTED'
  }

  // A job you could take: the browse feed on /home. Direct offers link
  // /jobs?job=, so they take the JOB_ACCEPTED branch above.
  if (path.startsWith('/home')) return 'JOB_APPLY'

  return undefined
}

/**
 * JOB-557 (audit 1216): the category from the NOTICE, not only its link. inferCategoryFromLink gave every /posts and
 * /jobs link Message / View, so "Your card was not charged", "Refund issued", "Application withdrawn" and "Job
 * cancelled" carried a Message button into a closed thread. A fanned-out push carries `notifications.type` as its
 * thread_id (fan_out_push_on_notification), so:
 *   - 'message' → MESSAGE (Reply)
 *   - 'job_match' → JOB_APPLY (a new job in the feed)
 *   - 'transit_updates', 'work_status', 'job_update', 'job_updates' on a job link → JOB_ACCEPTED, unless the notice is
 *     about a cancel, a withdrawal, a refund or a payment (the job isn't live, or the notice is about money)
 *   - every other type (money, applications, offers, reviews, account): no category, a plain tappable push; a chat-like
 *     notice linking into /messages still gets Reply.
 * No type (a direct caller): the link alone decides, as before.
 */
const LIVE_JOB_TYPES = new Set(['transit_updates', 'work_status', 'job_update', 'job_updates'])
const NOT_LIVE_TITLE = /cancel|withdr|refund|payment|charge|not charged|paid/i

export function categoryForNotice(
  type: string | null | undefined,
  title: string | null | undefined,
  link: string | null | undefined,
): PushCategory | undefined {
  if (!type) return inferCategoryFromLink(link)
  const path = (link?.toLowerCase() ?? '').split('?')[0]
  if (type === 'message') return 'MESSAGE'
  if (type === 'job_match') return 'JOB_APPLY'
  if (LIVE_JOB_TYPES.has(type)) {
    if (NOT_LIVE_TITLE.test(title ?? '')) return undefined
    return path.startsWith('/posts') || path.startsWith('/jobs') ? 'JOB_ACCEPTED' : undefined
  }
  return path.startsWith('/messages') ? 'MESSAGE' : undefined
}

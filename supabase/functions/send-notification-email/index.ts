import * as React from 'npm:react@18.3.1'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFull as corsHeaders } from '../_shared/cors.ts'
import { sanitizeSameOriginLink, timingSafeEqual } from '../_shared/safe-strings.ts'
import { FROM_DEFAULT, SUPPORT_EMAIL, sanitizeHeaderValue, sendWithResend } from '../_shared/resend.ts'
import { isTestRecipient, TEST_RECIPIENT_REASON } from '../_shared/testRecipient.ts'
import { buildUnsubscribeUrl, unsubscribeHeaders } from '../_shared/unsubscribe.ts'
import { NotificationEmail } from '../_shared/email-templates/notification.tsx'
import { actionLabelInLanguage, noticeSubject, notificationActionLabel } from '../_shared/email-templates/notificationAction.ts'
import { noticeInSpanish } from '../_shared/noticeEs.ts'
import { renderEmail } from '../_shared/email-templates/render.ts'
import { getAppUrl } from '../_shared/appUrl.ts'
import { markEmailLinks } from '../_shared/emailLinkSource.ts'
import { postSlackOpsAlert } from '../_shared/slack-alerts.ts'
import { serve } from "../_shared/buildStamp.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { NOTIFICATION_TYPE_MAP, UNMAPPED_NOTIFICATION_ROUTE, declutterChatEmailPrefCol } from '../_shared/notificationTypes.ts'
import { greetingFirstName } from "../_shared/greetingFirstName.ts";

// Type -> email switch and log category: ONE table shared with the push log
// (_shared/notificationTypes.ts, audit E2-12).
const TYPE_MAP = NOTIFICATION_TYPE_MAP

/**
 * `lexilombas05@gmail.com` -> `lexi…@gmail.com`.
 *
 * The caller (create-notification, and through it the "Send a Test" button)
 * needs to tell the user WHICH inbox to check — "Sent a test email to
 * lexi…@gmail.com" is actionable where a bare "Sent" is not. Masked rather
 * than verbatim because this string travels back out through an edge-function
 * response body that an admin caller can request for another user.
 */
function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at <= 0) return '…'
  const local = email.slice(0, at)
  const domain = email.slice(at)
  return `${local.slice(0, Math.min(4, local.length))}…${domain}`
}

/**
 * Render the notification email.
 *
 * Both parts come from ONE react-email component: `renderEmail` produces the
 * HTML and asks react-email for the plaintext twin, so the two can never
 * drift, and every interpolated value is escaped by React rather than by a
 * hand-applied htmlEscape() call.
 *
 * `link` is a server-relative path the caller has already run through
 * sanitizeSameOriginLink.
 */
async function renderNotificationEmail(
  title: string,
  message: string,
  link: string | null,
  userName: string,
  unsubscribeUrl?: string,
  lang: 'en' | 'es' = 'en',
  englishTitle: string = title,
  jobMatchStopUrl?: string,
  category?: string,
): Promise<{ html: string; text: string }> {
  const siteUrl = getAppUrl()
  const actionUrl = link ? `${siteUrl}${link}` : siteUrl
  // The one link a recipient actually wants when this email is unwelcome.
  // FTUD-262: a Declutter email's link opens the settings at the Declutter group (?show=declutter), not at the top.
  const prefsUrl = `${siteUrl}/profile?tab=notifications${category?.startsWith('declutter_') ? '&show=declutter' : ''}`

  return await renderEmail(
    React.createElement(NotificationEmail, {
      title,
      message,
      actionUrl,
      // The label is keyed on the English title (the caller passes the original), then put in the reader's language.
      actionLabel: actionLabelInLanguage(notificationActionLabel(link, englishTitle), lang),
      lang,
      userName,
      prefsUrl,
      host: siteUrl.replace(/^https?:\/\//, ''),
      ...(unsubscribeUrl ? { unsubscribeUrl } : {}),
      ...(jobMatchStopUrl ? { jobMatchStopUrl } : {}),
    }),
  )
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    // Service-role-only: this endpoint sends a Helpr-branded HTML email to
    // any user_id. Before this gate any caller could POST arbitrary HTML/
    // copy and the function would deliver it as Helpr — a textbook open-
    // phishing relay. supabase/config.toml sets verify_jwt=false for this
    // function so the gateway lets the bearer token through; we then
    // require that bearer to equal SUPABASE_SERVICE_ROLE_KEY.
    const expectedSecret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SECRET_KEY') ?? ''
    const authHeader = req.headers.get('authorization') ?? ''
    const presentedToken = authHeader.replace(/^Bearer\s+/i, '')
    if (!expectedSecret || !timingSafeEqual(presentedToken, expectedSecret)) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const resendApiKey = Deno.env.get('RESEND_API_KEY')
    if (!resendApiKey) {
      console.error('RESEND_API_KEY not configured')
      return new Response(JSON.stringify({ error: 'Email service not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseKey = (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!
    const supabase = createClient(supabaseUrl, supabaseKey)

    const body = await req.json()
    const { notification_id, user_id, title, message, type, link, job_id } = body

    if (!user_id || !title || !message) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Sanitize link to a same-origin path. If a non-null link was provided
    // but failed validation, send the email without an action link rather
    // than failing — the email still has useful content and the bad link
    // would have produced a broken "View Details" button anyway.
    const safeLink = link == null ? null : sanitizeSameOriginLink(link)

    const mapping = TYPE_MAP[type] || UNMAPPED_NOTIFICATION_ROUTE
    // FTUD-147: a Declutter chat alert follows the "New messages" email switch, as Settings says.
    const prefColumn = declutterChatEmailPrefCol(type, title) ?? mapping.prefCol
    const category = mapping.category

    // Q855: the notification log never blocks the send, but a failed write is
    // reported, not dropped.
    const logSkip = async (status: string, reason: string) => {
      const { error: skipLogError } = await supabase.rpc('log_notification', {
        _user_id: user_id, _category: category, _channel: 'email',
        _status: status, _subject: title, _job_id: job_id ?? null, _error: reason, _message_id: null,
      })
      if (skipLogError) {
        console.error(`log_notification (${status}) failed:`, skipLogError.message)
        // Q855 (lh-silent-failure, 2026-09-30): the skip row is the only record
        // that this email was held back and why. A failed write must reach the
        // ops alert ledger, not just the function log nobody reads.
        await postSlackOpsAlert({
          kind: 'custom',
          severity: 'warning',
          title: 'Notification log write failed: a skipped email left no record',
          message: `send-notification-email skipped an email (${status}: ${reason}) but log_notification failed, so notification_logs does not show it.`,
          fields: { status, error: skipLogError.message, type: String(type ?? '') },
          oncePerDayKey: 'send-notification-email:log-skip-failed',
        })
      }
    }

    // Q137: a seed subject (a seed job, or a seed account named as the actor in
    // the link) never emails a NON-seed recipient, whatever the launch switch
    // says. The same rule the notifications BEFORE INSERT trigger applies, from
    // the same function, so the two channels cannot disagree. Checked against
    // the RAW link (the job/actor ids survive sanitizing either way).
    //
    // Q171: the check gets the same PGRST002 retry as the preference reads
    // below (the 2026-09-08 incident). PGRST002 is PostgREST reloading its
    // schema cache for the few seconds after a migration deploy, and every
    // deploy this project ships is followed by exactly that window. Without
    // the retry the fail-closed branch turned that blip into a REAL email
    // lost for good. Only PGRST002 is retried; after 3 of them, and on any
    // other error at once, it still fails closed.
    let crossesSeed: unknown = null
    let seedCheckError: { code?: string; message: string } | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await supabase.rpc(
        'notification_crosses_seed_boundary',
        { p_recipient: user_id, p_job_id: job_id ?? null, p_link: typeof link === 'string' ? link : null },
      )
      crossesSeed = res.data
      seedCheckError = res.error
      if (!seedCheckError || seedCheckError.code !== 'PGRST002' || attempt === 2) break
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
    }
    // Q159: FAILS CLOSED on EVERY check error, PGRST202 (function missing)
    // included. Until 2026-09-23 a missing function fell through and SENT with
    // only a console.warn. Refusing is the safer side: a mail about a fake job
    // cannot be recalled, while a refused mail leaves the in-app row (which
    // the DB trigger judges on its own) and a 'failed' notification_logs row.
    // It is LOUD, not silent: the log row carries the 'seed boundary check
    // failed' prefix that check_seed_boundary_failures() (hourly, Q160) raises
    // an ops ledger item for, and Slack is paged once per day. A missing
    // function cannot reach prod unnoticed either: functions-deploy.yml runs
    // scripts/check-edge-rpcs-live.mjs, which fails the deploy while any RPC an
    // edge function calls is absent on prod.
    if (seedCheckError || typeof crossesSeed !== 'boolean') {
      const why = seedCheckError
        ? `${seedCheckError.code ?? 'error'}: ${seedCheckError.message}`
        : 'no boolean answer'
      await logSkip('failed', `seed boundary check failed, not sent: ${why}`)
      await postSlackOpsAlert({
        kind: 'custom',
        severity: 'critical',
        title: 'Notification email refused: the seed-boundary check is failing',
        message:
          'send-notification-email could not ask notification_crosses_seed_boundary(), so it refused to send (it fails closed). Every notification email is being held back until the check answers again.',
        fields: { error: why, type: String(type ?? '') },
        oncePerDayKey: 'send-notification-email:seed-boundary-check-failed',
      })
      return new Response(
        JSON.stringify({ skipped: true, reason: 'seed_boundary_check_failed' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }
    if (crossesSeed === true) {
      await logSkip('suppressed_seed', 'seed subject to a non-seed recipient')
      return new Response(
        JSON.stringify({ skipped: true, reason: 'seed_subject' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // `notification_preferences` rows were created LAZILY — only when a user
    // opened Profile → Notifications and flipped something — so 85% of prod
    // accounts had none, and the check below read a missing row as "opted out
    // of everything". The measured result: not one notification email had
    // ever reached a user without a row (notification_logs, 2026-09-02 — 46
    // sent, every one to the handful of users who had a row; 6 skipped
    // `preference_off`, every one to a user who did not).
    //
    // A missing row means the user's DEFAULT preference set, not opt-out.
    // Upsert-then-read rather than a default map in TypeScript: the defaults
    // differ per column (email_messages, email_promotions and
    // email_transit_updates default FALSE, the rest TRUE) and restating them
    // here would make this the fourth place that defines them. The DB column
    // defaults stay the single source of truth. `user_id` is UNIQUE
    // (migration 20260312023604), which is what makes onConflict work.
    //
    // Retried, because the one failure this call has ever produced in prod is
    // transient by construction. On 2026-09-08 an "Arrival confirmed" email to
    // a live fixture user logged
    //   preference_row_ensure_failed: Could not query the database for the
    //   schema cache. Retrying.
    // — PostgREST's PGRST002, raised in the seconds-long window where it is
    // reloading its schema cache after a migration deploy (20260907032218 had
    // landed the day before). The row was fine, the grants were fine, the
    // service role has INSERT; PostgREST simply could not answer yet. Its own
    // message says "Retrying" — about ITSELF, not about us — and we did not,
    // so a recoverable blip became a permanently lost notification with a
    // `failed` log row and no email. Anything else still fails on the first
    // error: a real grant or constraint problem must not be retried into a
    // three-times-slower 500.
    let ensureError: { code?: string; message: string } | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await supabase
        .from('notification_preferences')
        .upsert({ user_id }, { onConflict: 'user_id', ignoreDuplicates: true })
      ensureError = error
      if (!error || error.code !== 'PGRST002') break
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
    }
    // Q2302: the account was deleted between the notification and this email (the privacy journey deletes its
    // seed accounts seconds after they act). notification_preferences and notification_logs both carry an FK to
    // auth.users, so the upsert fails 23503 and no log row can point at the account either. There is no one to
    // email: answer skipped, write nothing, alert nothing. Any other failure still logs and answers 500 below.
    if (ensureError?.code === '23503') {
      console.log('send-notification-email: recipient account no longer exists; skipped')
      return new Response(
        JSON.stringify({ skipped: true, reason: 'recipient_deleted' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }
    if (ensureError) {
      await logSkip('failed', `preference_row_ensure_failed: ${ensureError.message}`)
      return new Response(
        JSON.stringify({ error: 'Could not resolve notification preferences' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // maybeSingle plus an explicit error check. `.single()` reports "no row"
    // as an error and this call dropped that error, which collapsed "the user
    // opted out" and "we could not read the preference" into the same silent
    // skip. They need different outcomes.
    // TWO gates, read together: the Email master and the per-type category.
    //
    // `email_enabled` is the master's own column (migration 20260907032218) and
    // is checked HERE rather than by writing `false` across every category, the
    // way `fan_out_push_on_notification` checks `push_enabled` before it looks
    // up the per-type column. Before that column existed the master was a UI
    // fiction: turning it off blanket-wrote all eleven `email_*` columns and
    // turning it back on wrote `true` over them, so a weekend of muted email
    // re-subscribed the account to Promotions. The category columns are now
    // never touched by the master, which is only safe because this gate exists
    // — without it, "master off" would suppress nothing at all.
    //
    // `select('*')`, not a two-column projection, and deliberately so: naming
    // `email_enabled` in the select list would make this function 500 on every
    // call during the window where it is deployed and migration 20260907032218
    // is not — PostgREST rejects an unknown column rather than omitting it, so
    // the graceful fallback below would never get to run. A `*` row is ~30
    // booleans for one account; the cost is nothing and the failure mode is
    // "the master is absent", which is recoverable.
    // Same PGRST002 retry as the ensure above: this read happens milliseconds
    // later, so it sits inside the identical schema-cache reload window.
    let prefs: Record<string, unknown> | null = null
    let prefsError: { code?: string; message: string } | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('*')
        .eq('user_id', user_id)
        .maybeSingle()
      prefs = data
      prefsError = error
      if (!error || error.code !== 'PGRST002') break
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
    }

    if (prefsError) {
      await logSkip('failed', `preference_read_failed: ${prefsError.message}`)
      return new Response(
        JSON.stringify({ error: 'Could not read notification preferences' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // Deploy-lag tolerance, and only for the master. The upsert above
    // guarantees a row exists, so `!prefs` still means "we could not resolve a
    // preference" and still fails closed. But on a deploy where this function
    // is live and migration 20260907032218 has not landed yet, PostgREST omits
    // `email_enabled` from the row rather than returning it false — and reading
    // that absence as "master off" would mute EVERY notification email in the
    // gap. Absent means "no master yet", which is what it meant last week.
    const masterOff = prefs != null
      && 'email_enabled' in (prefs as Record<string, unknown>)
      && (prefs as any).email_enabled !== true

    // SET-07: the page calls some job reminders "Always on" ("Confirm you'll be there": without it the job goes to
    // somebody else), and they went to nobody when "Changes to my jobs" email was off and there was no push. They are
    // emailed whatever that switch says, as they are pushed; with every email turned off, only when no push can reach
    // the member.
    const heldBack = !prefs || masterOff || !(prefs as any)[prefColumn]
    // HOM-03: an emergency at a rental (rentals_tell_emergency sends must_reach) is emailed whatever the switches say.
    // Only our own server can call this function, and a bounced or complained address is still never mailed (below).
    const mustReach = (body as { must_reach?: unknown }).must_reach === true
    const sendAnyway = mustReach || (heldBack && prefs != null && await isAlwaysOnReminder(supabase, title, message)
      && (!masterOff || !(await pushReachesMember(supabase, user_id, prefs))))
    if (heldBack && !sendAnyway) {
      await logSkip('skipped', masterOff ? 'preference_off_master' : 'preference_off')
      // `pref_column` / `category` travel back so the caller can name the exact
      // switch the user has to flip. "Email is off for Work Status" is a fix
      // the user can act on; "email_disabled" is not. When it is the master
      // that suppressed the send, name the master — pointing at the category
      // switch would send the user to flip a control that is already on.
      return new Response(
        JSON.stringify({
          skipped: true,
          reason: 'email_disabled',
          pref_column: masterOff ? 'email_enabled' : prefColumn,
          category,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('email, full_name')
      .eq('user_id', user_id)
      .single()

    if (!profile?.email) {
      await logSkip('skipped', 'no_email')
      return new Response(JSON.stringify({ skipped: true, reason: 'no_email' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Fail closed: `suppressed === null` must mean "confirmed not suppressed",
    // never "we could not check". Dropping the error collapsed those two into
    // the same falsy value, so a failed read sent mail to a bounced or
    // complained address — the case most likely to cost us sender reputation.
    //
    // Compared lowercased because that is the only form the table ever holds:
    // `resend-webhook` lowercases every address before it upserts, and both
    // columns are plain `text`, not `citext`. Matching `profiles.email` raw
    // meant a mixed-case address never equalled its own suppression row, so
    // the guard read "not suppressed" and mailed a bounced or complained
    // recipient anyway. `engagement-automations` already lowercases both sides
    // at all four of its call sites; this was the one reader that did neither.
    const { data: suppressed, error: suppressedError } = await supabase
      .from('suppressed_emails')
      .select('id')
      .eq('email', profile.email.toLowerCase())
      .maybeSingle()

    if (suppressedError) {
      await logSkip('failed', `suppression_check_failed: ${suppressedError.message}`)
      return new Response(
        JSON.stringify({ skipped: true, reason: 'suppression_check_failed' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    if (suppressed) {
      await logSkip('suppressed', 'on_suppression_list')
      return new Response(
        JSON.stringify({ skipped: true, reason: 'suppressed', to: maskEmail(profile.email) }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // Q840: a test or seed recipient (fixture inbox, is_seed profile) is never
    // mailed — it only spent Resend quota (279 of 282 sends in the week before
    // this gate). Logged 'suppressed' in both logs so the trail stays whole.
    if (await isTestRecipient(supabase, profile.email)) {
      const { error: testLogError } = await supabase.from('email_send_log').insert({
        message_id: crypto.randomUUID(),
        template_name: `notification_${category}`,
        recipient_email: profile.email,
        status: 'suppressed',
        error_message: TEST_RECIPIENT_REASON,
      })
      if (testLogError) console.error('test-recipient suppressed log insert failed:', testLogError.message)
      await logSkip('suppressed', 'test_recipient')
      return new Response(
        JSON.stringify({ skipped: true, reason: 'test_recipient' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // Job-match emails: at most one a day (owner 2026-10-25; prod 10-21 sent
    // up to 4 to one Helpr). The first match of the Louisiana day emails at
    // once; later ones are counted by job_match_email_should_wait and go out
    // together the next morning (send_job_match_roundups, cron
    // job-match-roundups), which posts with roundup: true. The in-app notice
    // and push are unchanged. A failed check sends (fails open: a match email
    // is wanted, a duplicate is only noise).
    if (category === 'job_matches' && (body as { roundup?: unknown })?.roundup !== true) {
      const { data: wait, error: waitError } = await supabase.rpc('job_match_email_should_wait', { p_user_id: user_id })
      if (waitError) {
        console.error('job_match_email_should_wait failed; sending', waitError.message)
      } else if (wait === true) {
        await logSkip('suppressed', 'daily_roundup')
        return new Response(
          JSON.stringify({ skipped: true, reason: 'daily_roundup' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
    }

    // `promotion` is the one COMMERCIAL entry in TYPE_MAP. Every other
    // notification type is transactional — a job update, a payment, a message
    // — and must never carry an unsubscribe control, because a mail client
    // will happily use one to opt a user out of their own account notices.
    // The one exception is `job_match` (below), whose control is scoped to
    // that email alone.
    //
    // A promotion, on the other hand, is commercial mail and needs the same
    // treatment as a campaign: the marketing footer with a signed one-click
    // link, and the List-Unsubscribe headers. Nothing in the repo creates a
    // `promotion` notification today, so this is a hole being closed before
    // it is used rather than a live defect.
    const isCommercial = category === 'promotions'
    // Q1585 (owner, 2026-10-12): every member gets the "new job posted" email
    // for every new job, so mailbox providers treat it as bulk mail. It carries
    // RFC 8058 one-click List-Unsubscribe headers whose signed link turns off
    // exactly that email (email_job_matches, the switch on the Notifications
    // screen) and nothing else; no marketing footer, it is not commercial.
    const isJobMatch = category === 'job_matches'
    const listHeaders = isCommercial
      ? await unsubscribeHeaders(profile.email)
      : isJobMatch
        ? await unsubscribeHeaders(profile.email, 'job_matches')
        : null
    const unsubscribeUrl = isCommercial
      ? ((await buildUnsubscribeUrl(profile.email)) ?? undefined)
      : undefined
    // FTU-0573: the new-job email also shows that signed link in its footer ("Stop new-job emails"), so a
    // signed-out reader on a phone can turn it off without signing in. Same scope as the header: job matches only.
    const jobMatchStopUrl = isJobMatch
      ? ((await buildUnsubscribeUrl(profile.email, 'job_matches')) ?? undefined)
      : undefined

    // F260q (owner 11-11 "Spanish everything"): a member who picked Spanish (profiles.language) gets the subject, the
    // message and the email's own words in Spanish (known shapes via _shared/noticeEs.ts; anything else stays as
    // written). Its own read, after every gate: a failed read (or a database without the column yet) sends English.
    const { data: langRow, error: langErr } = await supabase
      .from('profiles')
      .select('language')
      .eq('user_id', user_id)
      .maybeSingle()
    if (langErr) console.warn('profiles.language read failed; sending English:', langErr.message)
    const lang: 'en' | 'es' = !langErr && langRow?.language === 'es' ? 'es' : 'en'
    const heading = lang === 'es' ? noticeInSpanish(title) : title
    const readerMessage = lang === 'es' ? noticeInSpanish(message) : message
    // Owner 11-17 (notices in Gmail spam): the subject names the job or item the message quotes, so forty
    // "New application" emails stop being one identical, vague subject. The heading inside stays the plain title.
    const subject = sanitizeHeaderValue(noticeSubject(heading, readerMessage))
    const { html, text } = await renderNotificationEmail(
      heading,
      readerMessage,
      safeLink,
      greetingFirstName(profile.full_name), // FTU-0575: first name only
      unsubscribeUrl,
      lang,
      title,
      jobMatchStopUrl,
      category,
    )
    const messageId = crypto.randomUUID()

    const emailPayload = {
      to: profile.email,
      from: FROM_DEFAULT,
      subject,
      html,
      text,
      message_id: messageId,
      template_name: `notification_${category}`,
      // FTU-0566: the footer and sign-off invite a reply; it reaches the support inbox, not noreply@.
      reply_to: SUPPORT_EMAIL,
      ...(listHeaders ? { headers: listHeaders } : {}),
      // BDQ-05: what the notice is, for public.email_queue_rule. A mail that had to wait for the sender is dropped once
      // it stops helping (a reminder for a job that already started). The English title, whatever the reader's language.
      notice: { title, job_id: job_id ?? null },
    }

    const { error: pendingLogError } = await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: `notification_${category}`,
      recipient_email: profile.email,
      status: 'pending',
    })
    if (pendingLogError) console.error('email_send_log pending insert failed:', pendingLogError.message)

    const recordLog = async (status: string, error?: string) => {
      const { error: recordLogError } = await supabase.rpc('log_notification', {
        _user_id: user_id, _category: category, _channel: 'email',
        _status: status, _subject: title, _job_id: job_id ?? null,
        _error: error ?? null, _message_id: messageId,
      })
      if (recordLogError) console.error(`log_notification (${status}) failed:`, recordLogError.message)
    }

    // How the mail actually left (or didn't). The old code returned a blanket
    // `{ success: true }` from BOTH the happy path and the catch below where
    // the queue AND the direct Resend send had both failed — so a caller (and
    // the "Send a Test" button behind it) was told the email was on its way
    // when recordLog had just written status='failed'. The outcome now travels
    // in the response body.
    let delivery: 'queued' | 'direct' | null = null
    let deliveryError: string | null = null

    try {
      // supabase-js `.rpc()` RESOLVES with { data, error } — it does not throw on a
      // Postgres-side failure. Without this destructure a missing queue / PGRST202 /
      // RLS denial skipped the catch below, so the direct-send fallback never ran and
      // recordLog('sent') reported a delivery that never happened. This is the
      // highest-volume email path in the product.
      const { error: enqueueError } = await supabase.rpc('enqueue_email', {
        queue_name: 'transactional_emails',
        payload: emailPayload,
      })
      if (enqueueError) throw new Error(`enqueue_email failed: ${enqueueError.message}`)
      await recordLog('sent')
      delivery = 'queued'
      console.log(`Notification email enqueued for ${profile.email}: ${title}`)
    } catch (enqueueErr) {
      const errMsg = enqueueErr instanceof Error ? enqueueErr.message : String(enqueueErr)
      console.error('Failed to enqueue notification email, falling back to direct send:', errMsg)

      try {
        await sendWithResend(resendApiKey, {
          to: profile.email,
          from: FROM_DEFAULT,
          subject,
          // The queue may have taken it although its answer was lost: the same name, so Resend sends one (BDQ-05). Resend
          // compares the whole email under that name, so its links are marked exactly as process-email-queue marks them.
          html: markEmailLinks(html, emailPayload.template_name, getAppUrl(), 'html'),
          text: markEmailLinks(text, emailPayload.template_name, getAppUrl(), 'text'),
          idempotencyKey: messageId,
          replyTo: SUPPORT_EMAIL,
          // Same headers the queued path would have carried. Without this the
          // fallback would ship a commercial promotion with the footer link
          // but no native unsubscribe control — the two paths must not differ
          // in what the recipient can do about the mail.
          ...(listHeaders ? { headers: listHeaders } : {}),
        })
        const { error: sentLogError } = await supabase.from('email_send_log').update({ status: 'sent' }).eq('message_id', messageId)
        if (sentLogError) console.error('email_send_log sent update failed:', sentLogError.message)
        await recordLog('sent', 'fallback_direct')
        delivery = 'direct'
        console.log(`Notification email sent directly to ${profile.email}: ${title}`)
      } catch (sendErr) {
        const sendErrMsg = caughtMessage(sendErr)
        console.error('Notification email failed:', sendErrMsg)
        const { error: failedLogError } = await supabase.from('email_send_log').update({
          status: 'failed',
          error_message: sendErrMsg,
        }).eq('message_id', messageId)
        if (failedLogError) console.error('email_send_log failed update failed:', failedLogError.message)
        await recordLog('failed', sendErrMsg)
        deliveryError = sendErrMsg
      }
    }

    if (delivery === null) {
      return new Response(
        JSON.stringify({
          success: false,
          reason: 'send_failed',
          error: deliveryError ?? 'Email delivery failed',
          to: maskEmail(profile.email),
          message_id: messageId,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    return new Response(
      JSON.stringify({ success: true, delivery, to: maskEmail(profile.email), message_id: messageId }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    console.error('Error:', err)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})

/** One of the job reminders a job can't work without (job_reminder_types.always_on). False when it can't be told. */
// deno-lint-ignore no-explicit-any
async function isAlwaysOnReminder(supabase: any, title: string, message: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('always_on_job_reminder', { p_title: title, p_message: message })
  if (error) console.error('always_on_job_reminder failed; the switch decides:', error.message)
  return !error && data === true
}

/** Push is on and at least one phone or browser is registered. A failed count is "no": then the email goes. */
// deno-lint-ignore no-explicit-any
async function pushReachesMember(supabase: any, userId: string, prefs: Record<string, unknown>): Promise<boolean> {
  if (prefs.push_enabled !== true) return false
  const [tokens, browsers] = await Promise.all(['push_tokens', 'push_subscriptions'].map((table) =>
    supabase.from(table).select('id').eq('user_id', userId).limit(1)))
  if (tokens.error || browsers.error) console.error('device check failed:', (tokens.error ?? browsers.error).message)
  return ((tokens.data ?? []).length > 0) || ((browsers.data ?? []).length > 0)
}

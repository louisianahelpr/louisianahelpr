import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import { Webhook } from 'npm:standardwebhooks'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { SignupEmail } from '../_shared/email-templates/signup.tsx'
import { InviteEmail } from '../_shared/email-templates/invite.tsx'
import { MagicLinkEmail } from '../_shared/email-templates/magic-link.tsx'
import { RecoveryEmail } from '../_shared/email-templates/recovery.tsx'
import { EmailChangeEmail } from '../_shared/email-templates/email-change.tsx'
import { ReauthenticationEmail } from '../_shared/email-templates/reauthentication.tsx'
import { EmailChangeNotMadeEmail } from '../_shared/email-templates/email-changed.tsx'
import { isEmailChange, planEmailChange } from '../_shared/emailChange.ts'
import { isTestRecipient } from '../_shared/testRecipient.ts'
import { getAppUrl } from '../_shared/appUrl.ts'
import { FROM_DEFAULT, SENDER_DOMAIN, SUPPORT_EMAIL } from '../_shared/resend.ts'
import { postSlackOpsAlert } from '../_shared/slack-alerts.ts'
import { kickEmailQueue } from '../_shared/kick-email-queue.ts'
import { serve } from "../_shared/buildStamp.ts";
import { publicErrorMessage } from "../_shared/publicError.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { carriesStandardWebhookHeaders } from "../_shared/standardWebhookHeaders.ts";
import { HOOK_ANSWER_BY_MS, answerBudgetMs, answerOrFinishInBackground } from "../_shared/answerWithin.ts";
import { authEmailLang, authEmailSubject, type EmailLang } from '../_shared/email-templates/authEmailWords.ts'
import { confirmLinkFromAppRedirect, confirmLinkItemFromRedirect, confirmLinkJobFromRedirect, confirmLinkResumeFromRedirect, confirmLinkUrl, resetLinkUrl, withConfirmLinkFromApp, withConfirmLinkResume } from "../_shared/confirmLink.ts";


// ED-002: every failure branch here blocks a signup confirmation, password
// reset or magic link. One user sees an error; a SYSTEMIC failure (secret
// rotated, enqueue_email broken) blocks every one of them with no page, so
// each branch alerts, once per day per cause. postSlackOpsAlert never throws.
const alertAuthEmail = (cause: string, severity: 'critical' | 'warning', message: string) =>
  postSlackOpsAlert({
    kind: 'custom',
    severity,
    oncePerDayKey: `auth-email-hook:${cause}`,
    title: `Auth email hook: ${cause}`,
    message,
  })

// Supabase Auth "Send Email Hook" handler.
//
// This function replaces Supabase's default unbranded auth emails with
// our React Email templates branded for Helpr. Configuration:
//
//   1. Studio → Authentication → Hooks → enable "Send Email Hook"
//   2. URL: https://<project>.supabase.co/functions/v1/auth-email-hook
//   3. Generate a webhook secret (Studio shows the value once — copy it)
//   4. Set as Supabase function secret: SEND_EMAIL_HOOK_SECRET=v1,whsec_<base64>
//
// Webhook signatures use the standard-webhooks.com spec (svix-style).
// Supabase sends three headers (webhook-id, webhook-timestamp,
// webhook-signature); the standardwebhooks npm package validates them.
//
// The function parses Supabase's payload, renders the appropriate
// React Email template, and enqueues to pgmq.q_auth_emails. The
// process-email-queue cron picks up the message every 5 min and sends
// via Resend.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, webhook-id, webhook-timestamp, webhook-signature',
}

// Map Supabase email_action_type values to template + subject. Subjects (English and Spanish) live in
// _shared/email-templates/authEmailWords.ts (AUTH_EMAIL_SUBJECTS; F260q). Supabase's full enum: signup, invite,
// magiclink, recovery, email_change, email_change_current, email_change_new, reauthentication.
const EMAIL_TEMPLATES: Record<string, React.ComponentType<any>> = {
  signup: SignupEmail,
  invite: InviteEmail,
  magiclink: MagicLinkEmail,
  recovery: RecoveryEmail,
  email_change: EmailChangeEmail,
  email_change_current: EmailChangeEmail,
  email_change_new: EmailChangeEmail,
  reauthentication: ReauthenticationEmail,
}

// Branding constants — keep in sync with the email templates.
// Sender = apex `louisianahelpr.com` (the domain Resend verified, exported as
// SENDER_DOMAIN from _shared/resend.ts). The DKIM/SPF/MX records on the
// `send.*` subdomain are infrastructure (DKIM signing, SPF authority, bounce
// handler) that prove the apex domain is authorized to send via Resend's AWS
// SES backend.
//
// The LINK host is a different question from the SENDING domain, and this file
// used to answer it locally: it built `https://www.${ROOT_DOMAIN}` while
// send-notification-email, send-account-status-email, admin-user-actions and
// engagement-automations all built apex `https://louisianahelpr.com`. Two
// hosts in the same inbox. Every link now comes from getAppUrl().
const SITE_NAME = 'Helpr'

// Sample data for the /preview endpoint (renders templates without
// signing/enqueuing — useful for visual review). The .test TLD is RFC 6761
// reserved so it can't accidentally hit a real domain.
const SAMPLE_PROJECT_URL = getAppUrl()
const SAMPLE_EMAIL = 'user@example.test'
const SAMPLE_DATA: Record<string, object> = {
  signup: { siteName: SITE_NAME, siteUrl: SAMPLE_PROJECT_URL, recipient: SAMPLE_EMAIL, confirmationUrl: SAMPLE_PROJECT_URL },
  magiclink: { token: '123456' },
  recovery: { siteName: SITE_NAME, confirmationUrl: SAMPLE_PROJECT_URL },
  invite: { siteName: SITE_NAME, siteUrl: SAMPLE_PROJECT_URL, confirmationUrl: SAMPLE_PROJECT_URL },
  email_change: { siteName: SITE_NAME, email: SAMPLE_EMAIL, newEmail: SAMPLE_EMAIL, confirmationUrl: SAMPLE_PROJECT_URL },
  reauthentication: { token: '123456' },
}

// /preview endpoint — renders a template with sample data so admins can
// visually review what the email looks like. Auth-gated by SEND_EMAIL_HOOK_SECRET
// (anyone with the hook secret is already authorized to read the templates).
async function handlePreview(req: Request): Promise<Response> {
  const previewCorsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type',
  }
  if (req.method === 'OPTIONS') return new Response(null, { headers: previewCorsHeaders })

  const hookSecret = Deno.env.get('SEND_EMAIL_HOOK_SECRET')
  const authHeader = req.headers.get('Authorization')
  if (!hookSecret || authHeader !== `Bearer ${hookSecret}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401, headers: { ...previewCorsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let type: string
  try {
    const body = await req.json()
    type = body.type
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON in request body' }), {
      status: 400, headers: { ...previewCorsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const EmailTemplate = EMAIL_TEMPLATES[type]
  if (!EmailTemplate) {
    return new Response(JSON.stringify({ error: `Unknown email type: ${type}` }), {
      status: 400, headers: { ...previewCorsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const html = await renderAsync(React.createElement(EmailTemplate, SAMPLE_DATA[type] || {}))
  return new Response(html, { status: 200, headers: { ...previewCorsHeaders, 'Content-Type': 'text/html; charset=utf-8' } })
}

// Main webhook handler — verifies Supabase's standard-webhooks signature,
// renders the template, enqueues to pgmq.q_auth_emails for process-email-queue
// to send via Resend.
async function handleWebhook(req: Request, startedAt: number): Promise<Response> {
  const hookSecret = Deno.env.get('SEND_EMAIL_HOOK_SECRET')
  if (!hookSecret) {
    console.error('SEND_EMAIL_HOOK_SECRET not configured — set it in Supabase function secrets')
    await alertAuthEmail('secret missing', 'critical', 'SEND_EMAIL_HOOK_SECRET is not set: every signup confirmation and password reset fails.')
    return new Response(
      JSON.stringify({ error: 'Server configuration error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Strip Supabase's "v1,whsec_" prefix if present — standardwebhooks expects
  // just the base64-encoded secret. Supabase stores the secret with the
  // prefix in Studio, but it accepts both forms when entered as the function secret.
  const secretValue = hookSecret.startsWith('v1,whsec_')
    ? hookSecret.slice('v1,whsec_'.length)
    : hookSecret.startsWith('v1,')
      ? hookSecret.slice('v1,'.length)
      : hookSecret

  // Read raw body for signature verification (don't parse JSON yet).
  const rawBody = await req.text()
  const headers = {
    'webhook-id': req.headers.get('webhook-id') || '',
    'webhook-timestamp': req.headers.get('webhook-timestamp') || '',
    'webhook-signature': req.headers.get('webhook-signature') || '',
  }

  // Auth signs every call. One without the signing headers is a stranger on
  // the public URL (a scanner's GET raised the only "bad signature" page of
  // 2026-10-02), not a stale secret: refuse it without paging anyone.
  if (!carriesStandardWebhookHeaders((name) => req.headers.get(name))) {
    console.warn('auth-email-hook: unsigned request refused', { method: req.method })
    return new Response(JSON.stringify({ error: 'Invalid signature' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let payload: any
  try {
    const wh = new Webhook(secretValue)
    payload = wh.verify(rawBody, headers)
  } catch (error) {
    console.error('Webhook signature verification failed', { error: error instanceof Error ? error.message : String(error) })
    await alertAuthEmail('bad signature', 'warning', 'A SIGNED call failed verification (unsigned probes are refused before this). The usual cause is SEND_EMAIL_HOOK_SECRET no longer matching the Auth hook setting; otherwise a replayed or forged call.')
    return new Response(JSON.stringify({ error: 'Invalid signature' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Supabase "Send Email Hook" payload shape:
  //   { user: { id, email, ... }, email_data: { token, token_hash, redirect_to, email_action_type, ... } }
  const user = payload?.user
  const emailData = payload?.email_data
  // A login made with Apple, Google or a phone can have no email of its own; adding its first one is an email change.
  if (!(user?.email || (user && isEmailChange(String(emailData?.email_action_type)))) || !emailData?.email_action_type) {
    // Names of the fields only: the payload holds one-time tokens (SEQ-01).
    console.error('Webhook payload missing user.email or email_data.email_action_type', { user: Object.keys(user ?? {}), emailData: Object.keys(emailData ?? {}) })
    await alertAuthEmail('payload shape', 'warning', 'Auth sent a payload with no user.email or email_action_type; that email was not sent.')
    return new Response(JSON.stringify({ error: 'Invalid webhook payload shape' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const emailType = emailData.email_action_type as string
  const EmailTemplate = EMAIL_TEMPLATES[emailType]
  if (!EmailTemplate) {
    console.error('Unknown email_action_type', { emailType })
    await alertAuthEmail('unknown email type', 'warning', `Auth asked for email type "${emailType}", which has no template; that email was not sent.`)
    return new Response(JSON.stringify({ error: `Unknown email type: ${emailType}` }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Render + enqueue. Auth gives the hook 5 s and on a timeout rolls the WHOLE
  // sign-up back (no account, no email). Measured on prod 2026-10-22: warm
  // runs take 1.3-1.6 s (auth_logs run_hook duration), but the two runs on a
  // freshly booted worker (13:30:59Z, 22:13:25Z) took ~7 s and ~6 s: Auth
  // answered "Failed to reach hook within maximum time of 5 seconds", both
  // sign-ups were rolled back (no auth.users row for either id), the email
  // was still queued afterwards for an account that did not exist, and one of
  // the two people never signed up again. So Auth gets an answer by
  // HOOK_ANSWER_BY_MS whatever happens: the real result when the work is done
  // by then (always, warm), otherwise 200 while the work finishes in the
  // background (EdgeRuntime.waitUntil). A late failure still alerts (the
  // enqueue-failed and handler-error alerts below) and the person can tap
  // Resend on the Check your email screen; a timed-out hook loses the account.
  // Accepted trade-off: an enqueue that FAILS slowly (past the budget) now
  // reaches Auth as 200, so the member sees Check your email and nothing
  // arrives; ops still gets the critical enqueue-failed alert.
  const delivery = deliver(user, emailData, emailType, EmailTemplate)
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
  const answered = await answerOrFinishInBackground(delivery, answerBudgetMs(startedAt), {
    // deliver() already alerted (enqueue failed) before returning a non-2xx.
    onLateResult: (res) => {
      if (!res.ok) console.warn('auth-email-hook: late delivery failed after answering Auth', { emailType, status: res.status })
    },
    onLateError: async (error) => {
      console.error('auth-email-hook: late delivery threw after answering Auth', error)
      await alertAuthEmail('handler error', 'warning', caughtMessage(error))
    },
    waitUntil: rt?.waitUntil?.bind(rt),
    onNoWaitUntil: async () => {
      console.error('auth-email-hook: no EdgeRuntime.waitUntil; an email still rendering at the answer deadline may be cut off')
      await alertAuthEmail('no waitUntil', 'warning', 'The edge runtime offers no EdgeRuntime.waitUntil, so a slow auth email may be cut off after Auth is answered; the member would see Check your email and get nothing.')
    },
  })
  if (answered) return answered
  console.warn('auth-email-hook: still rendering/enqueueing at the answer deadline; answered Auth, finishing in the background', { emailType, budgetMs: HOOK_ANSWER_BY_MS })
  return new Response(
    JSON.stringify({ success: true, queued: 'pending' }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * SEQ-02: each email-change link goes to the address it belongs to (_shared/emailChange.ts), never to user.email by
 * default, and a member's change needs the tap from BOTH addresses. When Supabase made no link for the current address
 * the change is refused: the member is told on screen (Auth passes the refusal on) and in their own mailbox.
 */
// deno-lint-ignore no-explicit-any
async function deliver(user: any, emailData: any, emailType: string, EmailTemplate: React.ComponentType<any>): Promise<Response> {
  if (!isEmailChange(emailType)) return deliverTo(user, emailData, emailType, EmailTemplate, user.email)
  const plan = planEmailChange(user, emailData)
  if (plan.kind === 'refuse') {
    console.error('[auth-email-hook] email change refused: no link for the current address (Secure email change is off)')
    await noticeToCurrentAddress(user, emailData)
    await alertAuthEmail('secure email change off', 'critical', 'A member asked to change their email and was refused: Supabase sent no link for their current address, so one tap from a mistyped address would have signed a stranger in. Turn on the Secure email change setting in the Supabase dashboard, Authentication, Sign In / Providers, Email. Email changes stay refused until then.')
    return emailChangeRefused('Email change refused')
  }
  if (plan.kind === 'invalid') {
    console.error('[auth-email-hook] email change without a new address or its token; nothing sent')
    await alertAuthEmail('email change payload', 'critical', 'Auth asked for an email-change email but named no new address, or no link for it. Nothing was sent: the only other address is the old one.')
    return emailChangeRefused('Invalid email change payload')
  }
  // The new address first. A failure is returned as it is: Auth then tells the member the change did not go through.
  for (const { to, tokenHash } of plan.sends) {
    const res = await deliverTo(user, { ...emailData, token_hash: tokenHash }, emailType, EmailTemplate, to,
      to === user.email ? 'email_change_current' : emailType)
    if (!res.ok) return res
  }
  return new Response(
    JSON.stringify({ success: true, queued: true }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

const emailChangeRefused = (error: string): Response => new Response(JSON.stringify({ error }), {
  status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

/** "Someone asked, and nothing changed." It carries no link that could finish a change. Never throws. */
// deno-lint-ignore no-explicit-any
async function noticeToCurrentAddress(user: any, emailData: any): Promise<void> {
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!
    )
    // Q840: a test or seed account's old address is never mailed.
    if (await isTestRecipient(supabase, user.email)) return
    const res = await deliverTo(user, { new_email: emailData.new_email }, 'email_change_not_made', EmailChangeNotMadeEmail, user.email)
    if (!res.ok) throw new Error(`queue answered ${res.status}`)
  } catch (e) {
    console.error('[auth-email-hook] notice to the current address failed', { message: caughtMessage(e) })
    await alertAuthEmail('email change notice failed', 'critical', `An email change was refused, but the notice to the current address failed (${caughtMessage(e)}).`)
  }
}

/** Render one email and queue it to one address. `subjectType`: the current address is asked, not told it is new. */
// deno-lint-ignore no-explicit-any
async function deliverTo(user: any, emailData: any, emailType: string, EmailTemplate: React.ComponentType<any>, to: string, subjectType = emailType): Promise<Response> {
  // Build the verification URL Supabase expects users to follow. Per docs,
  // the format is: <site_url>/auth/v1/verify?token=<token_hash>&type=<type>&redirect_to=<redirect_to>
  // We build it on our domain so links are branded.
  const verifyUrl = new URL(`${getAppUrl()}/auth/v1/verify`)
  if (emailData.token_hash) verifyUrl.searchParams.set('token', emailData.token_hash)
  if (emailType) verifyUrl.searchParams.set('type', emailType)
  if (emailData.redirect_to) verifyUrl.searchParams.set('redirect_to', emailData.redirect_to)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!
  )

  // Scanner-safe sign-up link (lead, 2026-10-25; _shared/confirmLink.ts): the
  // app's own page carries the token and only the person's tap spends it, so a
  // mail scanner's pre-fetch no longer burns it. Behind the hidden switch
  // scanner_safe_confirm_links, decided for this user; off (or a failed
  // check, which fails closed) keeps GoTrue's own verify link above.
  // Any failure answers false (fail closed): the email keeps GoTrue's own link.
  let scannerSafe = false
  if (emailType === 'signup' && !!emailData.token_hash && !!user.id) {
    try {
      const { data: scannerSafeOn, error: scannerSafeError } = await supabase.rpc('scanner_safe_confirm_link_for', { p_user_id: user.id })
      if (scannerSafeError) {
        console.error('[auth-email-hook] scanner-safe link check failed; sending the standard link', { message: scannerSafeError.message })
        await alertAuthEmail('scanner-safe check failed', 'warning', `scanner_safe_confirm_link_for errored (${scannerSafeError.message}); the standard confirm link was sent.`)
      } else {
        scannerSafe = scannerSafeOn === true
      }
    } catch (e) {
      console.error('[auth-email-hook] scanner-safe link check threw; sending the standard link', { message: caughtMessage(e) })
      await alertAuthEmail('scanner-safe check threw', 'warning', `scanner_safe_confirm_link_for threw (${caughtMessage(e)}); the standard confirm link was sent.`)
    }
  }
  const confirmationUrl = scannerSafe
    // FTU-1572: a sign-up made in the app carries from=app into the link, so Safari sends the new member back.
    // FTU-0141: and the guest post or listing to resume (?resume=post|sell), so another browser opens its screen.
    ? withConfirmLinkResume(withConfirmLinkFromApp(confirmLinkUrl(getAppUrl(), emailData.token_hash, 'signup', confirmLinkJobFromRedirect(emailData.redirect_to),
        confirmLinkItemFromRedirect(emailData.redirect_to)), confirmLinkFromAppRedirect(emailData.redirect_to)),
        confirmLinkResumeFromRedirect(emailData.redirect_to))
    // FTU-0017: the reset email gets the same scanner-safe shape, on for everyone: /reset-password carries the token
    // and only the member's tap spends it (GoTrue's GET verify link was burned by Outlook/Gmail scanners).
    : emailType === 'recovery' && !!emailData.token_hash
      ? resetLinkUrl(getAppUrl(), emailData.token_hash)
      : verifyUrl.toString()

  // F260q (owner 11-11 "Spanish everything"; lead 11-11): the email follows the recipient's language. A brand-new
  // sign-up has no saved language yet (its profile row is not committed while Auth waits on this hook), so the sign-up
  // form writes the visitor's pick (the English/Español switch, or the browser's language) into user metadata `lang`,
  // and the signup email reads that. Every other email reads the member's saved profiles.language first (they may
  // have switched since signing up; review note 11-11), the metadata only when there is no row. A failed read falls
  // back to the metadata, then English, and never blocks the email.
  const metaLang = user?.user_metadata?.lang
  let lang: EmailLang = authEmailLang(metaLang)
  if (emailType !== 'signup' && user?.id) {
    try {
      const { data: langRow, error: langErr } = await supabase.from('profiles').select('language').eq('user_id', user.id).maybeSingle()
      // Not a failure of the email. Warn only (no ops alert for a language read).
      if (langErr) console.warn('[auth-email-hook] language read failed; using sign-up metadata or English', { message: langErr.message })
      else if (langRow) lang = authEmailLang(langRow.language)
    } catch (e) {
      console.warn('[auth-email-hook] language read threw; using sign-up metadata or English', { message: caughtMessage(e) })
    }
  }

  const templateProps = {
    lang,
    siteName: SITE_NAME,
    siteUrl: getAppUrl(),
    recipient: to,
    confirmationUrl,
    token: emailData.token,
    email: user.email,
    oldEmail: user.email, // EmailChangeNotMadeEmail's name for it
    newEmail: user.new_email || emailData.new_email,
  }

  // Render React Email template to HTML + plain text (together: the first
  // render on a fresh worker is the slow part)
  const [html, text] = await Promise.all([
    renderAsync(React.createElement(EmailTemplate, templateProps)),
    renderAsync(React.createElement(EmailTemplate, templateProps), { plainText: true }),
  ])

  // Enqueue for async send via process-email-queue → Resend (the client above).

  const messageId = crypto.randomUUID()

  // Log pending BEFORE enqueue so we have a record even if enqueue crashes.
  // The log is bookkeeping, not delivery: a failed write alerts but never
  // blocks the email, so the alert waits until after enqueue_email (a degraded
  // DB makes the alert's own writes slow, and Auth's hook timeout is short).
  const { error: pendingLogError } = await supabase.from('email_send_log').insert({
    message_id: messageId,
    template_name: emailType,
    recipient_email: to,
    status: 'pending',
  })

  const { error: enqueueError } = await supabase.rpc('enqueue_email', {
    queue_name: 'auth_emails',
    payload: {
      message_id: messageId,
      to,
      from: FROM_DEFAULT,
      sender_domain: SENDER_DOMAIN,
      // FTU-0566: a reply reaches the support inbox, not noreply@.
      reply_to: SUPPORT_EMAIL,
      subject: authEmailSubject(subjectType, lang),
      html,
      text,
      purpose: 'transactional',
      label: emailType,
      queued_at: new Date().toISOString(),
    },
  })

  if (pendingLogError) {
    console.error('Failed to write pending email_send_log row', { error: pendingLogError, emailType })
    await alertAuthEmail('send log failed', 'warning', `email_send_log insert failed for a ${emailType} email: ${pendingLogError.message ?? 'unknown error'}; the email still sent (or its enqueue failure alerts separately) but has no pending record.`)
  }

  if (enqueueError) {
    console.error('Failed to enqueue auth email', { error: enqueueError, emailType })
    await alertAuthEmail('enqueue failed', 'critical', `enqueue_email failed for a ${emailType} email: ${enqueueError.message ?? 'unknown error'}`)
    const { error: failedLogError } = await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: emailType,
      recipient_email: to,
      status: 'failed',
      error_message: 'Failed to enqueue email',
    })
    if (failedLogError) {
      console.error('Failed to write failed email_send_log row', { error: failedLogError, emailType })
      await alertAuthEmail('send log failed', 'warning', `email_send_log insert failed after an enqueue failure for a ${emailType} email: ${failedLogError.message ?? 'unknown error'}`)
    }
    return new Response(JSON.stringify({ error: 'Failed to enqueue email' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  console.log('Auth email enqueued', { emailType })
  // Q258: someone is waiting on this email; drain now instead of on the next 5-minute cron tick.
  kickEmailQueue(`auth:${emailType}`)

  return new Response(
    JSON.stringify({ success: true, queued: true }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

serve(async (req) => {
  // The answer budget counts from here (see HOOK_ANSWER_BY_MS).
  const startedAt = Date.now()
  const url = new URL(req.url)

  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  // /preview path renders templates with sample data (admin debugging)
  if (url.pathname.endsWith('/preview')) return handlePreview(req)

  // Main webhook handler
  try {
    return await handleWebhook(req, startedAt)
  } catch (error) {
    console.error('Webhook handler error:', error)
    await alertAuthEmail('handler error', 'warning', error instanceof Error ? error.message : String(error))
    return new Response(
      JSON.stringify({ error: publicErrorMessage(error, 'Email hook failed') }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})


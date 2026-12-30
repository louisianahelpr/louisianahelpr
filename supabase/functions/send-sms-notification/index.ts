// Sends SMS alerts through Twilio.
//
// Callers (service-role bearer only; not user-callable):
//   * { drain: true } from the SQL cron sms-dispatch (every 2 minutes)
//     (public.sms_dispatch_due, migration 20261021193738_sms_alerts) when a
//     queued text is due: 3 minutes after its alert, or the end of quiet hours.
//   * { confirm_user_id } from set_sms_consent: the double opt-in text.
//   * { owner_support_text: true } from notify_owner_support_text (migration
//     20261031012518): tells the owner someone wrote to support. That trigger
//     holds the test skip and the throttle; sms_claim_owner_support finds the
//     number (the OWNER_ALERT_PHONE secret, else the real admins' one number).
//     With owner_alert 'report', 'safety' or 'dispute' (owner_alert_text,
//     migration 20261228093309) it says that instead; same number, same rules.
//   * { owner_overnight: <last id> } from owner_texts_flush at 8 AM: one text
//     for the ordinary reports that waited; the list is cleared (owner_texts_sent)
//     only once Twilio took it.
//
// Every decision (the alert still unread, consent, seed/test suppression,
// bans, the sms_alerts switch, category toggles, staleness, quiet hours,
// caps, idempotency) is made in ONE place, the service-role RPCs
// public.sms_claim_due() / sms_claim_confirmation(). This function only builds
// the fixed text (_shared/smsPolicy.ts: never the notification's title or
// body) and talks to Twilio.
//
// Without TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_MESSAGING_SERVICE_SID
// every due row is recorded as skipped 'twilio_not_configured' and nothing is sent.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { serve } from '../_shared/buildStamp.ts'
import { timingSafeEqual } from '../_shared/safe-strings.ts'
import { caughtMessage } from '../_shared/caughtMessage.ts'
import { getAppUrl } from '../_shared/appUrl.ts'
import { buildSmsBody, isSmsKind, ownerAlertText, ownerSupportText, twilioConfig, type SmsKind } from '../_shared/smsPolicy.ts'

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Rows claimed per batch, and batches per run: at most 4 x 25 texts a run. */
const BATCH = 25
const MAX_BATCHES = 4

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

interface Claim {
  action?: string
  reason?: string
  sms_id?: string
  phone?: string
  kind?: string
  job_id?: string | null
  /** SHO-474: a fixed screen for a needs-you text with no job ('/shops/dashboard'), else null. */
  link?: string | null
  first_text?: boolean
  /** The confirmation's 4-digit code (kind 'confirm' only). */
  code?: string
}

serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

  const serviceRoleKey = Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const presented = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!serviceRoleKey || !timingSafeEqual(presented, serviceRoleKey)) {
    return json(401, { error: 'Unauthorized' })
  }

  let payload: { drain?: unknown; confirm_user_id?: unknown; owner_support_text?: unknown; owner_alert?: unknown; owner_alert_job?: unknown; owner_alert_case?: unknown; owner_overnight?: unknown; team_thread_user_id?: unknown }
  try {
    payload = ((await req.json()) ?? {}) as typeof payload
  } catch {
    return json(400, { error: 'Invalid JSON body' })
  }
  const confirmUserId = payload.confirm_user_id
  const isConfirm = typeof confirmUserId === 'string' && UUID_RE.test(confirmUserId)
  const isDrain = payload.drain === true
  // The one text at 8 AM for the reports that waited (owner_texts_flush): the last row it stands for.
  const overnight = typeof payload.owner_overnight === 'number' && Number.isSafeInteger(payload.owner_overnight) ? payload.owner_overnight : null
  const isOwnerSupport = payload.owner_support_text === true || overnight !== null
  if (!isConfirm && !isDrain && !isOwnerSupport) {
    return json(400, { error: 'drain: true, owner_support_text: true or confirm_user_id (a uuid) is required' })
  }

  const twilio = twilioConfig((k) => Deno.env.get(k))
  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceRoleKey)

  const recordResult = async (
    smsId: string,
    status: 'sent' | 'failed' | 'retry',
    sid: string | null,
    errorCode: string | null,
  ): Promise<boolean> => {
    const { data, error } = await supabase.rpc('sms_record_result', {
      p_sms_id: smsId,
      p_status: status,
      p_provider_sid: sid,
      p_error_code: errorCode,
    })
    // Before db-deploy knows 'retry' (20261230003210) the text ends as failed, as it always did.
    if (error && status === 'retry' && /invalid_status/.test(error.message)) return recordResult(smsId, 'failed', null, errorCode)
    if (error) {
      console.error(`[send-sms-notification] sms_record_result failed for ${smsId}: ${error.message}`)
      return false
    }
    if (data !== true) {
      console.error(`[send-sms-notification] sms_record_result changed no row for ${smsId}`)
      return false
    }
    return true
  }

  /** The texts of a batch that go to a member who uses the app in Spanish. A failed read means English, never no text. */
  const spanishTexts = async (claims: Claim[]): Promise<Set<string>> => {
    const ids = claims.map((c) => c.sms_id).filter((id): id is string => typeof id === 'string')
    if (ids.length === 0) return new Set()
    const { data: rows, error } = await supabase.from('sms_messages').select('id, user_id').in('id', ids)
    const { data: people, error: langError } = error
      ? { data: null, error }
      : await supabase.from('profiles').select('user_id').eq('language', 'es').in('user_id', (rows ?? []).map((r: { user_id: string }) => r.user_id))
    if (langError) {
      console.warn(`[send-sms-notification] could not read the members' language; sending English: ${langError.message}`)
      return new Set()
    }
    const spanish = new Set((people ?? []).map((p: { user_id: string }) => p.user_id))
    return new Set((rows ?? []).filter((r: { user_id: string }) => spanish.has(r.user_id)).map((r: { id: string }) => r.id))
  }

  /** Sends one claimed text; records Twilio's answer. true = sent. */
  const sendOne = async (claim: Claim, language: string | null = null): Promise<{ sent: boolean; errorCode: string | null; recorded: boolean }> => {
    // No text is ever sent for a nearby or matching job (owner, 2026-10-23). The database no longer queues one
    // (sms_kind_for, migration 20261023181442) and smsPolicy has no such kind; a claim for one is refused here too.
    if (claim.kind === 'job_match') {
      console.error(`[send-sms-notification] refused a nearby-job text ${claim.sms_id ?? '(no id)'}`)
      const recorded = claim.sms_id ? await recordResult(claim.sms_id, 'failed', null, 'job_match_retired') : false
      return { sent: false, errorCode: 'job_match_retired', recorded }
    }
    if (!twilio || !claim.sms_id || !claim.phone || !isSmsKind(claim.kind)) {
      // The claims only hand out complete rows; anything else is a bug.
      console.error(`[send-sms-notification] malformed claim ${claim.sms_id ?? '(no id)'}`)
      const recorded = claim.sms_id ? await recordResult(claim.sms_id, 'failed', null, 'malformed_claim') : false
      return { sent: false, errorCode: 'malformed_claim', recorded }
    }
    const body = buildSmsBody({
      kind: claim.kind as SmsKind,
      jobId: claim.job_id,
      link: claim.link,
      firstText: claim.first_text === true,
      appUrl: getAppUrl(),
      confirmCode: claim.code,
      language,
    })
    const { sid, errorCode, notTaken } = await postToTwilio(claim.phone, body)
    // BDQ-05: Twilio said it did not take this one (busy, or down): the database puts it back in line, twice at most.
    const recorded = await recordResult(claim.sms_id, sid ? 'sent' : notTaken ? 'retry' : 'failed', sid, errorCode)
    if (!sid) console.error(`[send-sms-notification] Twilio refused text ${claim.sms_id}: ${errorCode}`)
    return { sent: sid !== null, errorCode, recorded }
  }

  /**
   * One text to Twilio. Only called once `twilio` is known to be set. `notTaken`: Twilio answered that it was busy (429) or
   * down (5xx), so the text did not go out. A call with no answer at all may have, so it is never `notTaken`.
   */
  async function postToTwilio(to: string, body: string): Promise<{ sid: string | null; errorCode: string | null; notTaken: boolean }> {
    let sid: string | null = null
    let notTaken = false
    let errorCode: string | null = null
    try {
      if (!twilio) throw new Error('twilio not configured')
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilio.accountSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${btoa(`${twilio.accountSid}:${twilio.authToken}`)}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            MessagingServiceSid: twilio.messagingServiceSid,
            To: to,
            Body: body,
          }).toString(),
        },
      )
      const out = (await res.json().catch(() => ({}))) as { sid?: string; code?: number | string }
      if (res.ok && typeof out.sid === 'string') {
        sid = out.sid
      } else {
        errorCode = out.code != null ? String(out.code) : `http_${res.status}`
        notTaken = res.status === 429 || res.status >= 500
      }
    } catch (err) {
      errorCode = 'network'
      console.error(`[send-sms-notification] Twilio request threw: ${caughtMessage(err)}`)
    }
    return { sid, errorCode, notTaken }
  }

  if (isOwnerSupport) {
    const { data, error } = await supabase.rpc('sms_claim_owner_support', {
      p_provider_ready: twilio !== null,
      p_phone: Deno.env.get('OWNER_ALERT_PHONE')?.trim() || null,
    })
    if (error) {
      console.error(`[send-sms-notification] owner support claim failed: ${error.message}`)
      return json(500, { error: 'claim_failed' })
    }
    const claim = (data ?? {}) as Claim
    // The claim logged why (no number, Twilio not set up); nothing to send.
    if (claim.action !== 'send' || !claim.sms_id || !claim.phone) return json(200, { sent: false, reason: claim.reason ?? 'unknown' })
    const { sid, errorCode } = await postToTwilio(claim.phone,
      ownerAlertText(getAppUrl(), overnight !== null ? 'overnight' : payload.owner_alert, payload.owner_alert_job, payload.owner_alert_case) ?? ownerSupportText(getAppUrl(), payload.team_thread_user_id))
    // Only now is what waited off the list: a text Twilio refused is asked for again at the next run. Tried twice, because a
    // list that isn't cleared is the same text once more.
    if (sid && overnight !== null) {
      let cleared = await supabase.rpc('owner_texts_sent', { p_through: overnight })
      if (cleared.error) cleared = await supabase.rpc('owner_texts_sent', { p_through: overnight })
      if (cleared.error) console.error(`[send-sms-notification] the 8 AM text went out but its list was not cleared: ${cleared.error.message}`)
    }
    const recorded = await recordResult(claim.sms_id, sid ? 'sent' : 'failed', sid, errorCode)
    if (sid) return json(200, { sent: true, recorded })
    console.error(`[send-sms-notification] owner support text failed: ${errorCode}`)
    const { error: logErr } = await supabase.from('error_logs').insert({
      severity: 'error',
      message: 'support text failed',
      tags: { source: 'send-sms-notification', origin: 'server' },
      context: { sms_id: claim.sms_id, error_code: errorCode },
    })
    if (logErr) console.error(`[send-sms-notification] could not log the failed support text: ${logErr.message}`)
    return json(502, { sent: false, error_code: errorCode, recorded })
  }

  if (isConfirm) {
    const { data, error } = await supabase.rpc('sms_claim_confirmation', {
      p_user_id: confirmUserId,
      p_provider_ready: twilio !== null,
    })
    if (error) {
      console.error(`[send-sms-notification] confirmation claim failed for ${String(confirmUserId)}: ${error.message}`)
      return json(500, { error: 'claim_failed' })
    }
    const claim = (data ?? {}) as Claim
    if (claim.action !== 'send') return json(200, { sent: false, reason: claim.reason ?? 'unknown' })
    const r = await sendOne(claim)
    if (r.errorCode === 'malformed_claim') return json(500, { error: 'malformed_claim' })
    return r.sent ? json(200, { sent: true, recorded: r.recorded }) : json(502, { sent: false, error_code: r.errorCode, recorded: r.recorded })
  }

  // Drain: claim due rows in batches until none are left (or the run's cap).
  let sent = 0
  let failed = 0
  let unrecorded = 0
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const { data, error } = await supabase.rpc('sms_claim_due', { p_limit: BATCH, p_provider_ready: twilio !== null })
    if (error) {
      console.error(`[send-sms-notification] sms_claim_due failed: ${error.message}`)
      return json(500, { error: 'claim_failed', sent, failed })
    }
    const claims = (Array.isArray(data) ? data : []) as Claim[]
    const spanish = await spanishTexts(claims)
    for (const claim of claims) {
      const r = await sendOne(claim, claim.sms_id && spanish.has(claim.sms_id) ? 'es' : null)
      if (r.sent) sent++
      else failed++
      if (!r.recorded) unrecorded++
    }
    if (claims.length < BATCH) break
  }
  // A text that went out but could not be recorded stays 'queued': loud, so it
  // is looked at (it is never re-sent: only 'pending' rows are claimed).
  if (unrecorded > 0) return json(500, { error: 'result_not_recorded', sent, failed, unrecorded })
  return json(200, { sent, failed })
})

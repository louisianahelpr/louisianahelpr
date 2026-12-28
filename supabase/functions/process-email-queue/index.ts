import { createClient } from 'npm:@supabase/supabase-js@2'
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { verifyCronSecret } from '../_shared/cron-auth.ts'
import { cronError, cronResult, defectTracker } from '../_shared/cron-result.ts'
import { FROM_DEFAULT, htmlToPlainText, SEND_TIMEOUT_MS, sendWithResend } from '../_shared/resend.ts'
import { getAppUrl } from '../_shared/appUrl.ts'
import { markEmailLinks } from '../_shared/emailLinkSource.ts'
import { isReservedRecipient } from '../_shared/reservedRecipient.ts'
import { isTestRecipient, TEST_RECIPIENT_REASON } from '../_shared/testRecipient.ts'
import { finalizeSendLog } from '../_shared/emailSendLog.ts'
import { classifySendFailure } from '../_shared/emailSendFailure.ts'
import { rpcNotDeployed } from '../_shared/rpcNotDeployed.ts'
import { serve } from "../_shared/buildStamp.ts";

// Email delivery is via Resend exclusively. Helpr's auth-email-hook
// renders templates locally with @react-email/components and enqueues
// the rendered HTML/text into the auth_emails queue, where this function
// picks it up and sends via Resend like any transactional email.

// BDQ-05 (2026-12-28): only a refusal of THIS message counts towards the dead pile. Every read used to count, so five
// runs of trouble at Resend (25 to 30 minutes) threw away every receipt and gift card email that was waiting. How long
// each kind of email is kept, and what goes first, is public.email_queue_rule (20261228115053).
const MAX_REFUSALS = 3
// Two failures in a row that are the sender's own trouble end the run: the rest of the queue stays untouched and the
// next run (5 minutes) tries again. One alone may be a single odd message.
const SENDER_DOWN_AFTER = 2
const DEFAULT_BATCH_SIZE = 10
const DEFAULT_SEND_DELAY_MS = 200
const DEFAULT_AUTH_TTL_MINUTES = 15
const DEFAULT_TRANSACTIONAL_TTL_MINUTES = 10_080
// How long one run keeps reading new batches (both queues together). The cron's
// net.http_post waits 90 s; a batch already started is finished even past this.
const DRAIN_BUDGET_MS = 45_000
// The rental-emergency pass in front of everything (HOM-03): how long it may take, and how many failures end it.
const EMERGENCY_BUDGET_MS = 15_000
const EMERGENCY_FAILURES = 2

/** The same two marks public.email_queue_rule asks for (src/test/emailTitlesHaveAnEnd.test.ts holds them equal). */
function isRentalEmergency(payload: { label?: unknown; template_name?: unknown; notice?: { title?: unknown } | null }): boolean {
  return (payload.label || payload.template_name) === 'notification_job_updates' && payload.notice?.title === 'Emergency at your rental'
}

function isRateLimited(error: unknown): boolean {
  if (error && typeof error === 'object' && 'status' in error) {
    return (error as { status: number }).status === 429
  }
  return error instanceof Error && error.message.includes('429')
}

function getRetryAfterSeconds(error: unknown): number {
  if (error && typeof error === 'object' && 'retryAfterSeconds' in error) {
    return (error as { retryAfterSeconds: number | null }).retryAfterSeconds ?? 60
  }
  return 60
}

serve(async (req) => {
  // Cron-only: this function drains the auth + transactional email queues and
  // sends via Resend. Before this gate, verify_jwt=false in config.toml +
  // no in-handler auth meant anyone could POST and either drain the queue
  // (denying delivery to real recipients) or burn through Resend quota.
  const denied = verifyCronSecret(req)
  if (denied) return denied

  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))

  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('Missing required environment variables')
    return new Response(
      JSON.stringify({ error: 'Server configuration error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }

  if (!resendApiKey) {
    console.error('RESEND_API_KEY not configured — cannot send emails')
    return new Response(
      JSON.stringify({ error: 'Email provider not configured (set RESEND_API_KEY in Supabase function secrets)' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, { global: { fetch: boundedFetch() } })

  // A Resend rejection is an OUTCOME, not a defect: a bounced or malformed
  // address fails identically forever, and this cron runs every 5 minutes, so
  // counting sends would page ~288 times a day over one bad address. Those are
  // already recorded per-row as email_send_log.status = 'failed'. Only genuine
  // breakage is tracked here.
  const defects = defectTracker()

  // 1. Check rate-limit cooldown and read queue config
  // Fail closed. `retry_after_until` is the cooldown Resend told us to observe
  // after rate-limiting us. Dropping the error meant a failed config read left
  // `state` null, the cooldown check below silently evaluated false, and this
  // worker resumed hammering the provider mid-penalty — the one moment when
  // ignoring the backoff risks the sending domain. Skip this run instead; the
  // cron fires again shortly.
  const { data: state, error: stateError } = await supabase
    .from('email_send_state')
    .select('retry_after_until, batch_size, send_delay_ms, auth_email_ttl_minutes, transactional_email_ttl_minutes')
    .single()

  if (stateError) {
    console.error('[process-email-queue] send-state read failed:', stateError.message)
    // Already non-2xx, so the sweep sees it; naming the function makes the
    // alert point at the right file.
    return cronError('process-email-queue', `send-state read failed: ${stateError.message}`, {}, 503)
  }

  // Tells the owner, once a day, when real mail has waited more than 30 minutes for the sender (and clears that alert
  // when nothing waits). Asked before the cooldown check: a used-up daily quota can hold every run for hours.
  const { error: noteError } = await supabase.rpc('note_email_queue_waiting')
  if (noteError && !rpcNotDeployed(noteError)) defects.record(`waiting-mail check: ${noteError.message}`)

  if (state?.retry_after_until && new Date(state.retry_after_until) > new Date()) {
    // Observing a provider cooldown is correct behaviour, not a failure.
    return cronResult('process-email-queue', { skipped: true, reason: 'rate_limited' }, { count: 0 })
  }

  const batchSize = state?.batch_size ?? DEFAULT_BATCH_SIZE
  const sendDelayMs = state?.send_delay_ms ?? DEFAULT_SEND_DELAY_MS
  const ttlMinutes: Record<string, number> = {
    auth_emails: state?.auth_email_ttl_minutes ?? DEFAULT_AUTH_TTL_MINUTES,
    transactional_emails: state?.transactional_email_ttl_minutes ?? DEFAULT_TRANSACTIONAL_TTL_MINUTES,
  }

  let totalProcessed = 0
  let droppedOldNews = 0
  let senderTroubleInARow = 0
  let wokeWaiting = false
  const runStartedAt = Date.now()

  // Hides a message that did not go out until its next try. `null`: the database did not say how often it was refused.
  const defer = async (queue: string, msgId: number, refused: boolean): Promise<number | null> => {
    const { data, error } = await supabase.rpc('defer_email', { queue_name: queue, message_id: msgId, refused })
    if (!error) return typeof data === 'number' ? data : null
    // Not lost: the message comes back by itself when its visibility timeout ends.
    if (!rpcNotDeployed(error)) defects.record(`defer ${msgId}: ${error.message}`)
    return null
  }

  // 2. Process auth_emails first, then transactional_emails — both via Resend. Before both, one pass over
  // transactional_emails for a rental emergency only (HOM-03): someone's home is flooding, so it waits for nothing.
  // That pass is one batch, EMERGENCY_BUDGET_MS and EMERGENCY_FAILURES at most, and never ends the run: an emergency
  // that fails every time is tried again next run, and sign-in codes and receipts still go out in this one.
  let firstPass = true
  let emergencyFailures = 0
  const triedEmergencies = new Set<number>()
  for (const queue of ['transactional_emails', 'auth_emails', 'transactional_emails']) {
    const emergencies = firstPass
    firstPass = false
    const passStartedAt = Date.now()
    const dlq = `${queue}_dlq`

    // ── The visibility timeout has to cover the WHOLE batch ─────────────────
    //
    // `vt` was a hard-coded 30 and it is a per-READ deadline, not a per-message
    // one: pgmq starts it when the batch is handed over and hides every message
    // in that batch for exactly that long. The worker then walks the batch
    // serially — up to `batchSize` sends with `sendDelayMs` between them — so
    // with the defaults (10 messages, 200ms apart) 30 seconds allows about
    // 2.8 seconds per send before the LAST messages in the batch become visible
    // again while this worker is still working through them. The next tick
    // (5 minutes later, or another isolate sooner) then reads them and sends
    // them a second time.
    //
    // The `email_send_log.status = 'sent'` lookup cannot save it: the ordering
    // is send → mark → delete, so a message being re-read mid-batch has no
    // 'sent' row yet and the guard waves it through. That guard protects
    // against a redelivery AFTER a completed send; it cannot protect against a
    // redelivery DURING one.
    //
    // So derive `vt` from the work instead of guessing it. `SEND_TIMEOUT_MS`
    // (_shared/resend.ts) is now a hard per-send ceiling, so the worst case a
    // worker can hold this batch is bounded and computable. ×2 headroom covers
    // the per-message database round trips (the duplicate check, the send-log
    // write, the delete) that sit between sends.
    const vtSeconds = Math.ceil(
      (batchSize * (SEND_TIMEOUT_MS + sendDelayMs) * 2) / 1000,
    )
    // ── Keep reading while the queue keeps handing over full batches ────────
    //
    // ONE batch per queue per tick capped the worker at batch_size emails every
    // 5 minutes (120 an hour at the default 10). On 2026-10-27 the job-match
    // fan-out enqueued 181 notification emails at 15:53Z; every tick from 15:58
    // to 17:13 answered `processed: 10`, and the four admin support replies and
    // 26 welcome-drip emails queued behind that backlog passed the 60-minute TTL
    // before the worker reached them: all 30 dead-lettered unsent (email_send_log,
    // cron_run_log, function logs; read-only). A short batch means the queue is
    // empty; the budget keeps one run inside the cron's 90 s HTTP timeout.
    while (Date.now() - runStartedAt < DRAIN_BUDGET_MS) {
      const { data: messages, error: readError } = emergencies
        ? await supabase.rpc('read_emergency_emails', { batch_size: batchSize, vt: vtSeconds })
        : await supabase.rpc('read_email_batch', { queue_name: queue, batch_size: batchSize, vt: vtSeconds })

      if (readError) {
        // A database without the function yet: emergencies are read with the rest of their queue, below.
        if (emergencies && rpcNotDeployed(readError)) break
        // A queue this run never even looked at is not a quiet queue, and
        // `continue` alone made the two indistinguishable: the run went on to
        // answer 200 `{ processed: 0 }`, which reads as "no mail to send". If
        // `auth_emails` cannot be read, password resets and confirmations are
        // sitting undelivered.
        console.error('Failed to read email batch', { queue, error: readError })
        defects.record(`read ${queue}: ${readError.message}`)
        break
      }

      if (!messages?.length) break

      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i]
        const payload = msg.message

        if (emergencies) {
          if (Date.now() - passStartedAt >= EMERGENCY_BUDGET_MS) break
          triedEmergencies.add(msg.msg_id)
        } else if (triedEmergencies.has(msg.msg_id) || (emergencyFailures >= EMERGENCY_FAILURES && isRentalEmergency(payload))) {
          // It had its turn, or emergencies are failing in this run: a success wakes waiting mail, and reading them again
          // here would end the run in front of everybody's receipts. The read has hidden it until the next run.
          continue
        }

        // A reserved-domain recipient (example.com, *.test, ...) can never be
        // delivered and Resend rejects it with a permanent 422. Retrying it five
        // times only files a DLQ alert for a test account (ledger 2b794ca3).
        // Checked BEFORE the TTL and max-retry branches, so a stuck fixture
        // message is logged suppressed, not dlq (review of Q840).
        // Q840: every other test or seed recipient (fixture inbox, is_seed
        // profile) is suppressed the same way, so it never spends Resend quota.
        const reservedRecipient = isReservedRecipient(payload.to)
        if (reservedRecipient || await isTestRecipient(supabase, payload.to)) {
          // The pre-logged 'pending' row becomes 'suppressed' (LO2-2: inserting a second row left it pending forever).
          const supLogError = await finalizeSendLog(supabase, payload, queue, 'suppressed',
            reservedRecipient ? 'reserved recipient domain (RFC 2606); never deliverable' : TEST_RECIPIENT_REASON)
          if (supLogError) defects.record(`suppressed log ${msg.msg_id}: ${supLogError}`)
          const { error: supDelError } = await supabase.rpc('delete_email', { queue_name: queue, message_id: msg.msg_id })
          if (supDelError) defects.record(`dequeue suppressed ${msg.msg_id}: ${supDelError.message}`)
          continue
        }

        // Past its own end (email_queue_rule), or past the queue's limit when the database did not answer one.
        if (msg.good_until || payload.queued_at) {
          const goodUntilMs = msg.good_until
            ? new Date(msg.good_until).getTime()
            : new Date(payload.queued_at).getTime() + ttlMinutes[queue] * 60 * 1000
          if (Date.now() > goodUntilMs && msg.lapse === 'old_news') {
            // Dropped on purpose: a reminder for a start that has passed, last week's job matches. The notice itself is
            // still in the app. Logged with the reason and counted in this run's result; never the dead pile.
            const oldLogError = await finalizeSendLog(supabase, payload, queue, 'suppressed',
              `old news: no longer useful after ${new Date(goodUntilMs).toISOString()}`)
            if (oldLogError) defects.record(`old-news log ${msg.msg_id}: ${oldLogError}`)
            const { error: oldDelError } = await supabase.rpc('delete_email', { queue_name: queue, message_id: msg.msg_id })
            if (oldDelError) defects.record(`dequeue old news ${msg.msg_id}: ${oldDelError.message}`)
            droppedOldNews++
            continue
          }
          if (Date.now() > goodUntilMs) {
            console.warn('Email expired (TTL exceeded)', {
              queue,
              msg_id: msg.msg_id,
              good_until: new Date(goodUntilMs).toISOString(),
            })
            const ttlLogError = await finalizeSendLog(supabase, payload, queue, 'dlq', `TTL exceeded (good until ${new Date(goodUntilMs).toISOString()})`)
            if (ttlLogError) defects.record(`ttl dlq log ${msg.msg_id}: ${ttlLogError}`)
            const { error: ttlDlqError } = await supabase.rpc('move_to_dlq', {
              source_queue: queue,
              dlq_name: dlq,
              message_id: msg.msg_id,
              payload,
            })
            if (ttlDlqError) {
              // The message stays on the queue, expired, and every future tick
              // re-reads it, re-logs a `dlq` row and re-fails the same move until
              // read_ct exhausts it. Silent before; a defect now.
              console.error('Failed to move expired message to DLQ', { queue, msg_id: msg.msg_id, error: ttlDlqError })
              defects.record(`ttl move-to-dlq ${msg.msg_id}: ${ttlDlqError.message}`)
            }
            continue
          }
        }

        // Guard: skip if another worker already sent this message
        if (payload.message_id) {
          // Fail closed: this is the ONLY thing preventing a duplicate send when
          // two workers race the same message. Dropping the error made
          // `alreadySent` null on a failed read — indistinguishable from
          // "definitely not sent yet" — so the guard waved the message through
          // and the recipient got it twice. Leave the message on the queue and
          // let the next tick re-check.
          const { data: alreadySent, error: alreadySentError } = await supabase
            .from('email_send_log')
            .select('id')
            .eq('message_id', payload.message_id)
            .eq('status', 'sent')
            .maybeSingle()

          if (alreadySentError) {
            console.error('Duplicate-send check failed; leaving message queued', {
              queue,
              msg_id: msg.msg_id,
              error: alreadySentError.message,
            })
            // The only thing standing between a racing worker and a double-send.
            // If this read is broken, mail silently stops moving.
            defects.record(`duplicate-send check ${msg.msg_id}: ${alreadySentError.message}`)
            continue
          }

          if (alreadySent) {
            console.warn('Skipping duplicate send (already sent)', {
              queue,
              msg_id: msg.msg_id,
              message_id: payload.message_id,
            })
            const { error: dupDelError } = await supabase.rpc('delete_email', {
              queue_name: queue,
              message_id: msg.msg_id,
            })
            if (dupDelError) {
              // Doubly bad: the message is a KNOWN duplicate of a completed send
              // and it is still on the queue, so it comes back every tick until
              // read_ct exhausts it into the DLQ.
              console.error('Failed to delete duplicate message from queue', { queue, msg_id: msg.msg_id, error: dupDelError })
              defects.record(`dequeue duplicate ${msg.msg_id}: ${dupDelError.message}`)
            }
            continue
          }
        }

        try {
          // Both auth_emails and transactional_emails route through Resend.
          // The auth-email-hook function pre-renders templates to HTML/text
          // before enqueuing, so payload already has subject/html/text.
          //
          // The shared sender (../_shared/resend.ts) REQUIRES a plaintext part.
          // Anything already sitting on the queue from before that rule existed
          // could lack one, and a message that can never succeed just burns its
          // five retries and lands in the DLQ — so derive the text part from the
          // HTML rather than failing a real, already-accepted message.
          await sendWithResend(resendApiKey, {
            to: payload.to,
            from: payload.from ?? FROM_DEFAULT,
            subject: payload.subject,
            // GRO-19: links back to our site say which email they were in (its name only, never the person).
            // A notice (send-notification-email) carries its name as template_name; every other sender as label.
            html: markEmailLinks(payload.html, payload.label ?? payload.template_name, getAppUrl(), 'html'),
            text: markEmailLinks(typeof payload.text === 'string' && payload.text.trim()
              ? payload.text
              : htmlToPlainText(payload.html ?? ''), payload.label ?? payload.template_name, getAppUrl(), 'text'),
            // Forwarded verbatim from the enqueuing function. Marketing/lifecycle
            // sends set List-Unsubscribe so Gmail/Apple Mail render a native
            // one-click unsubscribe control; transactional sends omit it. The
            // worker had no way to pass these through before, so the header was
            // unset on every queued email regardless of what the caller wanted.
            headers: payload.headers,
            replyTo: payload.reply_to,
            // One name per email, the same on every try: a run that died between the send and the 'sent' row, or a send
            // that timed out after Resend took it, is repeated without a second email (BDQ-05).
            idempotencyKey: payload.message_id ?? `${queue}-${msg.msg_id}`,
          }).catch((sendError: unknown) => {
            if (classifySendFailure(sendError) !== 'already_sent') throw sendError
            console.warn('Resend already took this email on an earlier try', { queue, msg_id: msg.msg_id })
          })
          senderTroubleInARow = 0
          if (!wokeWaiting) {
            // The sender works: whatever waited for it is due now, most important first. Once a run.
            wokeWaiting = true
            const { error: wakeError } = await supabase.rpc('wake_waiting_emails')
            if (wakeError && !rpcNotDeployed(wakeError)) defects.record(`wake waiting mail: ${wakeError.message}`)
          }

          // Log success. auth-email-hook inserts a `pending` row at enqueue
          // time with the same message_id, so prefer to UPDATE that row
          // (single canonical entry per message). Fall through to INSERT only
          // if no pending row exists (transactional_emails path that doesn't
          // pre-log).
          //
          // BOTH WRITES BELOW USED TO DROP THEIR ERROR, AND THE 'sent' MARKER IS
          // THE ONLY DUPLICATE-SEND GUARD THIS WORKER HAS. The UPDATE destructured
          // `data` and not `error`, and the INSERT discarded its result entirely —
          // so a rejected write left no 'sent' row, no log line and no defect, and
          // the next redelivery of that message read `alreadySent = null` and sent
          // the email again. A guard that fails silently is not a guard.
          // The open row ('pending', or 'failed' from an earlier try) becomes 'sent'; a message with no pre-logged
          // row (the NORMAL path for senders that do not use queueEmail) gets one, but only after the update itself
          // succeeded: a failed update tells us nothing about whether a row exists (_shared/emailSendLog.ts).
          const sentLogError = await finalizeSendLog(supabase, payload, queue, 'sent', null)
          if (sentLogError) {
            console.error('Failed to mark email sent', { queue, msg_id: msg.msg_id, error: sentLogError })
            defects.record(`send-log ${msg.msg_id}: ${sentLogError}`)
          }

          // Delete from queue.
          //
          // A FAILED DELETE IS THE DOUBLE-SEND. The email has gone out; if the
          // message stays on the queue it becomes visible again and is sent a
          // second time. This was `console.error` only, so it never reached
          // `cronResult` and a run that emailed someone twice still answered
          // 200 `ok: true` — the exact "green while broken" shape
          // 20260829020000 exists to catch. It is a defect: work the run
          // intended to do that did not happen because something is broken.
          const { error: delError } = await supabase.rpc('delete_email', {
            queue_name: queue,
            message_id: msg.msg_id,
          })
          if (delError) {
            console.error('Failed to delete sent message from queue', { queue, msg_id: msg.msg_id, error: delError })
            defects.record(`dequeue after send ${msg.msg_id}: ${delError.message} — this message will be redelivered and re-sent`)
          }
          totalProcessed++
        } catch (error) {
          // Q840 last line fired (a fixture address sendWithResend refused).
          // Permanent, so never retried into the DLQ: log it suppressed and drop it.
          if (error instanceof Error && error.name === 'TestRecipientRefusedError') {
            const refLogError = await finalizeSendLog(supabase, payload, queue, 'suppressed', TEST_RECIPIENT_REASON)
            if (refLogError) defects.record(`suppressed log ${msg.msg_id}: ${refLogError}`)
            const { error: refDelError } = await supabase.rpc('delete_email', { queue_name: queue, message_id: msg.msg_id })
            if (refDelError) defects.record(`dequeue refused ${msg.msg_id}: ${refDelError.message}`)
            continue
          }
          const errorMsg = error instanceof Error ? error.message : String(error)
          console.error('Email send failed', {
            queue,
            msg_id: msg.msg_id,
            read_ct: msg.read_ct,
            error: errorMsg,
          })

          // Same as every outcome: the open row becomes 'failed' instead of a second row (_shared/emailSendLog.ts).
          const failedLogError = await finalizeSendLog(supabase, payload, queue, 'failed', errorMsg)
          if (failedLogError) {
            console.error('Failed to record send failure', { queue, msg_id: msg.msg_id, error: failedLogError })
            defects.record(`failure-log ${msg.msg_id}: ${failedLogError}`)
          }

          const refused = classifySendFailure(error) === 'refused'
          const tries = await defer(queue, msg.msg_id, refused)

          if (refused) {
            // This message, not the sender: the dead pile after MAX_REFUSALS, where the owner is told.
            if ((tries ?? msg.read_ct) < MAX_REFUSALS) continue
            const retryLogError = await finalizeSendLog(supabase, payload, queue, 'dlq', `Refused ${MAX_REFUSALS} times: ${errorMsg}`)
            if (retryLogError) defects.record(`refused dlq log ${msg.msg_id}: ${retryLogError}`)
            const { error: retryDlqError } = await supabase.rpc('move_to_dlq', {
              source_queue: queue,
              dlq_name: dlq,
              message_id: msg.msg_id,
              payload,
            })
            if (retryDlqError) {
              console.error('Failed to move refused message to DLQ', { queue, msg_id: msg.msg_id, error: retryDlqError })
              defects.record(`refused move-to-dlq ${msg.msg_id}: ${retryDlqError.message}`)
            }
            continue
          }
          senderTroubleInARow++

          if (isRateLimited(error)) {
            const retryAfterSecs = getRetryAfterSeconds(error)
            // The cooldown Resend just told us to observe. If this write is lost,
            // the guard at the top of the next run reads no cooldown and the
            // worker resumes hammering a provider that is actively rate-limiting
            // us — the one moment when ignoring the backoff risks the sending
            // domain. It dropped its error, so that was silent.
            const { error: cooldownError } = await supabase
              .from('email_send_state')
              .update({
                retry_after_until: new Date(
                  Date.now() + retryAfterSecs * 1000
                ).toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq('id', 1)
            if (cooldownError) {
              console.error('Failed to persist Resend cooldown', { error: cooldownError.message })
              defects.record(`rate-limit cooldown write: ${cooldownError.message}`)
            }

            return cronResult(
              'process-email-queue',
              { processed: totalProcessed, dropped_old_news: droppedOldNews, stopped: 'rate_limited' },
              defects.defects,
            )
          }
          if (emergencies) {
            if (++emergencyFailures >= EMERGENCY_FAILURES) break
          } else if (senderTroubleInARow >= SENDER_DOWN_AFTER) {
            return cronResult(
              'process-email-queue',
              { processed: totalProcessed, dropped_old_news: droppedOldNews, stopped: 'sender_down' },
              defects.defects,
            )
          }
        }

        // Small delay between sends
        if (i < messages.length - 1) {
          await new Promise((r) => setTimeout(r, sendDelayMs))
        }
      }
      if (emergencies) break
      if (messages.length < batchSize) break
    }
    // What went wrong with an emergency says nothing yet about the sender: the other mail finds that out itself.
    if (emergencies) senderTroubleInARow = 0
  }

  return cronResult('process-email-queue', { processed: totalProcessed, dropped_old_news: droppedOldNews }, defects.defects)
})
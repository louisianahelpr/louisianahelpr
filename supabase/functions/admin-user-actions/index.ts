import * as React from 'npm:react@18.3.1'
import { getUserTwoStep } from "../_shared/twoStepUser.ts"
import { createClient } from 'npm:@supabase/supabase-js@2'
import { postSlackOpsAlert } from '../_shared/slack-alerts.ts'
import { writeAdminAudit } from '../_shared/adminAuditLog.ts'
import { getAppUrl } from '../_shared/appUrl.ts'
import { queueEmail, SUPPORT_EMAIL } from '../_shared/resend.ts'
import { banConfirmedMessage, banDismissedMessage, banReviewCopy } from './banReviewCopy.ts'
import { ACCOUNT_REOPENED_LINK, ACCOUNT_REOPENED_TITLE, banLiftEmail, banLiftFalseMatchMessage } from '../_shared/accountReopenedNotice.ts'
import { AdminActionEmail, type AdminActionCallout } from '../_shared/email-templates/admin-action.tsx'
import { renderEmail } from '../_shared/email-templates/render.ts'
import { checkRateLimit, rateLimitResponse } from '../_shared/rate-limit.ts'
import { serve } from "../_shared/buildStamp.ts";
import { centralDateTimeLabel } from '../_shared/centralDateTime.ts'
import { asSentence, STRIKE_PUSH_LINK, strikePushBody, teamStrikeNextStep } from '../_shared/strikeRule.ts'
import { ALREADY_BANNED_MESSAGE } from '../_shared/banStatus.ts'
import { ACCOUNT_ACTION_MISTAKE_LINE, accountActionNotice } from './accountActionNotice.ts'
import { getGreetingName } from '../_shared/greetingName.ts'

/** FTU-1641: what an ID rejection says when the admin's reason is missing (the client requires one). */
const ID_REJECT_FALLBACK = 'Our team couldn\'t approve your ID. Message us and we\'ll help.'

/** A strike email's reason line when the admin left the note blank (F182, owner's message review 11-09). */
const STRIKE_NO_NOTE_LINE = 'Our team found a break of the community rules. Reply to this email if you\'d like to know more.'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type ActionType =
  | 'manual_verify'
  | 'request_id_reupload'
  // The explicit "no" half of the manual_review queue. Deliberately lands on
  // 'failed' rather than a ban: it is a decision another admin can read, see
  // the reason for, and reverse with manual_verify or request_id_reupload,
  // because the queue lists 'failed' alongside 'manual_review'.
  | 'idv_reject'
  | 'reset_password'
  | 'formal_warning'
  | 'grant_admin'
  // Message-scanner ban review (20260825160000). The offender's own client used
  // to write the permanent ban itself; now the server flags the case
  // `pending_ban_review` and exactly one of these two admin decisions closes it.
  | 'confirm_message_ban'
  | 'dismiss_message_ban_review'
  // Q304: the admin UI's ban / unban / reverse-auto-restriction column write.
  | 'set_ban_status'
  // Q1494: BanDialog's warning / temporary / permanent ban, in ONE transaction
  // (admin_apply_account_action): the standing, the ban row, the strike.
  | 'apply_account_action'

// Every admin email used to go out through a local hand-rolled Resend fetch,
// fired as `sendEmail(...).catch(console.error)`. That swallowed EVERY failure:
// the admin was shown a success, the user got nothing, and no `email_send_log`
// row existed to prove it either way. There is no local sender any more —
// `queueEmail` writes the pending log row AND enqueues, never throws, and
// returns `{ ok }` so each response below can carry an honest partial-success
// flag. The Resend API key now lives only with the queue worker
// (process-email-queue), so this function no longer reads RESEND_API_KEY at all.

// The card layout for all four emails below lives in
// `_shared/email-templates/admin-action.tsx`. It used to be a local
// `wrapEmail()` HTML-string builder here, built on
// `<div style="max-width:480px;margin:0 auto">` — which Outlook's Word engine
// cannot centre — and every call site hand-assembled its own body markup and a
// separate hand-written plaintext twin. Both parts now come from the one
// react-email component via `renderEmail`, so they cannot drift, and React
// escapes every interpolated value instead of a hand-applied htmlEscape().

/** Partial-success fields for a response whose action committed but whose email may not have queued. */
function emailStatusFields(result: { ok: boolean }) {
  return result.ok
    ? { email_sent: true }
    : { email_sent: false, email_error: 'Notification email could not be queued.' }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  // Same shape and budget as admin-delete-user. Admin-only endpoints are not
  // exempt from this: every branch below writes a permanent, user-visible
  // consequence (a ban, a strike, a password reset, an admin grant), so a
  // looping client or a stolen admin session should hit a wall rather than
  // stamp out an unbounded run of them.
  const rl = await checkRateLimit(req, {
    windowMs: 300_000,
    maxRequests: 30,
    keyPrefix: 'admin-user-actions',
  })
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 300, corsHeaders)

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const serviceRoleKey = (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const admin = createClient(supabaseUrl, serviceRoleKey)

    // Every branch below ends by telling the user what just happened to their
    // account. Those inserts used to be bare `await admin.from('notifications')
    // .insert(...)` with the result thrown away — sitting directly beside an
    // audit insert that WAS error-checked, so a permanently banned user could
    // be told nothing at all while the admin was shown a clean success. The
    // send stays non-fatal (the consequence has already committed and must not
    // be reported as failed), but it is no longer silent, and the caller now
    // learns whether it landed.
    const notifyUser = async (row: Record<string, unknown>, label: string): Promise<boolean> => {
      const { error } = await admin.from('notifications').insert(row)
      if (error) {
        console.error(`[admin-user-actions] ${label} notification NOT delivered:`, error.message)
        return false
      }
      return true
    }

    const token = authHeader.replace('Bearer ', '')
    const supabaseUser = createClient(supabaseUrl, (Deno.env.get('PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY'))!)
    const { data: userData, error: userError } = await getUserTwoStep(supabaseUser, token)
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    // Distinguish "not an admin" from "couldn't check". This still fails
    // CLOSED, but a transient RPC failure now returns a truthful 503 instead of
    // telling a legitimate admin they are Forbidden.
    const { data: isAdmin, error: roleError } = await admin.rpc('has_role', { _user_id: userData.user.id, _role: 'admin' })
    if (roleError) {
      console.error('[admin-user-actions] has_role check failed:', roleError.message)
      return new Response(JSON.stringify({ error: "Couldn't verify permissions. Please retry." }), {
        status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json()
    const action: ActionType = body.action
    const targetUserId: string = body.userId
    const note: string = (body.note || '').toString().slice(0, 1000)
    const reasonCategory: string = (body.reasonCategory || '').toString().slice(0, 100)
    const bypassStrike: boolean = body.bypassStrike === true

    if (!action || !targetUserId) {
      return new Response(JSON.stringify({ error: 'Missing action or userId' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // NO `role`: `profiles.role` was DROPPED when accounts were unified
    // (2026-05). PostgREST 400s the whole select on an unknown column, so the
    // profileErr guard below fired on EVERY call and every admin account action
    // — ban, manual verify, formal warning, the lot — returned 500 "Could not
    // load user profile. Please try again." The value was never read anyway.
    const { data: profile, error: profileErr } = await admin.from('profiles')
      .select('full_name, email, user_id')
      .eq('user_id', targetUserId).maybeSingle()

    // A dropped error here maps a transient DB failure to "User email not found"
    // (404), hiding the real cause from admins trying to perform account actions.
    if (profileErr) {
      return new Response(JSON.stringify({ error: 'Could not load user profile. Please try again.' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    // ---- set_ban_status (Q304) ----
    // The ONLY path for an admin tool to write profiles.ban_status /
    // auto_suspended_until. `authenticated` no longer holds column UPDATE on
    // either (migration revoke_profile_ban_column_updates), so BanDialog,
    // AutoRestrictedRail and the admin Users unban all come through here and
    // write with the service role after the has_role check above. It sits
    // BEFORE the email check on purpose: a ban/unban never needed the target's
    // email when the browser wrote it, so it must not start 404ing on a
    // profile without one. Each caller keeps its own ban-row, violation,
    // notification and logAdminAction writes; this branch additionally records
    // the column change itself, so a direct call is never unaudited.
    if (action === 'set_ban_status') {
      const json = (status: number, payload: Record<string, unknown>) =>
        new Response(JSON.stringify(payload), {
          status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      if (!profile) return json(404, { error: 'User not found', rejected: true })
      // Same refusal BanDialog makes client-side; the WARNING tier writes no
      // user_bans row, so trg_reject_self_issued_ban cannot catch it.
      if (targetUserId === userData.user.id) {
        return json(400, { error: "You can't take an account action against your own account. Ask another admin." })
      }
      const banStatus: unknown = body.banStatus
      const BAN_STATUSES = ['active', 'final_warning', 'temp_banned', 'permanently_banned'] as const
      if (typeof banStatus !== 'string' || !(BAN_STATUSES as readonly string[]).includes(banStatus)) {
        return json(400, { error: 'Invalid ban status' })
      }
      // suspendedUntil: absent = leave the column untouched (what each caller
      // did before), null = clear it, ISO string = set it (temp_banned only).
      const hasUntil = Object.prototype.hasOwnProperty.call(body, 'suspendedUntil')
      const rawUntil: unknown = hasUntil ? body.suspendedUntil : undefined
      const update: Record<string, string | null> = { ban_status: banStatus }
      if (banStatus === 'temp_banned') {
        const t = typeof rawUntil === 'string' ? Date.parse(rawUntil) : NaN
        // sweep_expired_auto_bans lifts a temp ban only via this column, so a
        // temp ban without a future end date would never lift. Cap at a year
        // (the dialog's longest option is 90 days).
        if (!Number.isFinite(t) || t <= Date.now() || t > Date.now() + 366 * 86_400_000) {
          return json(400, { error: 'A temporary ban needs an end date in the next year' })
        }
        update.auto_suspended_until = new Date(t).toISOString()
      } else if (hasUntil) {
        if (rawUntil !== null) return json(400, { error: 'Only a temporary ban takes an end date' })
        update.auto_suspended_until = null
      }

      // Q1324: moving an account OUT of a ban goes through
      // lift_ban_settlement_review first, attributed to this admin. If the
      // account has an open (or confirmed) ban settlement review, that one
      // transaction closes it as lifted, clears its card / bank match, releases
      // the hold it placed and unbans; with no review it changes nothing. The
      // database refuses any other unban while a review is open, so this is
      // the only way an admin unban reaches such an account. Not deployed yet
      // (PGRST202): carry on as before.
      // FTU-1648: the standing before this write, so a lift OUT of a ban can
      // email the member below.
      const { data: before, error: beforeErr } = await admin.from('profiles')
        .select('ban_status').eq('user_id', targetUserId).maybeSingle()
      if (beforeErr) console.error('[admin-user-actions] set_ban_status: prior standing not read; no lift email:', beforeErr.message)
      const wasBanned = ['banned', 'temp_banned', 'permanently_banned'].includes(String(before?.ban_status ?? ''))
      let liftedReview = false

      if (banStatus === 'active' || banStatus === 'final_warning') {
        const { data: lifted, error: liftErr } = await admin.rpc('lift_ban_settlement_review', {
          p_user_id: targetUserId,
          p_admin_id: userData.user.id,
          p_ban_status: banStatus,
        })
        if (liftErr && liftErr.code !== 'PGRST202') {
          throw new Error(`lift_ban_settlement_review failed: ${liftErr.message}`)
        }
        // Q1413: the lift applies the harsher of this choice and a standing
        // the strike ladder earned during the review (a suspension, a final
        // warning). Write what it applied, never this request's own choice
        // over it (lh-authz-rls review: the plain update below undid it).
        const applied = (lifted ?? null) as { lifted?: boolean; ban_status?: string; suspended_until?: string | null } | null
        liftedReview = applied?.lifted === true
        if (applied?.lifted && typeof applied.ban_status === 'string') {
          update.ban_status = applied.ban_status
          update.auto_suspended_until = applied.suspended_until ?? null
        }
      }

      const { data: rows, error: updErr } = await admin.from('profiles')
        .update(update)
        .eq('user_id', targetUserId)
        .select('user_id')
      if (updErr) throw new Error(`set_ban_status update failed: ${updErr.message}`)
      if (!rows || rows.length === 0) return json(404, { error: 'User not found', rejected: true })

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: 'set_ban_status',
        target_id: targetUserId,
        target_type: 'user',
        details: update,
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      // FTU-1648: a lift out of a ban emails the member (a banned member may
      // never open the bell). A lifted settlement review means the automatic
      // match was wrong: the email says so, and the bell row is written here
      // (the review's Lift button wrote none). The Users unban and the
      // auto-restrict reverse write their own bell rows. Nothing is sent when
      // the account stays suspended (Q1413).
      let liftEmail: { ok: boolean; error?: string } | null = null
      let notified: boolean | undefined
      const reopened = update.ban_status === 'active' || update.ban_status === 'final_warning'
      if (wasBanned && reopened && liftedReview) {
        notified = await notifyUser({
          user_id: targetUserId,
          title: ACCOUNT_REOPENED_TITLE,
          message: banLiftFalseMatchMessage(),
          type: 'success',
          link: ACCOUNT_REOPENED_LINK,
        }, 'set_ban_status(lifted review)')
      }
      if (wasBanned && reopened) {
        if (profile.email) {
          const copy = banLiftEmail(liftedReview)
          const { html, text } = await renderEmail(
            React.createElement(AdminActionEmail, {
              preheader: copy.preheader,
              title: copy.subject,
              greetingName: profile.full_name || 'there',
              paragraphs: copy.paragraphs,
              ctaUrl: `${getAppUrl()}${ACCOUNT_REOPENED_LINK}`,
              ctaLabel: 'Open Louisiana Helpr',
            }),
          )
          liftEmail = await queueEmail(admin, {
            to: profile.email,
            subject: copy.subject,
            html,
            text,
            templateName: 'admin_ban_lifted',
            replyTo: SUPPORT_EMAIL,
          })
          if (!liftEmail.ok) console.error('[admin-user-actions] set_ban_status lift email not queued:', liftEmail.error)
        } else {
          liftEmail = { ok: false, error: 'no email on file' }
          console.error('[admin-user-actions] set_ban_status: the member has no email on file; no lift email sent')
        }
      }

      // Q1413: what was actually applied (a lift can keep a standing the
      // strike ladder earned during the review).
      return json(200, {
        success: true,
        appliedBanStatus: update.ban_status,
        appliedSuspendedUntil: update.auto_suspended_until ?? null,
        liftedReview,
        ...(notified === undefined ? {} : { notified }),
        ...(liftEmail ? emailStatusFields(liftEmail) : {}),
      })
    }

    // ---- apply_account_action (Q1494) ----
    // BanDialog used to write user_bans, user_violations and (through
    // set_ban_status) profiles.ban_status as three requests; a ban settlement
    // review opened between them was refused only at the last one, leaving a
    // ban row and a strike behind. admin_apply_account_action does all three
    // in one transaction and refuses an open review before writing anything.
    // Like set_ban_status it sits before the email check: a ban never needed
    // the target's email.
    if (action === 'apply_account_action') {
      const json = (status: number, payload: Record<string, unknown>) =>
        new Response(JSON.stringify(payload), {
          status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      if (!profile) return json(404, { error: 'User not found', rejected: true })
      if (targetUserId === userData.user.id) {
        return json(400, { error: "You can't take an account action against your own account. Ask another admin." })
      }
      const kind: unknown = body.kind
      if (kind !== 'warning' && kind !== 'temporary' && kind !== 'permanent') {
        return json(400, { error: 'Invalid account action' })
      }
      const reason = (typeof body.reason === 'string' ? body.reason : '').slice(0, 1000)
      let until: string | null = null
      if (kind === 'temporary') {
        const t = typeof body.suspendedUntil === 'string' ? Date.parse(body.suspendedUntil) : NaN
        if (!Number.isFinite(t) || t <= Date.now() || t > Date.now() + 366 * 86_400_000) {
          return json(400, { error: 'A temporary ban needs an end date in the next year' })
        }
        until = new Date(t).toISOString()
      }
      const { data: applied, error: applyErr } = await admin.rpc('admin_apply_account_action', {
        p_user_id: targetUserId,
        p_admin_id: userData.user.id,
        p_action: kind,
        p_reason: reason,
        p_suspended_until: until,
        p_record_strike: true,
      })
      if (applyErr) {
        if (applyErr.code === 'PGRST202') {
          // The function ships with its migration; in the minutes between the
          // two deploys it does not exist yet (PGRST202). Nothing was written.
          return new Response(JSON.stringify({ error: "This action is being updated. Nothing was changed - try again in a few minutes.", code: 'not_deployed' }), {
            status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        if (/ban_review_open/.test(applyErr.message)) {
          return json(409, {
            error: 'This account is under a ban settlement review. Confirm or lift it under Fraud → Ban settlement reviews first. Nothing was changed.',
            code: 'ban_review_open',
          })
        }
        // FTU-1636: a warning never lowers a ban; nothing was written.
        if (/already_banned/.test(applyErr.message)) return json(409, { error: ALREADY_BANNED_MESSAGE, code: 'already_banned' })
        if (/user_not_found/.test(applyErr.message)) return json(404, { error: 'User not found', rejected: true })
        throw new Error(`admin_apply_account_action failed: ${applyErr.message}`)
      }
      const a = (applied ?? null) as { ban_status?: string; suspended_until?: string | null; state_changed?: boolean } | null
      if (!a || typeof a.ban_status !== 'string') return json(404, { error: 'User not found', rejected: true })
      // The transaction wrote its own set_ban_status row; this one records the
      // admin action as the tool named it.
      await writeAdminAudit(admin, {
        adminId: userData.user.id,
        action: 'apply_account_action',
        targetType: 'user',
        targetId: targetUserId,
        details: { kind, reason, suspended_until: until, applied: a },
        source: 'admin-user-actions',
      }, postSlackOpsAlert)

      // FTU-1640: the member's notice is sent HERE, after the standing landed.
      // BanDialog used to send it through create-notification, whose email sits
      // behind the member's System alerts setting (and a banned member can't
      // open the bell). Account standing is transactional: the bell row is
      // written and the AdminActionEmail is always queued, never gated on a
      // preference. email_sent / notified go back so the admin is told when
      // either didn't go out.
      const suspendedUntil = a.suspended_until ?? until
      const notice = accountActionNotice(kind, reason, suspendedUntil ? new Date(suspendedUntil) : null)
      const notified = await notifyUser({
        user_id: targetUserId,
        title: notice.title,
        message: notice.bellMessage,
        type: 'warning',
        link: notice.link,
      }, `apply_account_action(${kind})`)
      let emailResult: { ok: boolean; error?: string } = { ok: false }
      if (profile.email) {
        const actionAppUrl = getAppUrl()
        const { html, text } = await renderEmail(
          React.createElement(AdminActionEmail, {
            preheader: notice.preheader,
            title: notice.title,
            greetingName: profile.full_name || 'there',
            paragraphs: [notice.lead],
            // The member-facing reason only (BanDialog's private note never
            // reaches p_reason). React escapes it as a JSX child.
            callouts: [
              ...(reason.trim() ? [{ tone: 'note' as const, body: reason.trim() }] : []),
              { tone: 'plain' as const, body: ACCOUNT_ACTION_MISTAKE_LINE },
            ],
            ctaUrl: `${actionAppUrl}${notice.ctaPath}`,
            ctaLabel: notice.ctaLabel,
          }),
        )
        emailResult = await queueEmail(admin, {
          to: profile.email,
          subject: notice.title,
          html,
          text,
          templateName: 'admin_account_action',
          replyTo: SUPPORT_EMAIL,
        })
        if (!emailResult.ok) console.error('[admin-user-actions] apply_account_action email not queued:', emailResult.error)
      } else {
        console.error('[admin-user-actions] apply_account_action: the member has no email on file; no email sent')
      }

      return json(200, {
        success: true,
        appliedBanStatus: a.ban_status,
        appliedSuspendedUntil: a.suspended_until ?? null,
        stateChanged: a.state_changed === true,
        notified,
        ...emailStatusFields(emailResult),
      })
    }

    if (!profile?.email) {
      return new Response(JSON.stringify({ error: 'User email not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Canonical base URL. Was a local `SITE_URL` built from a hardcoded
    // ROOT_DOMAIN, which disagreed with the rest of the product.
    const appUrl = getAppUrl()
    // Passed straight into JSX, which escapes it — and only once, so readers
    // never see &#39; in their mail client the way a double-escaped value would.
    const fullName = profile.full_name || 'there'
    // FTU-1676: member emails greet by first name ("Hey Jane,"), like every other member email; fullName stays for
    // the operator alert's 'User name'.
    const greetingName = getGreetingName(profile.full_name)

    // ---- Action handlers ----
    if (action === 'grant_admin') {
      // The enforce_admin_role_grant_insert trigger on user_roles admits ONLY
      // service_role writes, so AdminSettings' old direct client insert could
      // never succeed — every "add admin" tap failed against the trigger.
      // This service-role path is the sanctioned channel; the caller was
      // already verified as an admin above.
      const { error: grantErr } = await admin.from('user_roles')
        .insert({ user_id: targetUserId, role: 'admin' })
      if (grantErr) {
        if (grantErr.code === '23505') {
          return new Response(JSON.stringify({ error: 'User is already an admin.' }), {
            status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        throw new Error(`Failed to grant admin: ${grantErr.message}`)
      }

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: 'grant_admin_role',
        target_id: targetUserId,
        target_type: 'user',
        details: { name: profile.full_name },
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (action === 'manual_verify') {
      const { error: verifyErr } = await admin.from('profiles').update({
        idv_status: 'verified',
        idv_confidence: 100,
        idv_failure_reason: null,
        legacy_manual_review: true,
      } as any).eq('user_id', targetUserId)
      if (verifyErr) throw new Error(`Failed to verify user: ${verifyErr.message}`)

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: 'manual_verify_user',
        target_id: targetUserId,
        target_type: 'user',
        details: { note },
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      await notifyUser({
        user_id: targetUserId,
        // F469 family (audit 11-10): the push says what the email says, without "admin" or "manually".
        title: 'Your ID check is done',
        message: 'Our team checked your ID. You can send offers, head out on jobs you\'re hired for, and take deliveries.',
        type: 'success',
        link: '/home',
      }, 'manual_verify')

      const { html, text } = await renderEmail(
        React.createElement(AdminActionEmail, {
          // F159/F166/F188 (owner's message review 11-09): plain words, the app's name on the button and subject.
          preheader: 'Our team checked your ID. You won\'t be asked again.',
          title: 'Your ID check is done',
          greetingName,
          paragraphs: [
            [
              'Our team ',
              { accent: 'checked your ID' },
              '. You can send offers, head out on jobs you\'re hired for, and take deliveries. You won\'t be asked again.',
            ],
          ],
          ctaUrl: `${appUrl}/home`,
          ctaLabel: 'Open Louisiana Helpr',
        }),
      )
      const emailResult = await queueEmail(admin, {
        to: profile.email,
        subject: 'Your ID check is done on Louisiana Helpr',
        html,
        text,
        templateName: 'admin_manual_verify',
        replyTo: SUPPORT_EMAIL,
      })
      if (!emailResult.ok) console.error('[admin-user-actions] manual_verify email not queued:', emailResult.error)

      return new Response(JSON.stringify({ success: true, ...emailStatusFields(emailResult) }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (action === 'idv_reject') {
      // NOT a terminal punishment. 'failed' is a readable, reversible parking
      // state — the review queue lists it beside 'manual_review' precisely so
      // another admin can pick the person back up. The reason is required by
      // the client and stored, because it is the only thing the Helpr and the
      // next admin have to go on.
      const { data: rejectRows, error: rejectErr } = await admin.from('profiles').update({
        idv_status: 'failed',
        idv_failure_reason: note || ID_REJECT_FALLBACK,
      } as any).eq('user_id', targetUserId).select('user_id')
      if (rejectErr) throw new Error(`Failed to reject verification: ${rejectErr.message}`)
      if (!rejectRows || rejectRows.length === 0) {
        throw new Error('Failed to reject verification: no profile row matched.')
      }

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: 'idv_reject',
        target_id: targetUserId,
        target_type: 'user',
        details: { note },
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      // FTU-0756: what the member can still do, and what needs the ID; the admin's reason leads when given.
      const rejectLead = note ? note.trim().replace(/[.\s]*$/, '.') : 'Our team couldn\'t approve your ID check.'
      const rejectTail = 'You can still post a job and use Declutter. Contact support and we\'ll help you sort it out.'
      // FTU-1641: the bell notice, an email (manual_verify and request_id_reupload both email), the admin's reason in
      // both, and one next step: write to us, with the topic and subject filled in.
      const idSupportPath = '/support?topic=message&subject=ID%20check'
      await notifyUser({
        user_id: targetUserId,
        title: 'We couldn\'t approve your ID',
        message: `${rejectLead} ${rejectTail}`,
        type: 'warning',
        link: idSupportPath,
      }, 'idv_reject')

      // FTU-0756: what the member can still do, and what needs the ID. FTU-1641: the admin's reason as a callout.
      const { html, text } = await renderEmail(
        React.createElement(AdminActionEmail, {
          preheader: 'Our team couldn\'t approve your ID check. You can still post a job and use Declutter.',
          title: 'We couldn\'t approve your ID',
          greetingName,
          paragraphs: [
            'Our team looked at your ID check and couldn\'t approve it.',
            'You can still post a job and use Declutter. Sending offers, working jobs and taking deliveries need a verified ID.',
            'Message us and we\'ll help you sort it out.',
          ],
          // Admin-authored text as a JSX child (React escapes it), as in request_id_reupload.
          callouts: note
            ? [{ tone: 'note' as const, body: [{ b: 'Why:' }, ' ', note] }]
            : [],
          ctaUrl: `${appUrl}${idSupportPath}`,
          ctaLabel: 'Write to us',
        }),
      )
      const emailResult = await queueEmail(admin, {
        to: profile.email,
        subject: 'Louisiana Helpr: we couldn\'t approve your ID',
        html,
        text,
        templateName: 'admin_idv_reject',
        replyTo: SUPPORT_EMAIL,
      })
      if (!emailResult.ok) console.error('[admin-user-actions] idv_reject email not queued:', emailResult.error)

      return new Response(JSON.stringify({ success: true, ...emailStatusFields(emailResult) }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (action === 'request_id_reupload') {
      // 'action_needed' was never a legal value. profiles_idv_status_check
      // allows only not_started/pending/processing/verified/failed/
      // manual_review/skipped, so every call here threw 23514 and this action
      // has been completely dead. Reconciled to 'not_started' — the state that
      // genuinely means "you may start a verification".
      //
      // The attempt counter is reset in the same write, and that is the point
      // of the action, not a bonus. claim_idv_attempt caps at ONE attempt, so
      // leaving the count alone would send the Helpr an email asking them to
      // re-upload and then refuse them with attempt_limit_reached — a second
      // dead end dressed up as a fix. An admin asking for a re-upload IS the
      // decision to grant another attempt.
      // Through admin_idv_request_reupload (20261022010525): a VERIFIED ID
      // leaves 'verified' only by a decision or this admin RPC (the table
      // trigger zz_profiles_idv_verified_is_final refuses every other writer).
      // PGRST202 (migration not deployed yet): the direct write it replaces,
      // which the trigger cannot refuse because the trigger is not there either.
      const { data: reuploadCount, error: rpcErr } = await admin.rpc('admin_idv_request_reupload', {
        p_user_id: targetUserId,
        p_note: note || null,
      })
      let reuploadMatched = typeof reuploadCount === 'number' && reuploadCount > 0
      if (rpcErr?.code === 'PGRST202') {
        console.warn('[admin-user-actions] admin_idv_request_reupload not deployed yet (PGRST202): direct write')
        const { data: reuploadRows, error: reuploadErr } = await admin.from('profiles').update({
          idv_status: 'not_started',
          idv_attempt_count: 0,
          idv_failure_reason: note || 'ID document was unclear. Please re-upload.',
        } as any).eq('user_id', targetUserId).select('user_id')
        if (reuploadErr) throw new Error(`Failed to update IDV status: ${reuploadErr.message}`)
        reuploadMatched = !!reuploadRows && reuploadRows.length > 0
      } else if (rpcErr) {
        throw new Error(`Failed to update IDV status: ${rpcErr.message}`)
      }
      if (!reuploadMatched) {
        throw new Error('Failed to update IDV status: no profile row matched.')
      }

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: 'request_id_reupload',
        target_id: targetUserId,
        target_type: 'user',
        details: { note },
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      await notifyUser({
        user_id: targetUserId,
        // FTU-0755: the check takes live photos (nothing to "upload"), and only
        // the ID step waits on this, not the whole account.
        title: 'Please retake your ID photos',
        message: note || "We couldn't read your last ID photos. Stripe will ask for a new photo of your ID and a selfie.",
        type: 'warning',
        // F465 (audit 11-10): straight to the ID step, like the email's button.
        link: '/home?verify_id=1',
      }, 'request_id_reupload')

      const { html, text } = await renderEmail(
        React.createElement(AdminActionEmail, {
          preheader: "We couldn't read your last ID photos. Please retake them.",
          title: 'Please retake your ID photos',
          greetingName,
          paragraphs: [
            "Our team couldn't read the photos from your last ID check. Stripe will ask for a new photo of your ID and a selfie. It takes about 2 minutes.",
          ],
          // `note` is admin-authored free text landing in an HTML document. It
          // used to be interpolated raw, then hand-escaped; as a JSX child
          // React escapes it, exactly as in the formal_warning branch.
          callouts: note
            ? [{ tone: 'note' as const, body: [{ b: 'Note from our team:' }, ' ', note] }]
            : [],
          // F185 (owner's message review 11-09): straight to the ID step (the ?verify_id=1 entry link every ID-check
          // notice uses), not the top of the profile; F184: "Note from our team", not staff jargon.
          ctaUrl: `${appUrl}/home?verify_id=1`,
          ctaLabel: 'Retake my ID photos',
        }),
      )
      const emailResult = await queueEmail(admin, {
        to: profile.email,
        subject: 'Louisiana Helpr: please retake your ID photos',
        html,
        text,
        templateName: 'admin_id_reupload',
        replyTo: SUPPORT_EMAIL,
      })
      if (!emailResult.ok) console.error('[admin-user-actions] request_id_reupload email not queued:', emailResult.error)

      return new Response(JSON.stringify({ success: true, ...emailStatusFields(emailResult) }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (action === 'reset_password') {
      // Generate a Supabase recovery link
      const { data: linkData, error: linkErr } = await (admin.auth.admin as any).generateLink({
        type: 'recovery',
        email: profile.email,
        options: { redirectTo: `${appUrl}/reset-password` },
      })
      if (linkErr) {
        return new Response(JSON.stringify({ error: linkErr.message }), {
          status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const actionLink = linkData?.properties?.action_link || `${appUrl}/forgot-password`

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: 'send_password_reset',
        target_id: targetUserId,
        target_type: 'user',
        details: {},
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      const { html, text } = await renderEmail(
        React.createElement(AdminActionEmail, {
          // F162/F159/F188 (owner's message review 11-09): "Tap" like every other email, sentence-case button.
          preheader: 'Our team sent you a password reset link. It works once, for a short time.',
          title: 'Reset your password',
          greetingName,
          paragraphs: [
            'Our team sent you a password reset link. Tap the button below to choose a new password. The link works once, and only for a short time.',
            // F471 (audit 11-10): what to do when the email was not expected.
            'Didn\'t expect this? Reply and tell us. Your password stays the same until you choose a new one.',
          ],
          ctaUrl: actionLink,
          ctaLabel: 'Choose a new password',
        }),
      )
      const emailResult = await queueEmail(admin, {
        to: profile.email,
        subject: 'Reset your Louisiana Helpr password',
        html,
        text,
        templateName: 'admin_password_reset',
        replyTo: SUPPORT_EMAIL,
      })
      if (!emailResult.ok) console.error('[admin-user-actions] reset_password email not queued:', emailResult.error)

      return new Response(JSON.stringify({ success: true, ...emailStatusFields(emailResult) }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (action === 'formal_warning') {
      // F191 + F466/F502 (11-10): both ladders are real and apply side by side (this count reads every warning row,
      // automatic ones too). FTU-1650 (Q3-44): a strike push or email names only the next step on the team ladder
      // (teamStrikeNextStep) and the push opens the member's Warnings tab; the full two-ladder text is not repeated.
      // 3-strike system: 1st = warning, 2nd = final warning (banner shown in app), 3rd = 7-day auto-suspension
      // Count prior strikes (warning + final_warning) to determine escalation tier
      // Fail CLOSED on a read fault. The error used to be dropped, and that is
      // not a cosmetic omission: on any read failure PostgREST returns
      // `count === null`, `(priorStrikes || 0)` turns that into 0,
      // `strikeNumber` becomes 1, and a user who has earned a 3rd strike (a
      // 7-day auto-suspension) is handed "Formal warning (Strike 1 of 3)"
      // instead. The response still reports `success: true, strike_number: 1`
      // and the `admin_audit_log` row records `prior_strikes: 0`, so the audit
      // trail actively misstates what happened — the consequence ladder is
      // silently reset by a transient database blip.
      const { count: priorStrikes, error: strikeCountErr } = await admin.from('user_violations')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', targetUserId)
        .in('action_taken', ['warning', 'final_warning'])
      if (strikeCountErr) {
        console.error('[admin-user-actions] strike count read failed:', strikeCountErr.message)
        return new Response(
          JSON.stringify({ error: "Couldn't read this user's strike history, so the escalation tier can't be determined. Nothing was changed — please try again." }),
          { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }

      // FTU-1638: "warn without a strike" (bypass) used to save a COUNTED row
      // while the email named a lower strike, so a member told "strike 2 of 3"
      // was really at 3 and their next strike suspended them. A bypass now
      // writes no strike row and changes no standing (strike rows are written
      // only by admin_apply_account_action, Q1494); the warning is recorded in
      // the audit log with strike_added: false, and the member is told plainly
      // that no strike was added.
      if (bypassStrike) {
        const { error: noteAuditErr } = await admin.from('admin_audit_log').insert({
          admin_id: userData.user.id,
          action: 'formal_warning',
          target_id: targetUserId,
          target_type: 'user',
          details: { note, reason_category: reasonCategory, strike_number: priorStrikes || 0, prior_strikes: priorStrikes || 0, bypass_strike: true, strike_added: false },
        })
        // The audit row is the only record of a no-strike warning: fail loudly.
        if (noteAuditErr) throw new Error(`Failed to record the warning: ${noteAuditErr.message}`)
        const noteTitle = 'A warning from our team (no strike added)'
        await notifyUser({
          user_id: targetUserId,
          title: noteTitle,
          message: `${note || "Our team noticed something that breaks a community rule."} No strike was added this time.`,
          type: 'warning',
          link: '/rules',
        }, 'formal_warning(no strike)')
        const noteEmail = await renderEmail(
          React.createElement(AdminActionEmail, {
            preheader: 'A warning from our team. No strike was added to your account.',
            title: noteTitle,
            greetingName,
            paragraphs: [note ? 'We\'re writing about something on your account that breaks our community rules:' : STRIKE_NO_NOTE_LINE],
            callouts: [
              ...(note ? [{ tone: 'note' as const, body: note }] : []),
              { tone: 'plain' as const, body: ['No strike was added this time. ', teamStrikeNextStep(priorStrikes || 0)] },
            ],
            ctaUrl: `${appUrl}/rules`,
            ctaLabel: 'Read the community rules',
          }),
        )
        const noteEmailResult = await queueEmail(admin, {
          to: profile.email,
          subject: 'Louisiana Helpr: a warning from our team (no strike added)',
          html: noteEmail.html,
          text: noteEmail.text,
          templateName: 'admin_formal_warning',
          replyTo: SUPPORT_EMAIL,
        })
        if (!noteEmailResult.ok) console.error('[admin-user-actions] formal_warning(no strike) email not queued:', noteEmailResult.error)
        return new Response(JSON.stringify({
          success: true,
          strike_number: priorStrikes || 0,
          action_taken: 'note',
          ...emailStatusFields(noteEmailResult),
        }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      const effectivePriorStrikes = priorStrikes || 0
      const strikeNumber = effectivePriorStrikes + 1
      let actionTaken: 'warning' | 'final_warning' | 'suspension' = 'warning'
      let cancelBidsAfterStrike = false
      let banStatusUpdate: any = { ban_status: 'warned' }
      let notifTitle = 'Formal warning (strike 1 of 3)'
      let notifMsg = strikePushBody(note || 'You\'ve received a formal warning for breaking a community rule.', 1)
      let emailSubject = 'Louisiana Helpr: formal warning on your account'
      let emailHeading = 'Formal warning (strike 1 of 3)'
      let emailPreheader = 'A formal warning on your Louisiana Helpr account (strike 1 of 3).'
      // The escalation line is DATA now, not an HTML string. It used to be a
      // template literal interpolating a brand token, and HAD to be written
      // with backticks — as a single-quoted literal the ${...} shipped
      // verbatim into the email body. There is no string left to get wrong.
      let escalation: AdminActionCallout = {
        tone: 'plain',
        body: [
          'This is your ',
          { b: '1st strike from our team' },
          '. ',
          teamStrikeNextStep(1),
        ],
      }

      if (strikeNumber === 2) {
        actionTaken = 'final_warning'
        banStatusUpdate = { ban_status: 'final_warning' }
        notifTitle = 'Final warning (strike 2 of 3)'
        notifMsg = strikePushBody(note || 'You\'ve received a final warning.', 2, 'A warning banner now shows at the top of your app.')
        // F182 (owner's message review 11-09): no shouting caps; the brand's full name.
        emailSubject = 'Louisiana Helpr: final warning on your account'
        emailHeading = 'Final warning (strike 2 of 3)'
        emailPreheader = 'A final warning on your Louisiana Helpr account: one more strike pauses it for 7 days.'
        escalation = {
          tone: 'alert',
          body: [
            { b: 'This is your final warning (2nd strike from our team).' },
            ' A warning banner now shows at the top of your app. ',
            teamStrikeNextStep(2),
          ],
        }
      } else if (strikeNumber >= 3) {
        actionTaken = 'suspension'
        const suspendUntil = new Date()
        suspendUntil.setDate(suspendUntil.getDate() + 7)
        banStatusUpdate = { ban_status: 'temp_banned', auto_suspended_until: suspendUntil.toISOString() }
        // Not 'Account suspended for 7 days': trg_email_jobs_notice emails that title (the automatic rules send no email of
        // their own), and this action queues its own below, with the reason and the day it ends. One email.
        notifTitle = 'Your account is paused for 7 days'
        // F183 (owner's message review 11-09): the restore moment in Louisiana time and the house style, never the
        // server's UTC toLocaleDateString(); "applications", the app's word, not "bids".
        const restoreLabel = centralDateTimeLabel(suspendUntil)
        notifMsg = `Your account is paused until ${restoreLabel}. ${note ? 'Reason: ' + asSentence(note) : 'This is your 3rd strike from our team.'} Your open job applications were withdrawn. Tap to see your record.`
        emailSubject = 'Louisiana Helpr: your account is paused for 7 days'
        emailHeading = 'Account suspended for 7 days'
        emailPreheader = `Your Louisiana Helpr account is paused for 7 days after a third strike. You can use it again on ${restoreLabel}.`
        escalation = {
          tone: 'alert',
          body: [
            { b: 'Your account has reached 3 strikes and is now paused.' },
            ' You can use Louisiana Helpr again on ',
            { b: restoreLabel },
            '. Your open job applications were withdrawn. ',
            teamStrikeNextStep(strikeNumber),
          ],
        }

        // Active bids are cancelled once the suspension is written (below).
        cancelBidsAfterStrike = true

        postSlackOpsAlert({
          kind: 'auto_suspended',
          severity: 'critical',
          title: 'User auto-suspended (3 strikes)',
          message: `User has been auto-suspended for 7 days after a 3rd violation.`,
          fields: {
            'User ID': targetUserId,
            'User name': fullName,
            'Suspended until': suspendUntil.toISOString().slice(0, 10),
            Reason: note?.slice(0, 200) || '—',
          },
          // `?view=`, not `?tab=`, and `people`, not `users`. Admin.tsx:47
          // reads `searchParams.get("view")` and its `View` union (Admin.tsx:45)
          // has no `users` member — `isRealView` then bounces an unknown view
          // to home, so this alert (the one that pages someone about a 3-strike
          // auto-suspension) landed on the admin landing page and dropped the
          // `?user=` id, which AdminUsers only reads once the people view has
          // actually mounted.
          link: `${appUrl}/admin?view=people&user=${targetUserId}`,
        })
      }

      const violationDescription = reasonCategory
        ? `[${reasonCategory}] ${note}${bypassStrike ? ' (bypass: previous strike forgiven)' : ''}`
        : `${note}${bypassStrike ? ' (bypass: previous strike forgiven)' : ''}`
      // Q1494: the strike and the standing in ONE transaction
      // (admin_apply_account_action); an open ban settlement review refuses
      // both before either is written, instead of leaving the strike behind a
      // refused status write.
      const { error: applyErr } = await admin.rpc('admin_apply_account_action', {
        p_user_id: targetUserId,
        p_admin_id: userData.user.id,
        p_action: actionTaken === 'suspension' ? 'suspension' : (actionTaken === 'final_warning' ? 'final_warning' : 'formal_warning'),
        p_reason: violationDescription,
        p_suspended_until: banStatusUpdate.auto_suspended_until ?? null,
        p_record_strike: true,
      })
      if (applyErr) {
        if (applyErr.code === 'PGRST202') {
          // The function ships with its migration; in the minutes between the
          // two deploys it does not exist yet (PGRST202). Nothing was written.
          return new Response(JSON.stringify({ error: "This action is being updated. Nothing was changed - try again in a few minutes.", code: 'not_deployed' }), {
            status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        if (/ban_review_open/.test(applyErr.message)) {
          return new Response(JSON.stringify({
            error: 'This account is under a ban settlement review. Confirm or lift it under Fraud → Ban settlement reviews first. Nothing was changed.',
            code: 'ban_review_open',
          }), { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }
        // FTU-1636: a strike never lowers or re-dates a ban; nothing was written.
        if (/already_banned/.test(applyErr.message)) {
          return new Response(JSON.stringify({ error: ALREADY_BANNED_MESSAGE, code: 'already_banned' }), {
            status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        throw new Error(`Failed to record the strike: ${applyErr.message}`)
      }
      if (cancelBidsAfterStrike) {
        // Cancel all pending applications (active bids), once the suspension is in.
        await admin.from('applications').update({ status: 'rejected' } as any)
          .eq('helper_id', targetUserId).eq('status', 'pending')
      }

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: actionTaken === 'suspension' ? 'auto_suspend_3_strikes' : (actionTaken === 'final_warning' ? 'final_warning' : 'formal_warning'),
        target_id: targetUserId,
        target_type: 'user',
        details: { note, reason_category: reasonCategory, strike_number: strikeNumber, prior_strikes: priorStrikes || 0, bypass_strike: bypassStrike },
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      await notifyUser({
        user_id: targetUserId,
        title: notifTitle,
        message: notifMsg,
        type: 'warning',
        link: STRIKE_PUSH_LINK,
      }, `formal_warning(strike ${strikeNumber})`)

      const { html, text } = await renderEmail(
        React.createElement(AdminActionEmail, {
          preheader: emailPreheader,
          title: emailHeading,
          greetingName,
          // F182 (owner's message review 11-09): with no admin note the colon led straight into the escalation box and
          // the email never said what the strike was for. A blank note now gets a plain sentence that offers to explain.
          paragraphs: [
            note
              ? (strikeNumber >= 3
                // F184 (owner's message review 11-09): plain words, not "platform policy violation".
                ? 'Your account is paused because something on it broke our community rules a third time:'
                : 'We\'re writing because something on your account broke our community rules:')
              : STRIKE_NO_NOTE_LINE,
          ],
          // `note` is admin-authored free text; React escapes it as a JSX child,
          // which is what the hand-applied htmlEscape() used to do here.
          callouts: [
            ...(note ? [{ tone: 'note' as const, body: note }] : []),
            escalation,
          ],
          ctaUrl: `${appUrl}/rules`,
          ctaLabel: 'Read the rules',
        }),
      )
      const emailResult = await queueEmail(admin, {
        to: profile.email,
        subject: emailSubject,
        html,
        text,
        templateName: 'admin_formal_warning',
        replyTo: SUPPORT_EMAIL,
      })
      if (!emailResult.ok) console.error('[admin-user-actions] formal_warning email not queued:', emailResult.error)

      return new Response(JSON.stringify({
        success: true,
        strike_number: strikeNumber,
        action_taken: actionTaken,
        ...emailStatusFields(emailResult),
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // ---- Ban review (ALL consequence ladders) ----
    // The action names still say "message" for wire compatibility with
    // AdminBanReview.tsx, but this queue has not been message-only since
    // 20260829030000: off_platform, cancel_with_helper, job_denial and (since
    // 20260831183302) no_show all land here. Every sentence a user reads out of
    // this block therefore comes from ./banReviewCopy.ts keyed on the case's own
    // violation_type — never a hard-coded one, which is how a helper banned for
    // no-shows was told it was about messages.
    //
    // Both branches are the ONLY way such a case turns into (or
    // stops being) a ban. The caller was verified as an admin above, and every
    // decision writes an admin_audit_log row, so a permanent ban always names
    // the human who chose it — the old client path named the offender.
    if (action === 'confirm_message_ban' || action === 'dismiss_message_ban_review') {
      const violationId: string | null = body.violationId ?? null
      const confirming = action === 'confirm_message_ban'

      // What kind of case is this? Read it BEFORE anything is written, because
      // both the stored ban reason and the sentence the user is shown are
      // derived from it — and because the close step below sets action_taken,
      // after which the pending rows can no longer be found.
      //
      // Scoped exactly the way the close is scoped: one row when the client
      // named a violation (it always does), otherwise every open case for the
      // user, which is the same set the close will dispose of. If that set
      // spans more than one kind, banReviewCopy() falls back to neutral wording
      // rather than picking one of them.
      const typeQuery = admin.from('user_violations').select('violation_type')
      const { data: caseRows, error: caseErr } = violationId
        ? await typeQuery.eq('id', violationId)
        : await typeQuery.eq('user_id', targetUserId).eq('action_taken', 'pending_ban_review')
      if (caseErr) {
        // Not fatal — a decision must not fail because its label could not be
        // read. The fallback copy is vague but true.
        console.error('[admin-user-actions] could not read violation type for review copy:', caseErr.message)
      }
      const caseTypes: string[] = (caseRows ?? []).map((r: { violation_type: string }) => r.violation_type)
      const copy = banReviewCopy(caseTypes)

      // Did this decision actually change anything? A second press of Confirm
      // used to append a SECOND permanent `user_bans` row, a second audit row
      // and a second "Account permanently banned" notification — `user_bans`
      // has no unique constraint (20260311015019:28-37) and there was no
      // pre-check. The "double-tap is harmless" note further down covers only
      // the queue close, which is scoped by `action_taken = 'pending_ban_review'`
      // and therefore genuinely idempotent; the ban insert was not.
      //
      // The guard lives here rather than in a unique index because ten other
      // call sites write this table (six consequence-ladder RPCs, BanDialog,
      // the reliability shield, the offer-expiry sweep) and a partial unique
      // index would turn a legitimate escalation — temp ban already active,
      // then a permanent one — into an unhandled 23505 in code this lane does
      // not own. Raised for a follow-up that can change all of them together.
      let stateChanged = true
      if (confirming) {
        // Q1494: the ban row and the standing in ONE transaction
        // (admin_apply_account_action). It refuses an open ban settlement
        // review up front (Q1414) and, because the standing is written first,
        // a review opened after that check rolls the whole call back instead
        // of leaving a ban row behind. An account already permanently banned
        // gets no second ban row (ban_row_written false): fall through to the
        // queue close and the audit row (the admin really did press the
        // button) but do not re-notify. No new strike: the case's own
        // pending_ban_review row is closed below.
        const { data: applied, error: applyErr } = await admin.rpc('admin_apply_account_action', {
          p_user_id: targetUserId,
          p_admin_id: userData.user.id,
          p_action: 'permanent',
          p_reason: note || copy.banReason,
          p_suspended_until: null,
          p_record_strike: false,
        })
        if (applyErr) {
          if (applyErr.code === 'PGRST202') {
            // The function ships with its migration; in the minutes between the
            // two deploys it does not exist yet (PGRST202). Nothing was written.
            return new Response(JSON.stringify({ error: "This action is being updated. Nothing was changed - try again in a few minutes.", code: 'not_deployed' }), {
              status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            })
          }
          if (/ban_review_open/.test(applyErr.message)) {
            return new Response(JSON.stringify({
              error: 'This account is under a ban settlement review. Confirm or lift it under Fraud → Ban settlement reviews first. Nothing was changed.',
              code: 'ban_review_open',
            }), { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
          }
          throw new Error(`Failed to apply the ban: ${applyErr.message}`)
        }
        const a = (applied ?? null) as { ban_row_written?: boolean } | null
        if (!a) throw new Error('Failed to apply the ban: no result was returned.')
        stateChanged = a.ban_row_written === true
      } else {
        // Dismissed: undo the reversible restriction the ladder applied. Only
        // lift a suspension that is still auto-managed — a manual admin ban
        // (auto_suspended_until IS NULL) must not be washed away by a dismissal.
        const { data: liftRows, error: liftErr } = await admin.from('profiles')
          .update({ ban_status: 'active', auto_suspended_until: null })
          .eq('user_id', targetUserId)
          .eq('ban_status', 'temp_banned')
          .not('auto_suspended_until', 'is', null)
          .select('user_id')
        if (liftErr) throw new Error(`Failed to lift restriction: ${liftErr.message}`)
        // Zero rows is legitimate here — the case may have been dismissed
        // already, or the restriction was never a temp ban. It just means
        // there is nothing new to tell the user about.
        stateChanged = !!liftRows && liftRows.length > 0
      }

      // Close the queue item so it stops rendering. Scoped to the one row when
      // an id was given, otherwise every open case for this user — either way
      // re-running the same decision is a no-op, so a double-tap is harmless.
      const closeQuery = admin.from('user_violations')
        .update({ action_taken: confirming ? 'permanent_ban' : 'review_dismissed' })
        .eq('action_taken', 'pending_ban_review')
      const { error: closeErr } = violationId
        ? await closeQuery.eq('id', violationId)
        : await closeQuery.eq('user_id', targetUserId)
      if (closeErr) throw new Error(`Failed to close review: ${closeErr.message}`)

      const { error: auditErr } = await admin.from('admin_audit_log').insert({
        admin_id: userData.user.id,
        action: confirming ? 'confirm_message_ban' : 'dismiss_message_ban_review',
        target_id: targetUserId,
        target_type: 'user',
        details: { note, violation_id: violationId, violation_types: caseTypes, no_op: !stateChanged },
      })
      if (auditErr) console.error('[admin-user-actions] audit log write FAILED — privileged action has no trail:', auditErr.message)

      // Only tell the user when their state actually moved. Re-notifying on a
      // repeat press told a banned person they had just been banned again.
      let notified = false
      if (stateChanged) {
        notified = await notifyUser(
          confirming
            ? {
                user_id: targetUserId,
                title: 'Account permanently banned',
                // One sentence, built from the case's own violation type — see
                // ./banReviewCopy.ts. This used to be hard-coded to "blocked
                // messages" for every ladder feeding this queue.
                message: banConfirmedMessage(copy, SUPPORT_EMAIL),
                type: 'warning',
                link: '/account-banned',
              }
            : {
                user_id: targetUserId,
                title: ACCOUNT_REOPENED_TITLE, // FTU-1649: one shared notice
                // Same source of truth as the ban sentence. This used to end with
                // "Keep chats and payments on Helpr" for every ladder — messaging
                // advice handed to someone whose case was about no-shows.
                message: banDismissedMessage(copy),
                type: 'success',
                link: ACCOUNT_REOPENED_LINK,
              },
          confirming ? 'confirm_message_ban' : 'dismiss_message_ban_review',
        )
      }

      return new Response(JSON.stringify({ success: true, already_applied: !stateChanged, notified }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ error: 'Unknown action' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('admin-user-actions error', err)
    // Generic client-safe message; detail is logged above (EF-5, 2026-09-15).
    return new Response(JSON.stringify({ error: 'Something went wrong performing that action. Please try again.' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})

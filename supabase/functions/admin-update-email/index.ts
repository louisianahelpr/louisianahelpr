import * as React from 'npm:react@18.3.1'
import { getUserTwoStep } from '../_shared/twoStepUser.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFull as corsHeaders } from '../_shared/cors.ts'
import { queueEmail, SUPPORT_EMAIL } from '../_shared/resend.ts'
import { AdminEmailChangedEmail, AdminNewLoginEmail } from '../_shared/email-templates/email-changed.tsx'
import { renderEmail } from '../_shared/email-templates/render.ts'
import { serve } from "../_shared/buildStamp.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!
    const anonKey = (Deno.env.get('PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY'))!

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // Verify the caller is a signed-in admin (and gave their two-step code, if they use one)
    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const token = authHeader.replace('Bearer ', '')
    const { data: caller, error: callerErr } = await getUserTwoStep(supabaseUser, token)
    if (callerErr || !caller?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const adminId = caller.user.id
    // Distinguish "not an admin" from "couldn't check". This still fails
    // CLOSED, but a transient RPC failure now returns a truthful 503 instead of
    // telling a legitimate admin they are Forbidden.
    const { data: isAdmin, error: roleError } = await supabaseAdmin.rpc('has_role', {
      _user_id: adminId,
      _role: 'admin',
    })
    if (roleError) {
      console.error('[admin-update-email] has_role check failed:', roleError.message)
      return new Response(JSON.stringify({ error: "Couldn't verify permissions. Please retry." }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (!isAdmin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { userId, newEmail } = await req.json()
    const normalizedEmail = typeof newEmail === 'string' ? newEmail.trim().toLowerCase() : ''

    if (!userId || !normalizedEmail) {
      return new Response(JSON.stringify({ error: 'userId and newEmail are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(normalizedEmail)) {
      return new Response(JSON.stringify({ error: 'Invalid email format' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Capture the current email BEFORE any update so we can notify the old
    // address and write an accurate audit log entry.
    const { data: targetUserData } = await supabaseAdmin.auth.admin.getUserById(userId)
    const oldEmail: string | null = targetUserData?.user?.email ?? null

    // 1) Fast profile-level conflict check
    const { data: conflictingProfiles, error: conflictErr } = await supabaseAdmin
      .from('profiles')
      .select('user_id, email')
      .neq('user_id', userId)
      .ilike('email', normalizedEmail)
      .limit(1)

    if (conflictErr) {
      console.error('Failed checking email conflict:', conflictErr)
      return new Response(JSON.stringify({ error: 'Unable to validate email availability right now' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Any other holder refuses the change. (A `denied` holder used to have its
    // address auto-freed here; that state no longer exists, Q193/Q205c.)
    if (conflictingProfiles?.[0]) {
      return new Response(JSON.stringify({
        error: 'This email address is already in use by another active account.',
      }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 2) Auth-level conflict check (covers cases where profile email was already moved)
    let authHolderId: string | null = null
    let page = 1
    const perPage = 200

    while (!authHolderId && page <= 10) {
      const { data: usersPage, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({ page, perPage })
      if (usersErr || !usersPage?.users) {
        console.error('Failed listing auth users for conflict check:', usersErr)
        break
      }

      const holder = usersPage.users.find((u) => u.email?.toLowerCase() === normalizedEmail)
      if (holder) {
        authHolderId = holder.id
        break
      }

      if (usersPage.users.length < perPage) break
      page += 1
    }

    if (authHolderId && authHolderId !== userId) {
      return new Response(JSON.stringify({
        error: 'This email address is already in use by another active account.',
      }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Update email in auth.users via admin API
    const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      email: normalizedEmail,
      email_confirm: true,
    })

    if (authErr) {
      console.error('Auth update error:', authErr)
      if (authErr.message?.includes('duplicate') || authErr.message?.includes('unique') || authErr.message?.includes('already')) {
        return new Response(JSON.stringify({ error: 'This email address is already in use by another account.' }), {
          status: 409,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ error: `Auth update failed: ${authErr.message}` }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Update email in profiles table
    const { error: profileErr } = await supabaseAdmin
      .from('profiles')
      .update({ email: normalizedEmail })
      .eq('user_id', userId)

    // FTU-1653: a profile that keeps the old address sends every later admin
    // email (they read profiles.email) to the wrong inbox. Undo the login
    // change and say so, instead of logging it and reporting success.
    if (profileErr) {
      console.error('Profile email update failed:', profileErr)
      let rolledBack = false
      if (oldEmail) {
        const { error: rollbackErr } = await supabaseAdmin.auth.admin.updateUserById(userId, { email: oldEmail, email_confirm: true })
        rolledBack = !rollbackErr
        if (rollbackErr) console.error('[admin-update-email] auth rollback FAILED:', rollbackErr.message)
      }
      return new Response(JSON.stringify({
        error: rolledBack
          ? "Couldn't save the new email on their profile, so the login email was put back. Nothing changed; try again."
          : "Couldn't save the new email on their profile, and the login email couldn't be put back. Check this account before trying again.",
      }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Notify the user (in-app). Error-checked for the same reason the audit
    // insert below is: this is the only in-product signal that the address the
    // owner logs in with has changed, and a discarded error means they get no
    // signal and the admin still sees success.
    const { error: notifyError } = await supabaseAdmin.from('notifications').insert({
      user_id: userId,
      title: 'Email address updated',
      message: `Your email has been updated to ${normalizedEmail} by our team. Use this email to log in going forward.`,
      type: 'info',
      link: '/profile',
    })
    if (notifyError) console.error('[admin-update-email] in-app notification failed:', notifyError.message)

    // Write admin audit log
    // NOTE: a PostgrestBuilder is a lazy PromiseLike implementing `then` only —
    // it has no `.catch`. Chaining `.catch()` here threw a synchronous TypeError
    // AFTER the auth + profile email had already been changed, so the admin saw
    // a 500 on a change that had actually applied, the audit row was never
    // written, and the old-address security notification below never sent —
    // silently locking the owner out with no warning. Destructure instead.
    const { error: auditError } = await supabaseAdmin.from('admin_audit_log').insert({
      admin_id: adminId,
      action: 'update_email',
      target_id: userId,
      target_type: 'user',
      details: { old_email: oldEmail, new_email: normalizedEmail },
    })
    if (auditError) console.error('[admin-update-email] audit log failed:', auditError.message)

    // Notify the OLD address by email so the account owner knows their login
    // identity changed — they may no longer receive messages at the new address.
    //
    // This used to be a bare `fetch(...).then(...).catch(console.error)`: a
    // fire-and-forget send with no `email_send_log` row, so a failed security
    // notification left no trace and the admin was shown an unqualified
    // success either way. `queueEmail` writes the pending log row and enqueues
    // (the queue worker holds RESEND_API_KEY, so this function no longer needs
    // it), never throws, and returns `{ ok }` — reported below as
    // `notice_email_sent`. Deliberately non-fatal: the email change itself has
    // already committed and must not be reported as failed.
    let noticeEmailNeeded = false
    let noticeEmailSent = false
    if (oldEmail && oldEmail !== normalizedEmail) {
      noticeEmailNeeded = true
      // Both parts come from ONE react-email component: `renderEmail` returns
      // the HTML and react-email's own plaintext twin, so the two can never
      // drift, and both addresses are escaped by React instead of by a
      // hand-applied htmlEscape() call.
      const { html, text } = await renderEmail(
        React.createElement(AdminEmailChangedEmail, { oldEmail, newEmail: normalizedEmail }),
      )
      const noticeResult = await queueEmail(supabaseAdmin, {
        to: oldEmail,
        subject: 'Your Louisiana Helpr email address was changed',
        html,
        text,
        templateName: 'admin_email_changed_notice',
        replyTo: SUPPORT_EMAIL,
      })
      noticeEmailSent = noticeResult.ok
      if (!noticeResult.ok) {
        console.error('[admin-update-email] old-address notification not queued:', noticeResult.error)
      }
    }

    // FTU-1653: tell the new address it is now the login.
    const newNotice = await renderEmail(React.createElement(AdminNewLoginEmail, { newEmail: normalizedEmail }))
    const newNoticeResult = await queueEmail(supabaseAdmin, {
      to: normalizedEmail,
      subject: 'This is now your Louisiana Helpr login email',
      html: newNotice.html,
      text: newNotice.text,
      templateName: 'admin_email_changed_new_address',
      replyTo: SUPPORT_EMAIL,
    })
    if (!newNoticeResult.ok) console.error('[admin-update-email] new-address notice not queued:', newNoticeResult.error)

    console.log(`Admin ${adminId} updated email for user ${userId}: ${oldEmail ?? 'unknown'} → ${normalizedEmail}`)

    return new Response(JSON.stringify({
      success: true,
      notice_email_sent: noticeEmailSent,
      new_address_email_sent: newNoticeResult.ok,
      ...(noticeEmailNeeded && !noticeEmailSent
        ? { notice_email_error: 'Security notification to the previous address could not be queued.' }
        : {}),
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('[admin-update-email] error:', err)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
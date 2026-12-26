import { createClient } from 'npm:@supabase/supabase-js@2'
import { getUserTwoStep } from "../_shared/twoStepUser.ts"
import { serve } from "../_shared/buildStamp.ts";
import { getAppUrl } from "../_shared/appUrl.ts";
import { CONFIRM_LINK_PATH } from "../_shared/confirmLink.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

/**
 * Admin-triggered manual resend of the email verification message.
 * Bypasses the auto-cadence (admin can fire whenever) but still increments
 * the counter so it shows up in the admin UI.
 */
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = (Deno.env.get('PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY'))!
    const serviceKey = (Deno.env.get('SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!

    // Verify the caller is an admin
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: userRes, error: userErr } = await getUserTwoStep(userClient, authHeader)
    if (userErr || !userRes.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const admin = createClient(supabaseUrl, serviceKey)
    // Consolidated to the shared `has_role` RPC that admin-delete-user,
    // admin-update-email, and admin-user-actions all use. Previously this
    // function hand-rolled a `.from('user_roles').select('role').eq(...)`
    // check, which drifted when the role model changed. Reading through
    // has_role() means a future role-schema migration is one place, not four.
    // Distinguish "not an admin" from "couldn't check". This still fails
    // CLOSED, but a transient RPC failure now returns a truthful 503 instead of
    // telling a legitimate admin they are Forbidden.
    const { data: isAdmin, error: roleError } = await admin.rpc('has_role', {
      _user_id: userRes.user.id,
      _role: 'admin',
    })
    if (roleError) {
      console.error('[admin-resend-verification] has_role check failed:', roleError.message)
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

    const body = await req.json().catch(() => ({}))
    const userId: string | undefined = body?.userId
    if (!userId) {
      return new Response(JSON.stringify({ error: 'userId is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: profile, error: profErr } = await admin
      .from('profiles')
      .select('id, user_id, email, verification_email_count, email_verified')
      .eq('user_id', userId)
      .maybeSingle()

    if (profErr || !profile) {
      return new Response(JSON.stringify({ error: 'Profile not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if ((profile as any).email_verified) {
      return new Response(JSON.stringify({ error: 'User has already verified their email' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (!(profile as any).email) {
      return new Response(JSON.stringify({ error: 'No email on file' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // THE MEMBER'S OWN RESEND PATH (owner 2026-10-27, Q2420): the same GoTrue
    // signup resend the "Check your email" screen calls (SignupPending's
    // handleResend), so the same per-address rate limit applies, and the same
    // landing (getSignupConfirmRedirect() = <site>/signup-pending). It used to
    // send no redirect, so an admin-resent link fell back to the Site URL.
    const { error: resendErr } = await admin.auth.resend({
      type: 'signup',
      email: (profile as any).email,
      options: { emailRedirectTo: new URL(CONFIRM_LINK_PATH, getAppUrl()).toString() },
    })

    if (resendErr) {
      // If already confirmed, flip the flag
      if (resendErr.message?.toLowerCase().includes('already confirmed')) {
        await admin.from('profiles').update({ email_verified: true }).eq('id', (profile as any).id)
        return new Response(
          JSON.stringify({ error: 'User has already verified their email' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      // The rate limit the member meets, said in the member's words.
      const msg = (resendErr.message ?? '').toLowerCase()
      if (msg.includes('rate') || msg.includes('limit') || msg.includes('too many') || msg.includes('security purposes')) {
        return new Response(JSON.stringify({ error: 'Too many requests — try again in a minute.' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      console.error('Resend error:', resendErr)
      return new Response(JSON.stringify({ error: resendErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    await admin
      .from('profiles')
      .update({
        verification_email_count: ((profile as any).verification_email_count || 0) + 1,
        last_verification_email_at: new Date().toISOString(),
      } as any)
      .eq('id', (profile as any).id)

    // Audit log (best-effort, but never silent).
    // The try/catch alone was not enough: a PostgREST builder RESOLVES with
    // `{ error }` on a DB failure rather than throwing, so an RLS/column error
    // slipped past the catch entirely. Destructure the error as well.
    try {
      const { error: auditInsertErr } = await admin.from('admin_audit_log').insert({
        admin_id: userRes.user.id,
        action: 'manual_resend_verification',
        target_type: 'user',
        target_id: userId,
        details: { email: (profile as any).email },
      } as any)
      if (auditInsertErr) {
        console.error(
          "[admin-resend-verification] audit log write FAILED — privileged action has no trail:",
          auditInsertErr.message,
        )
      }
    } catch (auditErr) {
      // Never silently swallow an admin audit write: a privileged action
      // completing with no trail is a compliance gap, not a nit. The action
      // itself still succeeds (the audit must not block it), but the failure
      // is now visible in logs.
      console.error(
        "[admin-resend-verification] audit log write FAILED — privileged action has no trail:",
        auditErr instanceof Error ? auditErr.message : String(auditErr),
      );
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('Error:', err)
    // Generic client-safe message; detail is logged above (EF-5, 2026-09-15).
    return new Response(JSON.stringify({ error: 'Something went wrong. Please try again.' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})

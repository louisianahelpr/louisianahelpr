-- JOB-590 (Jobs deep audit 12-03): the client insert policy on admin_audit_log checked only that the caller is an
-- admin, so an admin's client could write a row naming ANY admin_id (another admin as the actor). logAdminAction
-- (src/lib/adminAudit.ts) always sends auth.uid(); the policy now requires it. Server writers (SECURITY DEFINER RPCs,
-- service-role edge functions) bypass RLS and are unchanged. There is no UPDATE or DELETE policy (none in any
-- migration), so a written row stays as written.
-- Replay-safe: DROP POLICY IF EXISTS then CREATE.

DROP POLICY IF EXISTS "Admins can insert audit log" ON public.admin_audit_log;
CREATE POLICY "Admins can insert audit log" ON public.admin_audit_log
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role((select auth.uid()), 'admin') AND admin_id = (select auth.uid()));

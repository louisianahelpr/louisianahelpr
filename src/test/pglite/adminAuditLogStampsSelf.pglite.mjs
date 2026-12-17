#!/usr/bin/env node
/**
 * PGlite proof for 20261217110020_admin_audit_log_insert_stamps_self.sql (Jobs audit JOB-590): an admin's client
 * insert into admin_audit_log must name the caller as admin_id; another admin's id (or none) is refused, a member is
 * refused, and the caller's own row is written.
 *
 *   node src/test/pglite/adminAuditLogStampsSelf.pglite.mjs                    # GREEN (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminAuditLogStampsSelf.pglite.mjs # RED (the old policy)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261217110020_admin_audit_log_insert_stamps_self.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, ADMIN2, MEMBER] = [1, 2, 3].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated; GRANT USAGE ON SCHEMA public TO authenticated;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $$;
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text NOT NULL, target_type text, target_id text, details jsonb, created_at timestamptz DEFAULT now());
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.admin_audit_log TO authenticated;
GRANT USAGE ON SEQUENCE public.admin_audit_log_id_seq TO authenticated;
CREATE POLICY "Admins can view audit log" ON public.admin_audit_log FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can insert audit log" ON public.admin_audit_log FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${ADMIN2}', 'admin');
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + THIS, "utf8"));

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };
async function insertAs(who, adminId) {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    await db.query(`INSERT INTO public.admin_audit_log (admin_id, action) VALUES ($1, 'x')`, [adminId]);
    await db.exec("COMMIT;");
    return "";
  } catch (e) {
    await db.exec("ROLLBACK;");
    return String(e.message ?? e);
  }
}
check((await insertAs(ADMIN, ADMIN)) === "", "an admin writes a row naming herself");
check(/row-level security/.test(await insertAs(ADMIN, ADMIN2)), "an admin cannot write a row naming another admin");
check(/row-level security/.test(await insertAs(ADMIN, null)), "an admin cannot write a row naming nobody");
check(/row-level security/.test(await insertAs(MEMBER, MEMBER)), "a member cannot write a row");
console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);

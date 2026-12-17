#!/usr/bin/env node
/**
 * PGlite proof for 20261217014603_admin_lift_helper_restriction.sql (Jobs audit JOB-579): an admin lifts a member's
 * active application restriction; the block ends at once (is_helper_shadowbanned false), the row stays as history,
 * one audit row names the admin; an expired-only or unrestricted member is refused; a member and anon cannot call it.
 *
 *   node src/test/pglite/adminLiftHelperRestriction.pglite.mjs                    # GREEN (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminLiftHelperRestriction.pglite.mjs # RED (no lift on the server)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261217014603_admin_lift_helper_restriction.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, MEMBER, HELPR, OTHER] = [1, 2, 3, 4].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated; GRANT USAGE ON SCHEMA public TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $$;
CREATE TABLE public.helper_shadowbans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), helper_id uuid NOT NULL, reason text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, created_by text NOT NULL DEFAULT 'system');
CREATE FUNCTION public.is_helper_shadowbanned(_helper_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $$ SELECT EXISTS (SELECT 1 FROM public.helper_shadowbans WHERE helper_id = _helper_id AND expires_at > now()) $$;
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text NOT NULL, target_type text, target_id text, details jsonb);
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.helper_shadowbans (helper_id, reason, expires_at, created_by) VALUES
  ('${HELPR}', 'spam applications', now() + interval '7 days', '${ADMIN}'),
  ('${OTHER}', 'old one', now() - interval '1 day', 'system');
`);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(readFileSync(DIR + THIS, "utf8"));
    if (i === 0) await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;`);
  }
}

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };
async function as(who, sql, params = [], role = "authenticated") {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    const r = await db.query(sql, params);
    await db.exec("COMMIT;");
    return { rows: r.rows, err: "" };
  } catch (e) {
    await db.exec("ROLLBACK;");
    return { rows: [], err: String(e.message ?? e) };
  }
}
const LIFT = `SELECT public.admin_lift_helper_restriction($1) AS n`;
const banned = async (u) => (await db.query(`SELECT public.is_helper_shadowbanned($1) AS b`, [u])).rows[0].b;

check(await banned(HELPR), "before: the Helpr is restricted");
check(/admin_only/.test((await as(MEMBER, LIFT, [HELPR])).err), "a member cannot lift it");
check(/permission denied/.test((await as(MEMBER, LIFT, [HELPR], "anon")).err), "anon cannot execute it");
check(await banned(HELPR), "still restricted after the refused calls");
const a = await as(ADMIN, LIFT, [HELPR]);
check(a.err === "" && a.rows[0]?.n === 1, `an admin lifts it (${a.err || JSON.stringify(a.rows)})`);
check(!(await banned(HELPR)), "after: the block has ended");
check((await db.query(`SELECT count(*)::int AS c FROM public.helper_shadowbans WHERE helper_id = $1`, [HELPR])).rows[0].c === 1, "the row stays as history");
const log = (await db.query(`SELECT admin_id, action, target_id FROM public.admin_audit_log`)).rows;
check(log.length === 1 && log[0].admin_id === ADMIN && log[0].action === "helper_restriction_lifted" && log[0].target_id === HELPR, `one audit row names the admin (${JSON.stringify(log)})`);
check(/restriction_not_found/.test((await as(ADMIN, LIFT, [HELPR])).err), "lifting again is refused (nothing active)");
check(/restriction_not_found/.test((await as(ADMIN, LIFT, [OTHER])).err), "an expired-only member is refused");
check((await db.query(`SELECT count(*)::int AS c FROM public.admin_audit_log`)).rows[0].c === 1, "refusals write no audit row");
console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);

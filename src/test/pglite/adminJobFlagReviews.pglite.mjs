#!/usr/bin/env node
/**
 * PGlite proof for 20261217110030_admin_job_flag_reviews.sql (Jobs audit JOB-572): a flagged job's "Mark Resolved"
 * lives on the server. An admin sets and clears it (one audit row per change, none for a no-op); every admin reads it;
 * a member can neither read nor write it, nor call the RPC; anon cannot execute it.
 *
 *   node src/test/pglite/adminJobFlagReviews.pglite.mjs                    # GREEN (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminJobFlagReviews.pglite.mjs # RED (nothing on the server)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261217110030_admin_job_flag_reviews.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, ADMIN2, MEMBER, JOB] = [1, 2, 3, 11].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated; GRANT USAGE ON SCHEMA public TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY);
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text NOT NULL, target_type text, target_id text, details jsonb);
INSERT INTO auth.users VALUES ('${ADMIN}'), ('${ADMIN2}'), ('${MEMBER}');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${ADMIN2}', 'admin');
INSERT INTO public.jobs VALUES ('${JOB}');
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
const audits = async () => (await db.query(`SELECT admin_id, action FROM public.admin_audit_log ORDER BY id`)).rows;
const SET = `SELECT public.admin_set_job_flag_review($1, $2) AS r`;
const READ = `SELECT job_id, reviewed_by FROM public.admin_job_flag_reviews`;

const a = await as(ADMIN, SET, [JOB, true]);
check(a.err === "", `an admin marks the job reviewed (${a.err || "ok"})`);
const r2 = await as(ADMIN2, READ);
check(r2.rows.length === 1 && r2.rows[0].reviewed_by === ADMIN, `another admin sees it, with who reviewed it (${JSON.stringify(r2.rows)} ${r2.err})`);
await as(ADMIN2, SET, [JOB, true]);
check((await audits()).length === 1 && (await audits())[0].action === "job_flag_reviewed", "one audit row; a repeat mark writes none");
const m = await as(MEMBER, READ);
check(m.rows.length === 0, `a member reads nothing (${m.err || "0 rows"})`);
check(/admin_only/.test((await as(MEMBER, SET, [JOB, true])).err), "a member cannot call it");
check(/permission denied/.test((await as(MEMBER, `INSERT INTO public.admin_job_flag_reviews (job_id) VALUES ($1)`, [JOB])).err), "a member cannot write the table");
check(/permission denied/.test((await as(MEMBER, SET, [JOB, true], "anon")).err), "anon cannot execute it");
const c = await as(ADMIN2, SET, [JOB, false]);
check(c.err === "" && (await as(ADMIN, READ)).rows.length === 0, "an admin re-opens it for everyone");
const log = await audits();
check(log.length === 2 && log[1].action === "job_flag_reopened" && log[1].admin_id === ADMIN2, `re-open is audited as that admin (${JSON.stringify(log)})`);
check(/job_not_found/.test((await as(ADMIN, SET, [id(99), true])).err), "an unknown job is refused");
console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);

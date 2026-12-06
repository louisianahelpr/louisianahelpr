#!/usr/bin/env node
/**
 * PGlite proof for 20261206175919_poster_remove_crew_member_tells_them.sql (JOB-495): the poster takes a member off
 * a crew that is still staffing through rpc_poster_remove_crew_member, and the removed member gets a notifications
 * row naming the poster, with job_id set. Someone else's call, a booked crew and a slot from another job are refused.
 * The DELETE policy is gone, so as an ordinary authenticated poster a direct DELETE removes nothing.
 *
 *   node src/test/pglite/posterRemoveCrewMember.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/posterRemoveCrewMember.pglite.mjs  # RED: no RPC, the policy still lets the
 *                                                                               # browser delete, the member hears nothing
 *
 * World: group_job_helpers with RLS and the policies from 20260901030422, member_display_name from its newest
 * migration, then this migration 3x. pglite from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261206175919_poster_remove_crew_member_tells_them.sql";
const NEW = process.env.MIGRATION_PATH ?? `${dir}${MIG}`;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\$[A-Za-z_]*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}
// The policy text exactly as the newest migration that creates it wrote it.
function newestPolicy(name) {
  const re = new RegExp(`CREATE POLICY "${name}"[\\s\\S]*?\\);\\s*\\n`, "g");
  let found = "";
  for (const f of files) {
    if (f >= MIG) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no policy ${name}`);
  return found;
}

const P = "11111111-1111-1111-1111-111111111111";
const A = "22222222-2222-2222-2222-222222222222";
const X = "33333333-3333-3333-3333-333333333333";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled');
CREATE TABLE public.profiles (user_id uuid primary key, full_name text);
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, status public.job_status default 'open');
CREATE TABLE public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null,
  message text not null, type text, link text, job_id uuid);
ALTER TABLE public.group_job_helpers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.group_job_helpers TO authenticated;
GRANT SELECT ON public.jobs TO authenticated;
INSERT INTO public.profiles VALUES ('${P}', 'Paula Poster'), ('${A}', 'Ann Arceneaux'), ('${X}', 'Xavier Other');
`);
await db.exec(newestBefore("member_display_name", MIG));
await db.exec(`CREATE POLICY "read" ON public.group_job_helpers FOR SELECT USING (true);`);
await db.exec(newestPolicy("Job owner can remove group helpers while staffing"));

if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const as = (uid) => db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid]);
const call = async (sql, args) => {
  try { return { v: (await db.query(sql, args)).rows[0]?.v }; } catch (e) { return { err: String(e.message) }; }
};

const J1 = "00000000-0000-0000-0000-000000000001";
const J2 = "00000000-0000-0000-0000-000000000002";
const S1 = "aaaaaaaa-0000-0000-0000-000000000001";
const S2 = "aaaaaaaa-0000-0000-0000-000000000002";
const S3 = "aaaaaaaa-0000-0000-0000-000000000003";
await db.query(`INSERT INTO jobs VALUES ($1, 'Move a couch', $2, 'open'), ($3, 'Booked crew', $2, 'accepted')`, [J1, P, J2]);
await db.query(`INSERT INTO group_job_helpers (id, job_id, helper_id) VALUES ($1, $2, $3), ($4, $2, $5), ($6, $7, $3)`, [S1, J1, A, S2, X, S3, J2]);

// An ordinary authenticated poster deleting straight from the browser: the policy is gone, nothing is removed.
await as(P);
await db.exec(`SET ROLE authenticated`);
await db.query(`DELETE FROM public.group_job_helpers WHERE id = $1`, [S2]);
await db.exec(`RESET ROLE`);
let c = (await db.query(`SELECT count(*)::int AS c FROM group_job_helpers WHERE id = $1`, [S2])).rows[0].c;
check("JOB-495 the browser's direct DELETE no longer removes anyone (policy dropped)", c === 1, c);

// Someone who is not the poster.
await as(X);
let r = await call(`SELECT public.rpc_poster_remove_crew_member($1, $2) AS v`, [J1, S1]);
check("JOB-495 not the poster: refused", /not_the_poster/.test(r.err ?? ""), r);

// The poster removes Ann while staffing.
await as(P);
r = await call(`SELECT public.rpc_poster_remove_crew_member($1, $2) AS v`, [J1, S1]);
check("JOB-495 the poster removes a member while staffing", r.v?.removed === true && r.v?.member_told === true, r);
c = (await db.query(`SELECT count(*)::int AS c FROM group_job_helpers WHERE id = $1`, [S1])).rows[0].c;
check("JOB-495 the slot is gone", c === 0, c);
const n = (await db.query(`SELECT title, message, type, link, job_id FROM notifications WHERE user_id = $1`, [A])).rows;
check("JOB-495 the removed member gets a notifications row", n.length === 1 && n[0].title === "You're no longer on this group job", n);
check("JOB-495 the notice names the poster and the job, with job_id and a link", n.length === 1 && /^Paula P\. /.test(n[0].message) && /"Move a couch"/.test(n[0].message) && n[0].job_id === J1 && n[0].link === `/jobs?job=${J1}` && n[0].type === "job_updates", n);

// A slot that belongs to another job, and a booked crew.
r = await call(`SELECT public.rpc_poster_remove_crew_member($1, $2) AS v`, [J1, S3]);
check("JOB-495 a slot from another job: not_on_this_crew", /not_on_this_crew/.test(r.err ?? ""), r);
r = await call(`SELECT public.rpc_poster_remove_crew_member($1, $2) AS v`, [J2, S3]);
check("JOB-495 a booked crew: refused", /crew_already_booked/.test(r.err ?? ""), r);
c = (await db.query(`SELECT count(*)::int AS c FROM group_job_helpers WHERE id = $1`, [S3])).rows[0].c;
check("JOB-495 the booked crew's slot stays", c === 1, c);

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'rpc_poster_remove_crew_member'`)).rows[0]?.a ?? "";
check("rpc_poster_remove_crew_member: anon cannot execute, authenticated can", !/\banon=/.test(acl) && /\bauthenticated=X/.test(acl), acl);

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);

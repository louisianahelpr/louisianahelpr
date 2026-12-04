/**
 * JOB-255 part 1 (Jobs deep audit 12-03, High), migration 20261203233936: the poster's arrival notice says "nothing for
 * you to do" only when the server measured the Helpr at the job (10-08 rule, "GPS skips it"). Any other arrival waits on
 * the poster's "Confirm they've arrived" tap, so the notice asks for it.
 *
 *   node src/test/pglite/arrivalNoticeSaysWhenPosterMustConfirm.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/arrivalNoticeSaysWhenPosterMustConfirm.pglite.mjs  # RED: "nothing for you to do" for every arrival
 *
 * World: the REAL mark_helper_arrival (newest earlier definition, 20261203220648) writes the arrival, so the trigger
 * sees exactly the row a phone tap produces: verified at the door, no location, and a job with no map pin. Then
 * notify_poster_on_status_change from its newest earlier definition, then this migration 3x. pglite from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261203233936_arrival_notice_says_when_the_poster_must_confirm.sql";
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

const P = "11111111-1111-1111-1111-111111111111";
const H = "22222222-2222-2222-2222-222222222222";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled');
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid,
  status public.job_status default 'accepted', latitude numeric, longitude numeric, date_needed date, start_time time,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft integer,
  helper_completed_at timestamptz, proof_after_urls text[]);
CREATE TABLE public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
  helper_confirmed_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft integer);
CREATE FUNCTION public.group_member_slot(p_job uuid, p_uid uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.group_job_helpers WHERE job_id = p_job AND helper_id = p_uid LIMIT 1 $$;
CREATE TABLE public.job_continue_days (job_id uuid, new_date date, done_without_new_photo_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null,
  message text not null, type text, link text, job_id uuid);
CREATE TABLE public.emails (user_id uuid, title text, message text, type text);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.send_notice_email(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.emails VALUES (a, b, c, d) $$;
INSERT INTO profiles VALUES ('${P}','Pat Poster'),('${H}','Yusef Bell');
`);
await db.exec(newestBefore("mark_helper_arrival", MIG));
await db.exec(newestBefore("notify_poster_on_status_change", MIG));
await db.exec(`CREATE TRIGGER t AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_poster_on_status_change();`);

if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [H]);
const notice = async (id) => (await db.query(
  `SELECT title, message, type, link FROM notifications WHERE job_id = $1 AND user_id = $2 AND title LIKE '%has arrived'`, [id, P])).rows;
const TAP = (job) => `Yusef B. checked in for "${job}". Tap Confirm they've arrived on the job so they can start.`;
const SAW = (job) => `Yusef B. has arrived for "${job}". Their location confirmed they're there. Nothing for you to do; they mark it done when they finish.`;

// 1. Pinned job, the phone's fix at the door: GPS-verified, nothing for the poster to do.
const J1 = "00000000-0000-0000-0000-000000000001";
await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, latitude, longitude) VALUES ($1, 'Walk the dog', $2, $3, 30.2241, -92.0198)`, [J1, P, H]);
let v = (await db.query(`SELECT public.mark_helper_arrival($1, 30.2241, -92.0198) AS v`, [J1])).rows[0].v;
check("verified: the RPC verified it (fixture is real)", v.verified === true && v.basis === "gps_verified", v);
let n = await notice(J1);
check("verified: one arrival notice", n.length === 1, n);
check("verified: says the location confirmed it and there is nothing to do", n[0]?.message === SAW("Walk the dog"), n[0]);
check("verified: title unchanged", n[0]?.title === "Walk the dog: Yusef B. has arrived", n[0]);
check("verified: type and link unchanged", n[0]?.type === "transit_updates" && n[0]?.link === `/posts?job=${J1}`, n[0]);

// 2. Pinned job, Location off (no fix): a claim, the poster must tap.
const J2 = "00000000-0000-0000-0000-000000000002";
await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, latitude, longitude) VALUES ($1, 'Rake the yard', $2, $3, 30.2241, -92.0198)`, [J2, P, H]);
v = (await db.query(`SELECT public.mark_helper_arrival($1, NULL, NULL) AS v`, [J2])).rows[0].v;
check("no location: the RPC recorded a claim (fixture is real)", v.verified === false && v.basis === "no_location", v);
n = await notice(J2);
check("no location: asks the poster to tap Confirm they've arrived", n[0]?.message === TAP("Rake the yard"), n[0]);
check("no location: never says nothing to do", !/nothing for you to do/i.test(n[0]?.message ?? "nothing for you to do"), n[0]);

// 3. Job with no map pin (JOB-253): a claim since 20261203220648, the poster must tap.
const J3 = "00000000-0000-0000-0000-000000000003";
await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id) VALUES ($1, 'Feed the cats', $2, $3)`, [J3, P, H]);
v = (await db.query(`SELECT public.mark_helper_arrival($1, 29.95, -90.07) AS v`, [J3])).rows[0].v;
check("no job pin: the RPC recorded a claim (fixture is real)", v.verified === false && v.basis === "no_job_coordinates", v);
n = await notice(J3);
check("no job pin: asks the poster to tap Confirm they've arrived", n[0]?.message === TAP("Feed the cats"), n[0]);
check("no job pin: the same words go by email", (await db.query(`SELECT message FROM emails WHERE message = $1`, [TAP("Feed the cats")])).rows.length === 1);

// 4. Poster already confirmed when the arrival lands: nothing to ask for.
const J4 = "00000000-0000-0000-0000-000000000004";
await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, poster_confirmed_arrival_at) VALUES ($1, 'Mow two lawns', $2, $3, now())`, [J4, P, H]);
await db.query(`UPDATE jobs SET helper_arrived_at = now() WHERE id = $1`, [J4]);
n = await notice(J4);
check("poster already confirmed: no tap asked", n[0]?.message === 'Yusef B. has arrived for "Mow two lawns". Next: nothing for you to do; they mark it done when they finish.', n[0]);

// 5. The other branches did not move.
await db.query(`UPDATE jobs SET helper_on_the_way_at = now() WHERE id = $1`, [J4]);
const otw = (await db.query(`SELECT message FROM notifications WHERE job_id = $1 AND title = 'Yusef B. is on the way'`, [J4])).rows[0];
check("on the way unchanged", otw?.message === 'Yusef B. is heading to your job: "Mow two lawns". Next: nothing for you to do until they arrive.', otw);

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'notify_poster_on_status_change'`)).rows[0]?.a ?? "";
check("grants: no PUBLIC/anon/authenticated execute", !/(^|[{,])=X/.test(acl) && !/\banon=/.test(acl) && !/\bauthenticated=/.test(acl), acl);

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for 20261221203060_tracking_position_only_on_the_way (JOB-260).
 *
 *   npx tsx src/test/pglite/trackingPositionOnlyOnTheWay.pglite.mjs
 *   NEW_MIGRATION=skip npx tsx src/test/pglite/trackingPositionOnlyOnTheWay.pglite.mjs   # RED: before it
 *
 * A stub world: the tables it reads, with the arrival gate replaced by nothing (this migration does not touch it).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const NEW = mig("20261221203060_tracking_position_only_on_the_way.sql");
const OLD = mig("20261209212000_q4_60_cancel_tracking_backout_rows.sql");
const oldFn = OLD.slice(OLD.indexOf("CREATE OR REPLACE FUNCTION public.clear_tracking_position_on_job_exit"));
let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${extra}`}`);
  if (!ok) failed++;
};
const [POSTER, HELPER, HELPER2, ADMIN, OTHER] = [1, 2, 3, 4, 5].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','user');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT u = '${ADMIN}'::uuid $f$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status public.job_status,
  is_group_job boolean DEFAULT false, helper_arrived_at timestamptz);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_arrived_at timestamptz);
CREATE TABLE public.job_continue_days (job_id uuid, status text);
CREATE TABLE public.job_tracking (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, job_id uuid, helper_id uuid, status text,
  latitude numeric, longitude numeric, eta_minutes int);
ALTER TABLE public.job_tracking ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Job participants can view tracking" ON public.job_tracking FOR SELECT USING (
  (SELECT auth.uid()) IN (SELECT customer_id FROM public.jobs WHERE id = job_tracking.job_id) OR (SELECT auth.uid()) = helper_id
  OR public.has_role((SELECT auth.uid()), 'admin'));
CREATE POLICY w ON public.job_tracking FOR UPDATE USING ((SELECT auth.uid()) = helper_id);
GRANT SELECT, INSERT, UPDATE ON public.job_tracking TO authenticated;
GRANT SELECT ON public.jobs TO authenticated;`);
await db.exec(oldFn.slice(0, oldFn.indexOf("$function$;") + 11));
await db.exec(`CREATE TRIGGER trg_clear_tracking_position_on_job_exit AFTER UPDATE OF status, helper_id ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.clear_tracking_position_on_job_exit();`);

const job = (n, status, o = {}) => db.exec(`INSERT INTO public.jobs VALUES ('${id(n)}', '${POSTER}', ${o.crew ? "NULL" : `'${HELPER}'`},
  '${status}', ${!!o.crew}, ${o.arrived ? "now()" : "NULL"});
  ${o.crew ? `INSERT INTO public.group_job_helpers VALUES ('${id(n)}', '${HELPER}', ${o.crewArrived ? "now()" : "NULL"}), ('${id(n)}', '${HELPER2}', NULL);` : ""}`);
const track = (n, status, helper = HELPER) =>
  db.exec(`INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude, eta_minutes) VALUES ('${id(n)}', '${helper}', '${status}', 30.4, -91.1, 9)`);
const pos = async (n, helper = HELPER) =>
  (await db.query(`SELECT * FROM public.job_tracking WHERE job_id = '${id(n)}' AND helper_id = '${helper}'`)).rows[0];
const kept = (r) => r.latitude !== null && r.longitude !== null && r.eta_minutes !== null;
const gone = (r) => r.latitude === null && r.longitude === null && r.eta_minutes === null;
const sees = async (uid, n) => {
  await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated;`);
  const { rows } = await db.query(`SELECT latitude FROM public.job_tracking WHERE job_id = '${id(n)}'`);
  await db.exec("RESET ROLE; RESET request.jwt.claim.sub;");
  return rows.length;
};

// Rows already stored when the migration runs.
await job(1, "completed", { arrived: true }); await track(1, "done");
await job(2, "in_progress", { arrived: true }); await track(2, "working");
await job(3, "accepted"); await track(3, "on_the_way");
await job(4, "in_progress", { crew: true, crewArrived: true }); await track(4, "on_the_way"); await track(4, "on_the_way", HELPER2);

if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(NEW);

check("one time: a finished job's stored position is removed, its step kept", gone(await pos(1)) && (await pos(1)).status === "done");
check("one time: a job being worked loses its position", gone(await pos(2)));
check("one time: a Helpr on the way now keeps theirs", kept(await pos(3)));
check("one time: on a crew, the member who arrived loses it", gone(await pos(4)));
check("one time: on a crew, the member still driving keeps it", kept(await pos(4, HELPER2)));

for (const [n, status] of [[10, "accepted"], [11, "in_progress"], [12, "revision_requested"], [13, "disputed"]]) {
  await job(n, status); await track(n, "on_the_way");
  check(`the poster reads the row while the job is ${status}`, (await sees(POSTER, n)) === 1);
}
for (const [n, status] of [[14, "completed"], [15, "cancelled"]]) {
  await job(n, status); await track(n, "done");
  check(`the poster no longer reads it once the job is ${status}`, (await sees(POSTER, n)) === 0);
  check(`the Helpr still reads their own row on a ${status} job`, (await sees(HELPER, n)) === 1);
  check(`an admin still reads it on a ${status} job`, (await sees(ADMIN, n)) === 1);
}
check("nobody else reads a live row", (await sees(OTHER, 10)) === 0);

check("on the way, not arrived: the position is stored", kept(await pos(10)));
await db.exec(`UPDATE public.job_tracking SET status = 'arrived', latitude = 30.5, longitude = -91.2 WHERE job_id = '${id(10)}'`);
check("the arrived step saves without the position an older app sends", gone(await pos(10)) && (await pos(10)).status === "arrived");
check("a position on a job that is being fixed is not stored", gone(await pos(12)));

await job(16, "in_progress"); await track(16, "on_the_way");
await db.exec(`UPDATE public.jobs SET helper_arrived_at = now() WHERE id = '${id(16)}'`);
check("arriving clears the position", gone(await pos(16)));
await db.exec(`UPDATE public.job_tracking SET latitude = 30.5, longitude = -91.2 WHERE job_id = '${id(16)}'`);
check("a ping after arrival is not stored", gone(await pos(16)));
await db.exec(`INSERT INTO public.job_continue_days VALUES ('${id(16)}', 'set');
  UPDATE public.job_tracking SET latitude = 30.5, longitude = -91.2, eta_minutes = 4 WHERE job_id = '${id(16)}'`);
check("driving to a continue day stores it again", kept(await pos(16)));
await db.exec(`UPDATE public.jobs SET status = 'completed' WHERE id = '${id(16)}'`);
check("finishing the job clears it", gone(await pos(16)));

await job(17, "in_progress", { crew: true }); await track(17, "on_the_way"); await track(17, "on_the_way", HELPER2);
await db.exec(`UPDATE public.group_job_helpers SET helper_arrived_at = now() WHERE job_id = '${id(17)}' AND helper_id = '${HELPER}'`);
check("crew: the member who arrives loses theirs, the other keeps it", gone(await pos(17)) && kept(await pos(17, HELPER2)));
await db.exec(`DELETE FROM public.group_job_helpers WHERE job_id = '${id(17)}' AND helper_id = '${HELPER2}'`);
check("crew: a member who leaves loses theirs", gone(await pos(17, HELPER2)));

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);

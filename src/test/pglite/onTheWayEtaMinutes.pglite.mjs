#!/usr/bin/env node
/**
 * PGlite proof for 20261217110510_on_the_way_eta_minutes.sql (JOB-274): job_tracking.eta_minutes is computed on the
 * server while the Helpr is on the way, NULL otherwise, and a client value is never kept.
 *
 *   node src/test/pglite/onTheWayEtaMinutes.pglite.mjs                     # GREEN (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/onTheWayEtaMinutes.pglite.mjs  # RED
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const MIG = "20261217110510_on_the_way_eta_minutes.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

/** helpr_task_distance_m and declutter_road_miles, cut from the migration that defines them. */
function cut(file, name) {
  const sql = readFileSync(`${dir}${file}`, "utf8");
  const i = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const open = sql.indexOf("$fn$", i);
  return sql.slice(i, sql.indexOf("$fn$;", open + 4) + 5);
}
const DEL = "20261017055505_declutter_helpr_delivery.sql";

const J = "aaaaaaaa-0000-0000-0000-000000000001";
const NOPIN = "aaaaaaaa-0000-0000-0000-000000000002";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid primary key, latitude numeric, longitude numeric);
CREATE TABLE public.job_tracking (id uuid primary key default gen_random_uuid(), job_id uuid, status text NOT NULL,
  latitude numeric, longitude numeric, eta_minutes integer);
INSERT INTO jobs VALUES ('${J}', 30.2241, -92.0198), ('${NOPIN}', NULL, NULL);
`);
await db.exec(cut(DEL, "helpr_task_distance_m"));
await db.exec(cut(DEL, "declutter_road_miles"));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(`${dir}${MIG}`, "utf8"));

let fail = 0;
const check = (ok, label) => { console.log(`${ok ? "PASS" : "FAIL"} ${label}`); if (!ok) fail++; };
const eta = async (sql) => (await db.query(sql)).rows[0]?.eta_minutes ?? null;
// About 10 miles north of the pin: 10 x 1.3 = 13 road miles, 26 minutes.
const e1 = await eta(`INSERT INTO job_tracking (job_id, status, latitude, longitude) VALUES ('${J}', 'on_the_way', 30.3691, -92.0198) RETURNING eta_minutes`);
check(e1 != null && e1 >= 20 && e1 <= 32, `on the way, 10 miles out: about 26 min (got ${e1})`);
const e2 = await eta(`UPDATE job_tracking SET latitude = 30.2286, eta_minutes = 999 WHERE job_id = '${J}' RETURNING eta_minutes`);
check(e2 != null && e2 <= 4, `closer in, a client's 999 is replaced (got ${e2})`);
const e3 = await eta(`UPDATE job_tracking SET status = 'arrived' WHERE job_id = '${J}' RETURNING eta_minutes`);
check(e3 === null, "arrived: no ETA");
const e4 = await eta(`INSERT INTO job_tracking (job_id, status, latitude, longitude, eta_minutes) VALUES ('${NOPIN}', 'on_the_way', 30.3, -92.0, 5) RETURNING eta_minutes`);
check(e4 === null, "a job with no map pin: no ETA");
if (fail) { console.log(`${fail} FAIL`); process.exit(1); }
console.log("all PASS (migration applied 3x)");

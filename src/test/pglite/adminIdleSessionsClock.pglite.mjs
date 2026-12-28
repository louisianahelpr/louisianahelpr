/**
 * Q1424 PGlite proof: end_idle_admin_sessions' 30-day edge, on a fixed clock (./lib/fixedClock.mjs, newest CREATE of the
 * function). The edge is strict: an admin sign-in last used exactly 30 days ago is kept, 1 second longer ago it ends. The
 * LATEST of created, refreshed and updated counts, so a sign-in in use stays however old it is, and a member who is not
 * an admin is never touched.
 *
 *   node src/test/pglite/adminIdleSessionsClock.pglite.mjs
 *   IDLE_INCLUSIVE=1 node src/test/pglite/adminIdleSessionsClock.pglite.mjs   # RED: the 30-day edge made inclusive
 *   IDLE_EVERYONE=1 node src/test/pglite/adminIdleSessionsClock.pglite.mjs    # RED: every member's old sign-in ends
 *
 * pglite is loaded from ~/.lh-pglite (CLAUDE.md). Registered in src/test/clockFunctionsProven.test.ts.
 */
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE SCHEMA auth;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE auth.sessions (id text PRIMARY KEY, user_id uuid, created_at timestamptz, updated_at timestamptz, refreshed_at timestamp);
`);
const { file, stmt } = newestFunction("end_idle_admin_sessions");
let fixed = onFixedClock(stmt);
check(`every clock read is on the fixed clock (${file})`, !/\bnow\s*\(\s*\)/i.test(fixed) && /_probe_now\(\)/.test(fixed));
const swap = (from, to) => {
  check(`the text to change is there: ${from}`, fixed.includes(from));
  fixed = fixed.replace(from, to);
};
if (process.env.IDLE_INCLUSIVE) swap("< public._probe_now() - interval '30 days'", "<= public._probe_now() - interval '30 days'");
if (process.env.IDLE_EVERYONE) swap("AND ur.role = 'admin'::public.app_role", "");
// Replay-safe: applies 3x.
for (let i = 0; i < 3; i++) await db.exec(fixed);

const ADMIN = "10101010-1010-4010-8010-101010101010";
const MEMBER = "20202020-2020-4020-8020-202020202020";
const DAY = 86_400_000;
// Across the autumn clock change too: 30 days is 30 x 24 hours of UTC, whatever Louisiana's clock did in between.
for (const at of ["2026-12-28T09:33:00.000Z", "2026-11-15T09:33:00.000Z"]) {
  const now = Date.parse(at);
  const ago = (ms) => new Date(now - ms).toISOString();
  await db.exec("DELETE FROM auth.sessions; DELETE FROM public.user_roles;");
  await q("INSERT INTO public.user_roles VALUES ($1, 'admin'), ($2, 'user')", [ADMIN, MEMBER]);
  const seed = (id, user, created, updated, refreshed) =>
    q("INSERT INTO auth.sessions VALUES ($1, $2, $3, $4, $5::timestamptz AT TIME ZONE 'UTC')", [id, user, created, updated, refreshed]);
  await seed("edge", ADMIN, ago(30 * DAY), ago(30 * DAY), null);
  await seed("past", ADMIN, ago(30 * DAY + 1000), ago(30 * DAY + 1000), null);
  await seed("old-but-used", ADMIN, ago(300 * DAY), ago(300 * DAY), ago(DAY));
  await seed("old-and-idle", ADMIN, ago(300 * DAY), ago(200 * DAY), ago(31 * DAY));
  await seed("member", MEMBER, ago(300 * DAY), ago(300 * DAY), null);
  await setClock(db, at);
  const [{ n }] = await q("SELECT public.end_idle_admin_sessions() AS n");
  const left = (await q("SELECT id FROM auth.sessions ORDER BY id")).map((r) => r.id).join(",");
  check(`${at}: two ended, and only the idle admin ones`, Number(n) === 2 && left === "edge,member,old-but-used", `ended ${n}, left ${left}`);
  const [{ again }] = await q("SELECT public.end_idle_admin_sessions() AS again");
  check(`${at}: a second run ends nothing`, Number(again) === 0, String(again));
}

console.log(failures ? `\n${failures} FAILED` : "\nall pass");
process.exit(failures ? 1 : 0);

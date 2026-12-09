#!/usr/bin/env node
/**
 * PGlite proof for 20261209120000_idv_failure_code (FTU-1443).
 *
 *   node src/test/pglite/idvFailureCode.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/idvFailureCode.pglite.mjs  # RED: before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 * The migration runs verbatim. Stubbed, and said so: the profiles columns and
 * the roles. NOT stubbed: the grant sync. sync_profiles_update_grants() is
 * loaded verbatim from 20260901011254 (its only definition) and the locked list
 * from its newest definition before this file (20261102092917), then the sync
 * runs once as the "before" state, and again after the migration the way the
 * sync-profiles-update-grants cron does every 10 minutes. A member PATCH is
 * checked only AFTER that cron run, which is the state prod sits in.
 *
 *   MIG_FILE=<path> node src/test/pglite/idvFailureCode.pglite.mjs     # RED: an older version of the file
 *
 * [fix] checks FAIL on the before state; [keep] checks pass in both.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const MIG = process.env.MIG_FILE ?? `${MIGDIR}20261209120000_idv_failure_code.sql`;
const SYNC_SRC = readFileSync(`${MIGDIR}20260901011254_stripe_subscription_linkage_and_tier_lockdown.sql`, "utf8");
const LOCKED_SRC = readFileSync(`${MIGDIR}20261102092917_phone_locked_against_grant_sync.sql`, "utf8");
const between = (src, start, end) => {
  const i = src.indexOf(start);
  const j = src.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`not found: ${start}`);
  return src.slice(i, j + end.length);
};
const SYNC_FN = between(SYNC_SRC, "CREATE OR REPLACE FUNCTION public.sync_profiles_update_grants()", "$fn$;");
const LOCKED_FN = between(LOCKED_SRC, "CREATE OR REPLACE FUNCTION public.profiles_locked_update_columns()", "$function$;");
// Every column the locked list names must exist (the sync checks each one).
const LOCKED_COLS = [...LOCKED_FN.replace(/--[^\n]*/g, "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((c) => c !== "public");
const SKIP = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const tryExec = async (sql, params = []) => {
  try { await db.query(sql, params); return null; } catch (e) { return e; }
};
const U1 = "00000000-0000-0000-0000-000000000001";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.profiles (user_id uuid primary key, full_name text, idv_status text, idv_failure_reason text,
    ${LOCKED_COLS.map((c) => `${c} text`).join(", ")});
  grant select on public.profiles to authenticated;
  grant all on public.profiles to service_role;
  grant update on public.profiles to authenticated;
  insert into public.profiles (user_id, idv_status) values ('${U1}', 'pending');
`);
await db.exec(LOCKED_FN);
await db.exec(SYNC_FN);
await db.exec("select public.sync_profiles_update_grants()"); // prod before this file: named-column grants
if (!SKIP) {
  const sql = readFileSync(MIG, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql); // replay-safe x3
}
// The sync-profiles-update-grants cron, 10 minutes after db-deploy.
const ADD_COL = "alter table public.profiles add column if not exists idv_failure_code text";
if (SKIP) await db.exec(ADD_COL); // so the [fix] checks below can fail on the lock, not on a missing column
await db.exec("select public.sync_profiles_update_grants()");
const lockedNow = (await db.query("select public.profiles_locked_update_columns() as c")).rows[0].c;
check(lockedNow.includes("idv_failure_code"), "[fix] idv_failure_code is in profiles_locked_update_columns()");
check(lockedNow.includes("phone") && lockedNow.includes("ban_status"), "[keep] the earlier locked columns are still locked");

// The webhook's write (service_role).
await db.exec("set role service_role");
const svcErr = await tryExec(
  `update public.profiles set idv_status = 'manual_review', idv_failure_code = 'selfie_face_mismatch' where user_id = $1`, [U1]);
check(svcErr === null, "[fix] the webhook (service_role) can save idv_failure_code");

// The member reads it on their own row.
await db.exec("reset role; set role authenticated");
const readErr = await tryExec(`select idv_failure_code from public.profiles where user_id = $1`, [U1]);
check(readErr === null, "[fix] the member can read idv_failure_code");
const row = readErr ? null : (await db.query(`select idv_failure_code from public.profiles where user_id = $1`, [U1])).rows[0];
check(row?.idv_failure_code === "selfie_face_mismatch", "[fix] the member reads the code the webhook saved");

// ...but cannot write it, even after the cron's grant sync.
const writeErr = await tryExec(`update public.profiles set idv_failure_code = null where user_id = $1`, [U1]);
check(writeErr !== null && writeErr.code === "42501", "[fix] after the grant sync, a member PATCH of idv_failure_code is refused (42501)");
const nameErr = await tryExec(`update public.profiles set full_name = 'A' where user_id = $1`, [U1]);
check(nameErr === null, "[keep] the member's named-column update (full_name) still works");
const phoneErr = await tryExec(`update public.profiles set phone = '5' where user_id = $1`, [U1]);
check(phoneErr !== null && phoneErr.code === "42501", "[keep] phone stays locked");
await db.exec("reset role");

console.log(failures ? `\n${failures} check(s) FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);

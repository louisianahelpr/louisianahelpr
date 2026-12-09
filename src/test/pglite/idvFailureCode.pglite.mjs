#!/usr/bin/env node
/**
 * PGlite proof for 20261209120000_idv_failure_code (FTU-1443).
 *
 *   node src/test/pglite/idvFailureCode.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/idvFailureCode.pglite.mjs  # RED: before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 * The migration runs verbatim. Stubbed, and said so: the profiles columns, the
 * roles, and prod's NAMED-column UPDATE grant for `authenticated`
 * (20260901011254 revoked the table-wide one).
 *
 * [fix] checks FAIL on the before state; [keep] checks pass in both.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261209120000_idv_failure_code.sql", import.meta.url).pathname;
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
  create table public.profiles (user_id uuid primary key, full_name text, idv_status text, idv_failure_reason text);
  grant select on public.profiles to authenticated;
  grant all on public.profiles to service_role;
  grant update (full_name) on public.profiles to authenticated;
  insert into public.profiles (user_id, idv_status) values ('${U1}', 'pending');
`);
if (!SKIP) {
  const sql = readFileSync(MIG, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql); // replay-safe x3
}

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

// ...but cannot write it (no UPDATE grant on the column).
const writeErr = await tryExec(`update public.profiles set idv_failure_code = null where user_id = $1`, [U1]);
check(writeErr !== null && writeErr.code === "42501", "[fix] a member PATCH of idv_failure_code is refused (42501)");
const nameErr = await tryExec(`update public.profiles set full_name = 'A' where user_id = $1`, [U1]);
check(nameErr === null, "[keep] the member's named-column update (full_name) still works");
await db.exec("reset role");

console.log(failures ? `\n${failures} check(s) FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);

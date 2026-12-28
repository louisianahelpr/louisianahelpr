#!/usr/bin/env node
/**
 * PGlite proof that old admin sign-ins end (SEC-04), on every migration replayed in order.
 *
 *   node src/test/pglite/adminSignIns1227.pglite.mjs                     # GREEN (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminSignIns1227.pglite.mjs  # RED: nothing ends
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const SIGN_INS = "20261228042001_admin_sign_ins_end_after_30_days.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: "20261228042001" });
const apply = async (m) => { if (!skip) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); };

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const one = async (sql, params) => Object.values((await db.query(sql, params)).rows[0] ?? { x: null })[0];
const attempt = async (sql) => { try { return { v: await one(sql) }; } catch (e) { return { err: e.message }; } };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ADA, BEA, TESTADMIN, MEMBER] = [1, 2, 3, 4].map(uid);

// Prod's cascade: a sign-in's refresh tokens go with it.
await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS s_pk ON auth.sessions(id); ALTER TABLE auth.refresh_tokens ADD FOREIGN KEY (session_id) REFERENCES auth.sessions(id) ON DELETE CASCADE;");
await db.exec("SET session_replication_role = replica");
for (const [id, seed] of [[ADA, false], [BEA, false], [TESTADMIN, true], [MEMBER, false]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@example.test`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified, is_seed) VALUES ($1, 'A B', $2, true, $3) ON CONFLICT (user_id) DO UPDATE SET is_seed = excluded.is_seed", [id, `${id.slice(0, 4)}@example.test`, seed]);
}
for (const id of [ADA, BEA, TESTADMIN]) await db.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin') ON CONFLICT DO NOTHING", [id]);
await db.query("INSERT INTO public.test_accounts(user_id) VALUES ($1) ON CONFLICT DO NOTHING", [TESTADMIN]);
await db.exec("SET session_replication_role = origin");
const session = async (user, created, refreshed = null) => {
  const id = await one(`INSERT INTO auth.sessions(user_id, created_at, updated_at, refreshed_at) VALUES ($1, now() - $2::interval, now() - $2::interval, (now() AT TIME ZONE 'UTC') - $3::interval) RETURNING id`, [user, created, refreshed]);
  await db.query("INSERT INTO auth.refresh_tokens(user_id, token, session_id) VALUES ($1, $2, $3)", [user, `t-${id}`, id]);
  return id;
};
const alive = async (id) => (await one("SELECT count(*)::int FROM auth.sessions WHERE id = $1", [id])) === 1;

// ── SEC-04 ──
const before = { ada: await session(ADA, "1 hour"), bea: await session(BEA, "80 days"), test: await session(TESTADMIN, "1 hour"), member: await session(MEMBER, "200 days") };
await apply(SIGN_INS);
check("the one-time sign-out ends a real admin's newest and oldest sign-ins", !(await alive(before.ada)) && !(await alive(before.bea)));
check("it leaves the test admin (nightly jobs) and every member signed in", (await alive(before.test)) && (await alive(before.member)));
check("their refresh tokens are gone too", (await one("SELECT count(*)::int FROM auth.refresh_tokens")) === 2);
check("it leaves one audit row with the count", (await one("SELECT details->>'ended' FROM public.admin_audit_log WHERE action = 'admin_sign_out_everywhere'")) === "2");
const again = await session(ADA, "5 minutes");
await apply(SIGN_INS); await apply(SIGN_INS);
check("applying the file again signs nobody out", (await alive(again)) && (await one("SELECT count(*)::int FROM public.admin_audit_log WHERE action = 'admin_sign_out_everywhere'")) === (skip ? 0 : 1));

const oldAdmin = await session(ADA, "90 days", "31 days");
const usedAdmin = await session(ADA, "90 days", "29 days");
const neverRefreshed = await session(BEA, "31 days");
const ended = await attempt("SELECT public.end_idle_admin_sessions()");
check("the daily job ends the two admin sign-ins unused for 30 days", ended.v === 2 && !(await alive(oldAdmin)) && !(await alive(neverRefreshed)), ended);
check("one used 29 days ago stays, however old it is", await alive(usedAdmin));
check("a member's 200-day-old sign-in is never touched", await alive(before.member));
for (const role of ["anon", "authenticated", "service_role"]) {
  await db.exec(`SET ROLE ${role}`);
  const r = await attempt("SELECT public.end_idle_admin_sessions()");
  await db.exec("RESET ROLE");
  check(`${role} may not run it`, /permission denied/.test(r.err ?? ""), r);
}
check("the job is scheduled once", (await one("SELECT count(*)::int FROM cron.job WHERE jobname = 'admin-idle-sessions'")) === 1);
check("its command runs and is recorded", !(await attempt((await one("SELECT command FROM cron.job WHERE jobname = 'admin-idle-sessions'")) ?? "SELECT nope")).err);

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);

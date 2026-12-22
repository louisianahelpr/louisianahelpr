#!/usr/bin/env node
/**
 * PGlite proof for *_older_conversations.sql (FTU-0475): threads older than the inbox's newest 200 messages.
 *   - one row per thread, its newest shown message; a thread with a newer message is not repeated;
 *   - system rows and rows hidden from the reader never stand for a thread; other people's messages never come back;
 *   - newest first, capped by p_limit; signed-out callers cannot run it.
 *
 *   node src/test/pglite/olderConversations.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/olderConversations.pglite.mjs # RED
 *   MUTANT=<name> node ...                                                # each must FAIL
 *
 * Stubbed, and said so: auth.uid() reads test.uid; messages carries only the columns the function reads.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
let mig = readFileSync(MIG_DIR + readdirSync(MIG_DIR).find((x) => x.endsWith("_older_conversations.sql")), "utf8");
const MUTANTS = {
  repeatsNewThreads: ["WHERE n.created_at <= p_before", "WHERE true"],
  systemRows: ["       AND m.is_system IS NOT TRUE\n", ""],
  hiddenRows: ["(m.flagged_hidden IS NOT TRUE OR m.sender_id = (SELECT auth.uid()))", "true"],
  anonRuns: ["REVOKE ALL ON FUNCTION", "-- REVOKE ALL ON FUNCTION"],
};
const MUTANT = process.env.MUTANT ?? "";
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || mig.split(m[0]).length !== 2) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], () => m[1]);
}
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ME = id(1), ANN = id(2), BO = id(3), JOB = id(10), JOB2 = id(11), JOB3 = id(12);
const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
  CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, sender_id uuid, receiver_id uuid,
    content text, is_system boolean, flagged_hidden boolean, team_thread_user_id uuid, created_at timestamptz);
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);
const say = (job, from, to, content, day, extra = {}) => db.query(
  "INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at, is_system, flagged_hidden, team_thread_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
  [job, from, to, content, `2026-01-${String(day).padStart(2, "0")}T00:00:00Z`, extra.system ?? null, extra.hidden ?? null, extra.team ?? null]);
await say(JOB, ANN, ME, "old one", 1);
await say(JOB, ME, ANN, "ann last", 3);
await say(JOB, ANN, ME, "system note", 4, { system: true });
await say(JOB, ANN, ME, "hidden", 5, { hidden: true });
await say(JOB2, BO, ME, "bo last", 2);
await say(JOB3, BO, ME, "bo old", 1);
await say(JOB3, BO, ME, "bo today", 28);
await say(null, null, ME, "team hello", 6, { team: ME });
await say(JOB, ANN, BO, "not mine", 7);
await db.exec(`SELECT set_config('test.uid', '${ME}', false)`);
const older = async (limit) => {
  try { return (await db.query("SELECT content FROM public.get_older_conversations('2026-01-20T00:00:00Z', $1)", [limit])).rows.map((r) => r.content); }
  catch (e) { return [String(e.message)]; }
};
const all = await older(50);
check(JSON.stringify(all) === JSON.stringify(["team hello", "ann last", "bo last"]), `one newest shown message per older thread, newest first (${all.join(" | ")})`);
check((await older(1)).join() === "team hello", "p_limit caps it");
const priv = (await db.query("SELECT coalesce(has_function_privilege('anon', to_regprocedure('public.get_older_conversations(timestamptz,integer)')::oid, 'EXECUTE'), true) AS a")).rows[0];
check(priv.a === false, "signed-out callers cannot run it");
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

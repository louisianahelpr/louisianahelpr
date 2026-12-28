#!/usr/bin/env node
/**
 * PGlite proof for 20261228191408: a server flag nobody raised refuses. Every migration replayed.
 *
 *   node src/test/pglite/unsetSettingNeverOpensADoor.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/unsetSettingNeverOpensADoor.pglite.mjs   # RED: whoever filed a dispute writes the Helpr's answer
 *
 * The first check of each kind runs before anything in the session raises the flag: once raised and dropped it reads '' and
 * the old text refused, which is why nobody saw it.
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261228191408";
const old = process.env.OLD === "1";
const db = await allMigrationsDb(old ? { before: STAMP } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 500)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } };
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const as = async (id, sql, params, role = "authenticated") => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '{"sub":"${id}","role":"${role}","aal":"aal1"}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''"); }
};
if (!old) {
  const sql = readFileSync(`${MIGRATIONS_DIR}${STAMP}_an_unset_setting_never_opens_a_door.sql`, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(sql);
  check("the migration applies three times, and nothing in it was skipped", !db.skippedStatements.some((s) => s.startsWith(STAMP)));
}
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, HELPR, JOB] = [1, 2, 3].map(uid);
for (const [id, name] of [[POSTER, "Pat Poster"], [HELPR, "Eli Rowe"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
const job = async () => {
  await quiet("DELETE FROM public.disputes"); await quiet("DELETE FROM public.jobs");
  await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, status, payment_status, date_needed, start_time, helper_confirmed_at, helper_arrived_at)
    VALUES ($1, 'Rake leaves', 'x', 'assembly', 100, '1 Oak St', $2, $3, 'in_progress', 'escrow', current_date - 1, '09:00', now() - interval '2 days', now() - interval '1 day')`, [JOB, POSTER, HELPR]);
};

// ── 1. The Helpr's archived answer ──
check("the flag has not been touched in this session", (await one("SELECT current_setting('app.dispute_archive_rpc', true) IS NULL")) === true);
await job();
await quiet("INSERT INTO public.disputes(job_id, opener_id, reason) VALUES ($1, $2, 'Work was not done: no.')", [JOB, POSTER]);
await quiet("UPDATE public.jobs SET status = 'disputed' WHERE id = $1", [JOB]);
const forge = () => as(POSTER, "UPDATE public.disputes SET helper_response = 'I never did the work.' WHERE job_id = $1 RETURNING id", [JOB]);
const forged = await forge();
check("whoever filed can't write the Helpr's answer", /only the evidence on a dispute may be changed/.test(forged.err ?? "") && (await one("SELECT helper_response FROM public.disputes")) === null, forged);
for (const col of ["reason", "decision_text"]) check(`...nor ${col}, as before`, /only the evidence/.test((await as(POSTER, `UPDATE public.disputes SET ${col} = 'x' WHERE job_id = $1`, [JOB])).err ?? ""));
check("adding a photo to their own report still works", !(await as(POSTER, "SELECT public.rpc_add_dispute_evidence((SELECT id FROM public.disputes), ARRAY[$1])", [`${POSTER}/disputes/${JOB}/1-a.jpg`])).err);

// ── 2. The real archive ──
await job();
const open = () => as(POSTER, "SELECT public.rpc_open_dispute($1, 'Work was not done: The leaves are still there.', '{}'::text[]) AS id", [JOB]);
const first = await open();
const said = await as(HELPR, "UPDATE public.jobs SET dispute_helper_response = 'I raked them all.' WHERE id = $1 RETURNING id", [JOB]);
await as(POSTER, "SELECT public.rpc_withdraw_dispute($1)", [JOB]);
await quiet("UPDATE public.disputes SET decided_at = decided_at - interval '11 minutes', created_at = created_at - interval '11 minutes'"); // the refile cooldown
const second = await open();
const kept = await rows("SELECT id, status, helper_response FROM public.disputes ORDER BY created_at");
check("reporting again still keeps the Helpr's answer on the closed report", !first.err && said.rows?.length === 1 && !second.err && kept.length === 2 && kept[0].helper_response === "I raked them all." && kept[1].helper_response === null, { first, said, second, kept });
check("and afterwards the door is shut", /only the evidence/.test((await forge()).err ?? ""));

// ── 3. Replacing a photo: photo_clean_enqueue keeps the same kind of reading, but photo_keep_owner always sets it first ──
check("the photo flag has not been touched in this session", (await one("SELECT current_setting('app.photo_server_write', true) IS NULL")) === true);
await db.exec("ALTER TABLE storage.objects ADD COLUMN IF NOT EXISTS version text"); // prod has it; the replay's small copy doesn't
const PIC = `${HELPR}/portfolio/a.jpg`;
const put = await attempt("INSERT INTO storage.objects(bucket_id, name, owner, metadata, version) VALUES ('avatars', $1, $2, '{\"mimetype\":\"image/jpeg\"}', 'v1')", [PIC, HELPR]);
const swap = await attempt("UPDATE storage.objects SET version = 'v2' WHERE name = $1 RETURNING version", [PIC]);
check("a member's photo can be replaced at the same address", !put.err && swap.rows?.[0]?.version === "v2", { put, swap });
check("...and the new one is queued to be cleaned, as a member's own", JSON.stringify(await rows("SELECT version, by_server FROM public.photo_clean_queue WHERE name = $1", [PIC])) === JSON.stringify([{ version: "v2", by_server: false }]), await rows("SELECT version, by_server FROM public.photo_clean_queue"));
const cleaned = await attempt("UPDATE storage.objects SET version = 'v3', owner = NULL WHERE name = $1 RETURNING owner", [PIC]);
const mark = await one("SELECT by_server FROM public.photo_clean_queue WHERE name = $1", [PIC]);
check("a write by the cleaner is still marked as the server's, and the photo stays the member's", mark === true && cleaned.rows?.[0]?.owner === HELPR, { cleaned, mark });

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);

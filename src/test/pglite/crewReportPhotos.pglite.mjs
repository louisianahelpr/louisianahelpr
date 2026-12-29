#!/usr/bin/env node
/**
 * PGlite proof for 20261229040221: the photos in a report about one crew member can be opened by that member, the poster and
 * an admin; the rest of the crew reads neither the files nor their paths. Every migration replayed.
 *
 *   node src/test/pglite/crewReportPhotos.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/crewReportPhotos.pglite.mjs   # RED: the same checks on the database before it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261229040221";
const old = process.env.OLD === "1";
const db = await allMigrationsDb({ before: STAMP });
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 500)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } };
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const as = async (id, sql, params, role = "authenticated") => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '${id ? `{"sub":"${id}","role":"${role}","aal":"aal1"}` : `{"role":"${role}"}`}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''"); }
};
const all = JSON.stringify;
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, ELI, SAM, ADMIN, OUTSIDER, CREW] = [1, 2, 3, 5, 8, 6].map(uid);
for (const [id, name] of [[POSTER, "Pat Poster"], [ELI, "Eli Rowe"], [SAM, "Sam Usher"], [ADMIN, "Ada Min"], [OUTSIDER, "Ola Out"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
await quiet("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADMIN]);
const file = (who, name) => `${who}/disputes/${CREW}/${name}.jpg`;
const [A, B, C, SAMS, OTHER] = [file(POSTER, "a"), file(POSTER, "b"), file(POSTER, "c"), file(SAM, "s"), `${POSTER}/disputes/${uid(7)}/a.jpg`];
for (const name of [A, B, C, SAMS, OTHER]) await quiet("INSERT INTO storage.objects(bucket_id, name) VALUES ('proof-photos', $1)", [name]);
const crew = async () => {
  await db.exec(`SET session_replication_role = replica; DELETE FROM public.crew_dispute_sides; DELETE FROM public.crew_dispute_member_outcomes; DELETE FROM public.disputes; DELETE FROM public.group_job_helpers;
    DELETE FROM public.notifications; DELETE FROM public.jobs; SET session_replication_role = origin`);
  await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, is_group_job, helpers_needed, status, payment_status, date_needed, start_time, created_at)
    VALUES ($1, 'Clean gutters', 'x', 'assembly', 100, '1 Oak St', $2, true, 2, 'in_progress', 'escrow', ((now() - interval '30 hours') AT TIME ZONE 'America/Chicago')::date, '09:00', now())`, [CREW, POSTER]);
  for (const [h, n] of [[ELI, 1], [SAM, 2]]) {
    await quiet(`INSERT INTO public.group_job_helpers(job_id, helper_id, status, slot_no, share_cents, helper_confirmed_at, helper_arrived_at) VALUES ($1, $2, 'accepted', $3, 5000, now() - interval '2 days', now() - interval '1 day')`, [CREW, h, n]);
  }
};
const WORDS = "Poor quality work: The gutters are still full of leaves.";
const report = (photos) => as(POSTER, "SELECT public.rpc_report_crew_member_problem($1, $2, $3, $4::text[]) AS id", [CREW, ELI, WORDS, photos]);
const opens = async (who, role) => ((await as(who, "SELECT name FROM storage.objects WHERE bucket_id = 'proof-photos' ORDER BY name", [], role)).rows ?? []).map((r) => r.name);
/** Every row of the case the reader can get at. */
const reads = async (who, role) => {
  const out = [];
  for (const t of ["disputes", "crew_dispute_sides", "notifications"]) out.push((await as(who, `SELECT * FROM public.${t}`, [], role)).rows ?? []);
  out.push((await as(who, "SELECT dispute_evidence_urls FROM public.jobs WHERE id = $1", [CREW], role)).rows ?? []);
  return all(out);
};

// A report filed before the change moves too. Then the migration, three times.
await crew();
const before = await report([A, B]);
if (!old) {
  const sql = readFileSync(`${MIGRATIONS_DIR}${STAMP}_crew_report_photos_reach_who_they_are_about.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
for (const [when, filed] of [["filed before the change", before], ["filed after it", null]]) {
  if (!filed) await crew();
  const r = filed ?? (await report([A, B]));
  check(`${when}: the report is saved`, !r.err, r);
  check(`${when}: Eli, whom it is about, can open both photos and reads their paths`, all((await opens(ELI)).filter((n) => n.startsWith(POSTER))) === all([A, B]) && (await reads(ELI)).includes(A), await opens(ELI));
  check(`${when}: Sam, on the same crew, opens neither and reads no path`, (await opens(SAM)).every((n) => !n.startsWith(POSTER)) && !(await reads(SAM)).includes("/disputes/"), await reads(SAM));
  check(`${when}: the poster and an admin open them and read their paths`, (await opens(POSTER)).includes(A) && (await opens(ADMIN)).includes(B) && (await reads(POSTER)).includes(B) && (await reads(ADMIN)).includes(B));
  check(`${when}: a stranger and a visitor get nothing`, (await opens(OUTSIDER)).length === 0 && (await opens("", "anon")).length === 0 && !(await reads(OUTSIDER)).includes("/disputes/") && !(await reads("", "anon")).includes("/disputes/"));
}
const id = await one("SELECT id FROM public.disputes WHERE job_id = $1", [CREW]);
const add = (who, photos) => as(who, "SELECT public.rpc_add_dispute_evidence($1, $2::text[]) AS urls", [id, photos]);
const more = await add(POSTER, [C, A]);
check("the poster adds one later: they see all three, Eli can open it, Sam reads no path", all(more.rows?.[0]?.urls) === all([A, B, C]) && (await opens(ELI)).includes(C) && !(await reads(SAM)).includes(C), more);
const sams = await add(SAM, [SAMS]);
check("a photo Sam adds to his own side is on the dispute, as before", all(sams.rows?.[0]?.urls) === all([SAMS]) && (await reads(POSTER)).includes(SAMS), sams);
check("somebody else's upload, or one for another job, is refused", /dispute_evidence_invalid_url/.test((await add(POSTER, [SAMS])).err ?? "") && /dispute_evidence_invalid_url/.test((await add(POSTER, [OTHER])).err ?? ""));
const many = Array.from({ length: 48 }, (_, i) => file(POSTER, `m${i}`));
for (let i = 0; i < 40; i += 10) await add(POSTER, many.slice(i, i + 10));
check("fifty photos in all is still the most", /dispute_evidence_limit/.test((await add(POSTER, many.slice(40, 48))).err ?? ""), await one("SELECT cardinality(evidence_urls) FROM public.disputes WHERE id = $1", [id]));
await crew();
for (const bad of [SAMS, OTHER]) check(`a report with ${bad === SAMS ? "somebody else's" : "another job's"} photo is refused, and nothing is filed`, /dispute_evidence_invalid_url/.test((await report([bad])).err ?? "") && (await one("SELECT count(*)::int FROM public.disputes")) === 0);
check("no photos is fine", !(await report([])).err);

// An admin decides, then changes the decision: the case is opened again with the photos.
await crew();
await report([A]);
const first = await one("SELECT id FROM public.disputes WHERE job_id = $1", [CREW]);
await quiet("UPDATE public.disputes SET status = 'decided', decided_at = now(), decision_text = 'x', payout_split = '{}', execution_status = 'failed' WHERE id = $1", [first]);
await quiet("UPDATE public.jobs SET status = 'completed', dispute_status = 'resolved' WHERE id = $1", [CREW]);
const again = await as(ADMIN, "SELECT public.rpc_supersede_dispute_decision($1, 'Looked again at the photos.') AS r", [first]);
const reopened = await one("SELECT id FROM public.disputes WHERE job_id = $1 AND status = 'open'", [CREW]);
const carried = await attempt("SELECT report_words, report_photos FROM public.crew_dispute_sides WHERE dispute_id = $1", [reopened]);
check("a case opened again keeps the photos beside the words", !again.err && all(carried.rows?.[0]) === all({ report_words: WORDS, report_photos: [A] }), { again, carried });

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);

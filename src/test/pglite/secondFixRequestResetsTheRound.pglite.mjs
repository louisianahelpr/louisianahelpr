#!/usr/bin/env node
/**
 * PGlite proof for 20261203200339_second_fix_request_resets_the_round.sql (fix queue 12-03, Q1-11: JOB-285).
 *
 * Round 1: the poster asks for a fix (in_progress -> revision_requested), the Helpr sends it (resolve_revision's write:
 * revision_completed_at + revision_acceptance_deadline). Round 2: the poster says "Something's not right" again, a
 * same-status write that stamps a new revision_requested_at (CompletionChoiceSheet). Round 2 must clear the delivered
 * stamps, give a fresh 72 h, and count; round 3 must raise the 3+ changes flag. A same-status write WITHOUT a new
 * stamp (the Helpr's delivery, a note edit) keeps the round.
 *
 *   node src/test/pglite/secondFixRequestResetsTheRound.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/secondFixRequestResetsTheRound.pglite.mjs # RED (the old bodies skip round 2)
 *   MIGRATION_PATH=<planted copy> node ...                                            # RED on a planted defect
 *
 * World: both trigger functions are cut VERBATIM from the migration (or, with NEW_MIGRATION=skip, from their newest
 * older CREATEs: 20260330203504 and 20261109193417), on triggers named as on prod (BEFORE UPDATE, alphabetical order).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261203200339_second_fix_request_resets_the_round.sql`, "utf8");

function cutFn(src, name) {
  const at = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not found`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(src.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = src.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${src.slice(at, end)};`;
}

const POSTER = "00000000-0000-4000-8000-000000000001", HELPR = "00000000-0000-4000-8000-000000000002";
const JOB = "00000000-0000-4000-8000-0000000000aa";

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, status text, customer_id uuid, helper_id uuid, revision_count int DEFAULT 0,
    revision_note text, revision_requested_at timestamptz, revision_deadline timestamptz, revision_completed_at timestamptz,
    revision_acceptance_deadline timestamptz);
  CREATE TABLE public.fraud_flags (id bigserial PRIMARY KEY, user_id uuid, flag_type text, details text, job_id uuid);
  CREATE TABLE public.notifications (id bigserial PRIMARY KEY, user_id uuid, title text, message text, type text, link text, job_id uuid);
  INSERT INTO public.jobs (id, title, status, customer_id, helper_id) VALUES ('${JOB}', 'Paint a fence', 'in_progress', '${POSTER}', '${HELPR}');
`);
if (process.env.NEW_MIGRATION === "skip") {
  await db.exec(cutFn(readFileSync(`${DIR}20260330203504_3ae6347b-55ac-48fa-b70c-bc9080813111.sql`, "utf8"), "set_revision_deadline"));
  await db.exec(cutFn(readFileSync(`${DIR}20261109193417_revision_notices_plain_words.sql`, "utf8"), "track_revision_scope_creep"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}
await db.exec(`
  CREATE TRIGGER set_revision_deadline_trigger BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.set_revision_deadline();
  CREATE TRIGGER jobs_track_revision_scope_creep BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.track_revision_scope_creep();
`);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const job = async () => (await db.query(`SELECT * FROM public.jobs WHERE id = $1`, [JOB])).rows[0];
// The poster's "Something's not right" (CompletionChoiceSheet: status + note + a new revision_requested_at).
const ask = (at) => db.query(`UPDATE public.jobs SET status = 'revision_requested', revision_note = 'Still streaky', revision_requested_at = $2 WHERE id = $1`, [JOB, at]);
// create-payment resolve_revision: the Helpr sends the fix.
const deliver = (at) => db.query(`UPDATE public.jobs SET revision_completed_at = $2, revision_acceptance_deadline = $2::timestamptz + interval '72 hours' WHERE id = $1 AND status = 'revision_requested' AND revision_completed_at IS NULL RETURNING id`, [JOB, at]);
// Age the round so a fresh deadline is visible as a change.
const age = () => db.exec(`UPDATE public.jobs SET revision_deadline = now() - interval '10 days' WHERE id = '${JOB}'`);

await ask("2026-12-01T10:00:00Z");
let j = await job();
ok("JOB-285 round 1 starts as before: a deadline 72 h out, count 1", j.revision_count === 1 && j.revision_deadline > new Date(Date.now() + 71 * 3600e3), JSON.stringify(j));
let d = await deliver("2026-12-01T12:00:00Z");
j = await job();
ok("JOB-285 the Helpr's delivery keeps the round (no reset on a same-status write without a new stamp)", d.rows.length === 1 && j.revision_completed_at !== null && j.revision_acceptance_deadline !== null && j.revision_count === 1, JSON.stringify(j));

await age();
await db.query(`UPDATE public.jobs SET revision_note = 'edited' WHERE id = $1`, [JOB]);
j = await job();
ok("JOB-285 a note edit keeps the round's stamps", j.revision_completed_at !== null && j.revision_deadline < new Date() && j.revision_count === 1, JSON.stringify(j));

// Round 2: "Something's not right" again on a job that is already revision_requested.
await ask("2026-12-02T09:00:00Z");
j = await job();
ok("JOB-285 round 2 clears the delivered stamp, so 'Mark fixed' comes back", j.revision_completed_at === null, JSON.stringify(j));
ok("JOB-285 round 2 clears the old acceptance deadline, so no escalation or admin approve over the new 'not done'", j.revision_acceptance_deadline === null, JSON.stringify(j));
ok("JOB-285 round 2 gives the Helpr a fresh 72 hours", j.revision_deadline > new Date(Date.now() + 71 * 3600e3), JSON.stringify(j));
ok("JOB-285 round 2 is counted", j.revision_count === 2, JSON.stringify(j));
d = await deliver("2026-12-02T15:00:00Z");
ok("JOB-285 the Helpr's second delivery now writes (resolve_revision matches the row)", d.rows.length === 1);

const flags0 = (await db.query(`SELECT count(*)::int AS n FROM public.fraud_flags`)).rows[0].n;
await ask("2026-12-03T09:00:00Z");
j = await job();
const flags = (await db.query(`SELECT count(*)::int AS n FROM public.fraud_flags WHERE flag_type = 'scope_creep'`)).rows[0].n;
const notes = (await db.query(`SELECT user_id FROM public.notifications WHERE title LIKE 'Several changes asked%'`)).rows;
ok("JOB-285 round 3 is counted and raises the 3+ changes flag once", j.revision_count === 3 && flags0 === 0 && flags === 1, `count=${j.revision_count} flags=${flags}`);
ok("JOB-285 round 3 tells both sides", notes.length === 2, JSON.stringify(notes));

// A double tap of the same round (the same stamp written twice) does not count twice.
await db.query(`UPDATE public.jobs SET status = 'revision_requested', revision_note = 'again' WHERE id = $1`, [JOB]);
j = await job();
ok("JOB-285 a same-status write with the same stamp is not a new round", j.revision_count === 3, JSON.stringify(j));

if (process.env.NEW_MIGRATION !== "skip") {
  for (const fn of ["set_revision_deadline", "track_revision_scope_creep"]) {
    const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0]?.a ?? "";
    ok(`JOB-285 ${fn} stays service_role only`, !/anon=|authenticated=|(^|[{,])=X\//.test(acl) && /service_role=X/.test(acl), acl);
  }
}

console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);

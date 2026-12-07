#!/usr/bin/env node
/**
 * PGlite proof for 20261207105243_dispute_both_sides_add_evidence_and_answer.sql (fix queue 12-03, Q1-11: JOB-456).
 *
 * The side that did NOT file a dispute can add photos (poster, hired Helpr, crew roster member), on any open dispute;
 * nobody outside the job can, nothing can be removed, a closed dispute takes nothing. The poster who did not file can
 * write their side (rpc_answer_dispute); the filer can't, and nobody can write it by a direct UPDATE.
 *
 *   node src/test/pglite/disputeBothSidesAddEvidence.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/disputeBothSidesAddEvidence.pglite.mjs # RED (the old RPC refuses the non-filer)
 *   MIGRATION_PATH=<planted copy> node ...                                        # RED on a planted defect
 *
 * World: rpc_add_dispute_evidence and the new objects run VERBATIM from the migration (with NEW_MIGRATION=skip, the
 * RPC is cut from its newest older CREATE in 20260915071502). Stubs: auth.uid() (request.jwt.claim.sub),
 * dispute_evidence_url_ok (the path form only: <uploader>/disputes/<job>/<file>), and the append-only trigger's
 * rule (nothing on file is removed) for direct writes.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261207105243_dispute_both_sides_add_evidence_and_answer.sql`, "utf8");

function cutFn(src, name) {
  const at = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not found`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(src.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = src.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${src.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const POSTER = U(1), HELPR = U(2), STRANGER = U(3), CREW_POSTER = U(4), CREW_A = U(5);
const JOB = U(10), CREW_JOB = U(11), CLOSED_JOB = U(12);
const D_HELPR_FILED = U(20), D_CREW = U(21), D_CLOSED = U(22);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, is_group_job boolean DEFAULT false,
    dispute_evidence_urls text[]);
  CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
  CREATE TABLE public.disputes (id uuid PRIMARY KEY, job_id uuid, opener_id uuid, status text, reason text,
    evidence_urls text[] DEFAULT '{}', created_at timestamptz DEFAULT now());
  CREATE FUNCTION public.dispute_evidence_url_ok(_url text, _uploader uuid, _job_id uuid) RETURNS boolean
    LANGUAGE sql IMMUTABLE AS $$
      SELECT _url IS NOT NULL AND _uploader IS NOT NULL AND _job_id IS NOT NULL
         AND split_part(_url, '/', 1) = _uploader::text AND split_part(_url, '/', 2) = 'disputes'
         AND split_part(_url, '/', 3) = _job_id::text $$;
  CREATE FUNCTION public.stub_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NOT (COALESCE(NEW.evidence_urls, '{}') @> COALESCE(OLD.evidence_urls, '{}')) THEN
      RAISE EXCEPTION 'dispute_evidence_append_only' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_dispute_evidence_append_only BEFORE UPDATE OF evidence_urls ON public.disputes
    FOR EACH ROW EXECUTE FUNCTION public.stub_append_only();
  INSERT INTO public.jobs (id, customer_id, helper_id, is_group_job) VALUES
    ('${JOB}', '${POSTER}', '${HELPR}', false),
    ('${CREW_JOB}', '${CREW_POSTER}', NULL, true),
    ('${CLOSED_JOB}', '${POSTER}', '${HELPR}', false);
  INSERT INTO public.group_job_helpers VALUES ('${CREW_JOB}', '${CREW_A}');
  INSERT INTO public.disputes (id, job_id, opener_id, status, reason) VALUES
    ('${D_HELPR_FILED}', '${JOB}', '${HELPR}', 'open', 'The poster added a second room after I got there'),
    ('${D_CREW}', '${CREW_JOB}', '${CREW_POSTER}', 'open', 'Half the boxes were left in the driveway'),
    ('${D_CLOSED}', '${CLOSED_JOB}', '${HELPR}', 'decided', 'Closed one');
`);

if (process.env.NEW_MIGRATION === "skip") {
  await db.exec(cutFn(readFileSync(`${DIR}20260915071502_reapply_dispute_settlement_objects.sql`, "utf8"), "rpc_add_dispute_evidence"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}
await db.exec(`GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
  GRANT SELECT, UPDATE ON public.disputes, public.jobs TO authenticated;`);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
async function as(uid, sql, params = []) {
  try {
    await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
    const r = await db.query(sql, params);
    return { rows: r.rows };
  } catch (e) {
    return { error: e.message };
  } finally {
    await db.exec(`RESET ROLE;`);
  }
}
const evidence = async (id) => (await db.query(`SELECT evidence_urls FROM public.disputes WHERE id = $1`, [id])).rows[0].evidence_urls;
const add = (uid, dispute, urls) => as(uid, `SELECT public.rpc_add_dispute_evidence($1::uuid, $2::text[]) AS m`, [dispute, urls]);

// The Helpr filed; the poster (the side that did NOT file) adds photos.
const posterUrl = `${POSTER}/disputes/${JOB}/kitchen.jpg`;
let r = await add(POSTER, D_HELPR_FILED, [posterUrl]);
ok("JOB-456 the poster adds photos to a dispute the Helpr filed", !r.error && (await evidence(D_HELPR_FILED)).includes(posterUrl), r.error ?? "");
const mirror = (await db.query(`SELECT dispute_evidence_urls FROM public.jobs WHERE id = $1`, [JOB])).rows[0].dispute_evidence_urls ?? [];
ok("JOB-456 the poster's photo is mirrored onto the job", mirror.includes(posterUrl), JSON.stringify(mirror));

// The filer can add too, and the poster's photo stays.
const helprUrl = `${HELPR}/disputes/${JOB}/after.jpg`;
r = await add(HELPR, D_HELPR_FILED, [helprUrl]);
const both = await evidence(D_HELPR_FILED);
ok("JOB-456 the filer adds photos through the same RPC, and nothing on file is lost", !r.error && both.includes(posterUrl) && both.includes(helprUrl), r.error ?? JSON.stringify(both));

// A double submit stores nothing twice.
await add(POSTER, D_HELPR_FILED, [posterUrl]);
ok("JOB-456 a double submit stores nothing twice", (await evidence(D_HELPR_FILED)).filter((u) => u === posterUrl).length === 1);

// A crew: the poster filed, a roster member (jobs.helper_id is NULL) adds photos.
const crewUrl = `${CREW_A}/disputes/${CREW_JOB}/boxes.jpg`;
r = await add(CREW_A, D_CREW, [crewUrl]);
ok("JOB-456 a crew roster member adds photos to the poster's dispute", !r.error && (await evidence(D_CREW)).includes(crewUrl), r.error ?? "");

// Refusals.
r = await add(STRANGER, D_HELPR_FILED, [`${STRANGER}/disputes/${JOB}/x.jpg`]);
ok("JOB-456 someone outside the job is refused", /not authorized/.test(r.error ?? ""), r.error ?? "no error");
r = await add(POSTER, D_HELPR_FILED, [`${HELPR}/disputes/${JOB}/not-mine.jpg`]);
ok("JOB-456 a photo the caller didn't upload is refused", /dispute_evidence_invalid_url/.test(r.error ?? ""), r.error ?? "no error");
r = await add(POSTER, D_CLOSED, [`${POSTER}/disputes/${CLOSED_JOB}/late.jpg`]);
ok("JOB-456 a closed dispute takes no photos", /dispute_evidence_not_allowed/.test(r.error ?? ""), r.error ?? "no error");

// Neither side can remove what is on file (direct write, the opener's UPDATE policy shape).
r = await as(HELPR, `UPDATE public.disputes SET evidence_urls = ARRAY[$2] WHERE id = $1 RETURNING id`, [D_HELPR_FILED, helprUrl]);
ok("JOB-456 a party can't remove the other side's photo", /append_only/.test(r.error ?? ""), r.error ?? "no error");

if (process.env.NEW_MIGRATION !== "skip") {
  // The poster's side in words.
  r = await as(POSTER, `SELECT public.rpc_answer_dispute($1::uuid, $2) AS a`, [JOB, "  I asked about the second room first and he said yes.  "]);
  const row = (await db.query(`SELECT poster_answer, poster_answered_at FROM public.disputes WHERE id = $1`, [D_HELPR_FILED])).rows[0];
  ok("JOB-456 the poster writes their side on a dispute the Helpr filed (trimmed)", !r.error && row.poster_answer === "I asked about the second room first and he said yes." && row.poster_answered_at, r.error ?? JSON.stringify(row));
  r = await as(CREW_POSTER, `SELECT public.rpc_answer_dispute($1::uuid, $2) AS a`, [CREW_JOB, "My own words again"]);
  ok("JOB-456 the poster who filed can't answer their own dispute", /dispute_answer_own_dispute/.test(r.error ?? ""), r.error ?? "no error");
  r = await as(HELPR, `SELECT public.rpc_answer_dispute($1::uuid, $2) AS a`, [JOB, "Writing the poster's side"]);
  ok("JOB-456 the Helpr can't write the poster's side", /not authorized/.test(r.error ?? ""), r.error ?? "no error");
  r = await as(POSTER, `SELECT public.rpc_answer_dispute($1::uuid, $2) AS a`, [CLOSED_JOB, "Too late now"]);
  ok("JOB-456 no answer on a closed dispute", /dispute_answer_not_open/.test(r.error ?? ""), r.error ?? "no error");
  r = await as(POSTER, `SELECT public.rpc_answer_dispute($1::uuid, $2) AS a`, [JOB, "   "]);
  ok("JOB-456 a blank answer is refused", /dispute_answer_length/.test(r.error ?? ""), r.error ?? "no error");
  r = await as(HELPR, `UPDATE public.disputes SET poster_answer = 'forged' WHERE id = $1 RETURNING id`, [D_HELPR_FILED]);
  ok("JOB-456 the filer can't write the poster's side by a direct UPDATE", /poster_answer_server_owned/.test(r.error ?? ""), r.error ?? "no error");
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'rpc_answer_dispute'`)).rows[0]?.a ?? "";
  ok("JOB-456 rpc_answer_dispute is not executable by anon or PUBLIC", /authenticated=X/.test(acl) && !/anon=/.test(acl) && !/(^|,|\{)=X/.test(acl), acl);
}

console.log(failed === 0 ? "ALL OK" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);

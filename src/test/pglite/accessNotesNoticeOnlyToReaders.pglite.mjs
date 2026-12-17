#!/usr/bin/env node
/**
 * PGlite proof for 20261217004239_access_notes_notice_only_to_readers.sql (JOB-277): "Access notes updated" goes
 * only to people can_read_job_access_notes lets read them (the accepted Helpr, confirmed crew, confirmed visits).
 *
 *   node src/test/pglite/accessNotesNoticeOnlyToReaders.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/accessNotesNoticeOnlyToReaders.pglite.mjs  # RED
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261217004239_access_notes_notice_only_to_readers.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\0*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}


const P = "11111111-1111-1111-1111-111111111111"; // poster
const H = "22222222-2222-2222-2222-222222222222"; // offered Helpr, not yet accepted
const C1 = "33333333-3333-3333-3333-333333333333"; // confirmed crew member
const C2 = "44444444-4444-4444-4444-444444444444"; // crew member not confirmed
const H2 = "55555555-5555-5555-5555-555555555555"; // accepted Helpr on job B
const JA = "aaaaaaaa-0000-0000-0000-000000000001";
const JB = "aaaaaaaa-0000-0000-0000-000000000002";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, helper_confirmed_at timestamptz,
  recurring_helper_id uuid, parent_job_id uuid, status text default 'accepted');
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_confirmed_at timestamptz);
CREATE TABLE public.job_access_notes (job_id uuid primary key, notes text);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text,
  link text, job_id uuid, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS 'SELECT COALESCE(p_full, p_fallback)';
INSERT INTO profiles VALUES ('${P}', 'Pat');
INSERT INTO jobs (id, title, customer_id, helper_id, helper_confirmed_at) VALUES
  ('${JA}', 'Rake leaves', '${P}', '${H}', NULL),
  ('${JB}', 'Wash car', '${P}', '${H2}', now());
INSERT INTO group_job_helpers VALUES ('${JA}', '${C1}', now()), ('${JA}', '${C2}', NULL);
`);
await db.exec(skip ? newestBefore("job_access_notes_changed", MIG) : readFileSync(`${dir}${MIG}`, "utf8"));
if (!skip) { await db.exec(readFileSync(`${dir}${MIG}`, "utf8")); await db.exec(readFileSync(`${dir}${MIG}`, "utf8")); }
await db.exec(`CREATE TRIGGER t AFTER INSERT OR UPDATE OR DELETE ON public.job_access_notes FOR EACH ROW EXECUTE FUNCTION public.job_access_notes_changed();`);
await db.exec(`INSERT INTO job_access_notes VALUES ('${JA}', 'Gate 1234'), ('${JB}', 'Side door');`);
const who = async (jid) => (await db.query(`SELECT user_id::text u FROM notifications WHERE job_id = '${jid}' AND title = 'Access notes updated' ORDER BY 1`)).rows.map((r) => r.u);
let fail = 0;
const check = (ok, label) => { console.log(`${ok ? "PASS" : "FAIL"} ${label}`); if (!ok) fail++; };
const a = await who(JA);
check(!a.includes(H), "the offered Helpr who has not accepted is not told (they cannot read the notes)");
check(!a.includes(C2), "the crew member who has not confirmed is not told");
check(a.includes(C1), "the confirmed crew member is told");
check((await who(JB)).includes(H2), "the accepted Helpr is told");
if (fail) { console.log(`${fail} FAIL`); process.exit(1); }
console.log("all PASS (migration applied 3x)");

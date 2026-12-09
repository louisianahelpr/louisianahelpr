#!/usr/bin/env node
/**
 * PGlite proof for 20261209235910_q4_58_booking_clash_after_accept (fix queue 1203 Q4-58, JOB-174): an offer the
 * Helpr has not accepted is not a booking. The double-booking notice and the card's clash line wait for the accept,
 * and fire when it lands.
 *
 *   node src/test/pglite/q458BookingClashAfterAccept.pglite.mjs                    # AFTER: new rule applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q458BookingClashAfterAccept.pglite.mjs # RED: the previous definition
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). The base is 20261012171958 (the rule,
 * the card read, the notice and its triggers). The new migration's helpr_booking_clashes and trigger are cut from the
 * file and applied on top; its two schedule-change restatements need tables this stand-in lacks, so they are checked
 * as text by src/test/fixQueue1203/q4-58.test.tsx.
 * The offer is accept_application's write (helper_id + status 'accepted', helper_confirmed_at NULL); the accept is
 * complete_job_accept's (helper_confirmed_at = now()).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const read = (rel) => readFileSync(new URL(rel, import.meta.url).pathname, "utf8");
const MIGDIR = "../../../supabase/migrations/";
const BASE = read(`${MIGDIR}20261012171958_helpr_double_booking_notice.sql`);
const NEWSQL = read(`${MIGDIR}20261209235910_q4_58_booking_clash_after_accept.sql`);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the previous definition (expect FAILs)`);

function cutFn(sql, name) {
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}
const trig = NEWSQL.slice(NEWSQL.indexOf("DROP TRIGGER IF EXISTS zz_notify_helpr_of_booking_clash ON public.jobs;"));
const NEW = `${cutFn(NEWSQL, "helpr_booking_clashes")}
REVOKE ALL ON FUNCTION public.helpr_booking_clashes(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_booking_clashes(uuid) TO service_role;
${trig}`;

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text, customer_id uuid, helper_id uuid, status public.job_status NOT NULL DEFAULT 'open',
  date_needed date, start_time time, estimated_hours numeric, helper_completed_at timestamptz, helper_confirmed_at timestamptz,
  is_group_job boolean DEFAULT false, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.group_job_helpers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid,
  status text NOT NULL DEFAULT 'accepted', helper_completed_at timestamptz);
CREATE TABLE public.error_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), severity text NOT NULL, message text NOT NULL,
  url text, tags jsonb NOT NULL DEFAULT '{}', context jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, job_id uuid, title text, message text, type text, link text);
GRANT USAGE ON SCHEMA public TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`);
await db.exec(BASE);
if (MODE !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
  check("new rule and trigger apply 3x (replay-safe)", true);
}

const H = "aaaaaaaa-0000-4000-8000-000000000001";
const P = "bbbbbbbb-0000-4000-8000-000000000002";
const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const day = (await db.query("SELECT ((now() AT TIME ZONE 'America/Chicago')::date + 30)::text AS d")).rows[0].d;
await db.exec(`
INSERT INTO public.jobs (id, title, customer_id, date_needed, start_time, estimated_hours) VALUES
  ('${id(1)}', 'Fence', '${P}', '${day}', '09:00', 2),
  ('${id(2)}', 'Gutters', '${P}', '${day}', '10:00', 1),
  ('${id(3)}', 'Mow', '${P}', '${day}', '14:00', 1),
  ('${id(4)}', 'Rake', '${P}', '${day}', '14:30', 1);
`);
const notes = async (n) => (await db.query(`SELECT job_id, message FROM public.notifications WHERE user_id = '${H}' AND job_id = '${id(n)}'`)).rows;
const offer = (n) => db.exec(`UPDATE public.jobs SET helper_id = '${H}', status = 'accepted' WHERE id = '${id(n)}'`);
const accept = (n) => db.exec(`UPDATE public.jobs SET helper_confirmed_at = now() WHERE id = '${id(n)}'`);
async function clashesAs(uid) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.uid', '${uid}', false);`);
  try {
    return (await db.query("SELECT job_id, other_job_id FROM public.my_schedule_clashes()")).rows
      .map((r) => `${r.job_id.slice(-1)}>${r.other_job_id.slice(-1)}`).sort();
  } finally {
    await db.exec("RESET ROLE;");
  }
}

await offer(1);
await accept(1);
check("Fence offered and accepted: a booking, no notice (nothing overlaps yet)", (await notes(1)).length === 0);

await offer(2);
check("JOB-174: an OFFER that overlaps a booking sends no 'booked for two jobs' notice", (await notes(2)).length === 0, JSON.stringify(await notes(2)));
check("JOB-174: ...and neither card says it is booked twice while the offer waits", JSON.stringify(await clashesAs(H)) === "[]", JSON.stringify(await clashesAs(H)));

await accept(2);
const n2 = await notes(2);
check("JOB-174: when the Helpr accepts it, the double-booking notice fires once, on that job", n2.length === 1 && /"Gutters" and "Fence" overlap/.test(n2[0].message), JSON.stringify(n2));
check("JOB-174: ...and both cards now show the clash", JSON.stringify(await clashesAs(H)) === JSON.stringify(["1>2", "2>1"]), JSON.stringify(await clashesAs(H)));

await offer(3);
await offer(4);
check("JOB-174: two pending offers that overlap each other tell the Helpr nothing", (await notes(3)).length + (await notes(4)).length === 0);

await db.exec(`UPDATE public.jobs SET start_time = '09:30' WHERE id = '${id(3)}'`);
check("JOB-174: an unaccepted offer moved over a booking still tells nothing", (await notes(3)).length === 0);

const series = id(5);
await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, status, date_needed, start_time, estimated_hours, helper_confirmed_at)
  VALUES ('${series}', 'Weekly clean', '${P}', '${H}', 'accepted', '${day}', '09:15', 1, now())`);
check("a series visit inserted already accepted into a clash is still told", (await notes(5)).length === 1, JSON.stringify(await notes(5)));

const can = async (role, sig) => (await db.query(`SELECT has_function_privilege('${role}', '${sig}', 'EXECUTE') AS v`)).rows[0].v;
check("the raw rule stays service_role only", (await can("authenticated", "public.helpr_booking_clashes(uuid)")) === false && (await can("anon", "public.helpr_booking_clashes(uuid)")) === false);

console.log(failures ? `\n${failures} FAIL(s)` : "\nall PASS");
process.exit(failures ? 1 : 0);

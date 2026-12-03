#!/usr/bin/env node
/**
 * PGlite proof for 20261203154839_crew_dayof_heads_up (JOB-605, deep audit 12-03).
 *
 *   npx tsx src/test/pglite/crewDayofHeadsUp.pglite.mjs [--replay]
 *
 * sweep_dayof_confirm_reminders and continue_day_label are read from their EFFECTIVE definitions before this
 * migration (src/test/helpers/effectiveFunctionDefs.ts), never a pinned file. Stub (not under test): log_cron_defect.
 *
 * RED-BEFORE (migration NOT applied), a crew of two hired 3 days out, one day before:
 *   R1  each member is asked to "tap to confirm" (no such control exists for a crew);
 *   R2  at T-12h the poster is told the crew hasn't confirmed and to line up a backup.
 * AFTER:
 *   A1  each member gets ONE 'Your crew job is tomorrow' heads-up naming the day; no row says "tap to confirm";
 *   A2  the poster gets ONE 'Your crew comes tomorrow'; a second run sends nothing more (the one-per-job stamp);
 *   A3  at T-12h the poster gets no "hasn't confirmed" row;
 *   A4  the single booking beside it is unchanged: its Helpr and poster still get 'Still on for tomorrow?', and the
 *       T-12h "Your Helpr hasn't confirmed yet" still reaches its poster;
 *   A5  both new titles are always-on job reminders (job_reminder_types), so no switch silences them.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261203154839_crew_dayof_heads_up.sql";
const MIGRATION = process.env.NEW_MIGRATION_FILE ? readFileSync(process.env.NEW_MIGRATION_FILE, "utf8") : readFileSync(DIR + THIS, "utf8");
const REPLAY = process.argv.includes("--replay");

const BEFORE_DEFS = effectiveDefs(DIR, { before: THIS });
function fnStmt(name) {
  const d = BEFORE_DEFS.get(name);
  if (!d) throw new Error(`no migration before ${THIS} defines ${name}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  const end = d.stmt.indexOf(open[1], open.index + open[0].length);
  return `${d.stmt.slice(0, end + open[1].length)};`;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(1), M1 = U(2), M2 = U(3), SOLO = U(5), SOLO_POSTER = U(6);
const CREW = U(101), SINGLE = U(102);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, title text,
  status text NOT NULL DEFAULT 'open', is_group_job boolean DEFAULT false,
  date_needed date, start_time time,
  helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, poster_confirmed_at timestamptz,
  dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz);
CREATE TABLE public.group_job_helpers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  helper_id uuid, helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
  message text, link text, read boolean DEFAULT false, job_id uuid);
CREATE TABLE public.cron_defects (fn text, key text, err text);
-- As 20261030031059 creates it.
CREATE TABLE public.job_reminder_types (
  kind text PRIMARY KEY, label text NOT NULL, description text NOT NULL, always_on boolean NOT NULL, pref_column text,
  match_type text NOT NULL, match_title text NOT NULL, match_message_like text, sort_order integer NOT NULL DEFAULT 100,
  CONSTRAINT job_reminder_types_switch_shape CHECK (always_on = (pref_column IS NULL)));
CREATE UNIQUE INDEX job_reminder_types_match_key ON public.job_reminder_types (match_type, match_title, coalesce(match_message_like, ''));
INSERT INTO public.job_reminder_types VALUES ('dayof_confirm', 'Still on for tomorrow?', 'x', true, NULL, 'job_update', 'Still on for tomorrow?', NULL, 10);

CREATE FUNCTION public.log_cron_defect(p_fn text, p_key text, p_err text, p_ctx jsonb) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.cron_defects VALUES (p_fn, p_key, p_err) $$;

${fnStmt("continue_day_label")}

${fnStmt("sweep_dayof_confirm_reminders")}
`;

const db = new PGlite();
const all = async (sql, p) => (await db.query(sql, p)).rows;
const at = (offset) =>
  `(now() AT TIME ZONE 'America/Chicago' + interval '${offset}')::date, (now() AT TIME ZONE 'America/Chicago' + interval '${offset}')::time`;

/** A crew of two (both hired 3 days ago) and a single booking, both starting at `offset`. */
async function seed(offset) {
  await db.exec(`
    DELETE FROM public.notifications; DELETE FROM public.cron_defects; DELETE FROM public.group_job_helpers; DELETE FROM public.jobs;
    INSERT INTO public.jobs (id, customer_id, title, status, is_group_job, date_needed, start_time)
      VALUES ('${CREW}', '${POSTER}', 'Move a piano', 'accepted', true, ${at(offset)});
    INSERT INTO public.group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES
      ('${CREW}', '${M1}', now() - interval '3 days'), ('${CREW}', '${M2}', now() - interval '3 days');
    INSERT INTO public.jobs (id, customer_id, helper_id, title, status, date_needed, start_time, helper_confirmed_at)
      VALUES ('${SINGLE}', '${SOLO_POSTER}', '${SOLO}', 'Mow a lawn', 'accepted', ${at(offset)}, now() - interval '3 days');
  `);
}
const rows = (uid) => all(`SELECT title, message FROM public.notifications WHERE user_id = $1 ORDER BY title`, [uid]);
const sweep = () => db.exec(`SELECT public.sweep_dayof_confirm_reminders()`);

await db.exec(SCHEMA);
console.log(`world: sweep_dayof_confirm_reminders + continue_day_label from their effective definitions before ${THIS}`);

console.log("\n── RED-BEFORE (migration NOT applied) ───────────────────────────");
await seed("+20 hours");
await sweep();
const r1 = [...(await rows(M1)), ...(await rows(M2))];
check("R1 each crew member is asked to 'tap to confirm' a crew has no control for", r1.length === 2 && r1.every((r) => /tap to confirm/.test(r.message)), JSON.stringify(r1));
await seed("+10 hours");
await sweep();
const r2 = (await rows(POSTER)).filter((r) => /confirmed yet/.test(r.title));
check("R2 at T-12h the crew poster is told the crew hasn't confirmed", r2.length === 1 && /line up a backup/.test(r2[0].message), JSON.stringify(r2));

for (let i = 1; i <= (REPLAY ? 3 : 1); i++) {
  try {
    await db.exec(MIGRATION);
    console.log(`\napply #${i}: OK`);
  } catch (e) {
    console.log(`\napply #${i}: FAILED — ${e.message ?? e}`);
    failures++;
  }
}

console.log("\n── AFTER (migration applied) ────────────────────────────────────");
await seed("+20 hours");
await sweep();
await sweep();
const m1 = await rows(M1), m2 = await rows(M2), poster = await rows(POSTER);
const day = (await all(`SELECT public.continue_day_label(date_needed, start_time) AS d FROM public.jobs WHERE id = $1`, [CREW]))[0].d;
check(
  "A1 each member gets ONE 'Your crew job is tomorrow' naming the day, and nothing asks for a tap to confirm",
  [m1, m2].every((r) => r.length === 1 && r[0].title === "Your crew job is tomorrow" &&
    r[0].message === `"Move a piano" starts ${day}. Nothing to confirm. Just tap I'm on my way when you leave.`),
  JSON.stringify({ m1, m2 }),
);
check(
  "A2 the poster gets ONE 'Your crew comes tomorrow' (a second run sends nothing more)",
  poster.length === 1 && poster[0].title === "Your crew comes tomorrow" &&
    poster[0].message === `"Move a piano" starts ${day}. You'll see each Helpr on the job as they head out and arrive.`,
  JSON.stringify(poster),
);
const anyAsk = await all(`SELECT 1 FROM public.notifications WHERE job_id = $1 AND (message LIKE '%tap to confirm%' OR title = 'Still on for tomorrow?')`, [CREW]);
check("A1b no crew row says 'tap to confirm' or 'Still on for tomorrow?'", anyAsk.length === 0);
const solo = await rows(SOLO), soloPoster = await rows(SOLO_POSTER);
check("A4a the single booking still gets 'Still on for tomorrow?' (Helpr and poster)",
  solo.length === 1 && solo[0].title === "Still on for tomorrow?" && soloPoster.length === 1 && soloPoster[0].title === "Still on for tomorrow?",
  JSON.stringify({ solo, soloPoster }));

await seed("+10 hours");
await db.exec(`UPDATE public.jobs SET dayof_confirm_reminder_sent_at = now()`);
await sweep();
const a3 = await rows(POSTER);
check("A3 at T-12h the crew poster gets no 'hasn't confirmed' row", a3.length === 0, JSON.stringify(a3));
const a4b = await rows(SOLO_POSTER);
check("A4b the single booking's poster still hears 'Your Helpr hasn't confirmed yet' at T-12h",
  a4b.length === 1 && a4b[0].title === "Your Helpr hasn't confirmed yet", JSON.stringify(a4b));

const kinds = await all(`SELECT kind, always_on, match_type, match_title FROM public.job_reminder_types WHERE kind LIKE 'dayof_crew%' ORDER BY kind`);
check("A5 both new titles are always-on job reminders (match_type job_update)",
  kinds.length === 2 && kinds.every((k) => k.always_on === true && k.match_type === "job_update") &&
    kinds.map((k) => k.match_title).join("|") === "Your crew job is tomorrow|Your crew comes tomorrow",
  JSON.stringify(kinds));
const defects = await all(`SELECT * FROM public.cron_defects`);
check("no cron defects logged", defects.length === 0, JSON.stringify(defects));

console.log(`\n${failures === 0 ? "ALL PASS" : `${failures} FAILED`}`);
process.exit(failures === 0 ? 0 : 1);

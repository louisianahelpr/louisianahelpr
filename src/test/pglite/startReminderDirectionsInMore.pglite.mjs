/**
 * PGlite proof for 20261207230000_start_reminder_directions_in_more (FTU-0516, fix queue 12-03 Q3-23): the 2-hour
 * reminder said "Tap for directions." while its link opens the job card, where Directions sits under More (owner
 * Q1561). It now says "Tap to open the job, then More, then Directions." Nothing else in the sweep changes.
 *
 * Base, read verbatim: the previous sweep_helpr_start_reminders (20261203192005) and mask_job_location
 * (20261031000945). The new migration is applied 3x (replay-safe).
 *
 *   node src/test/pglite/startReminderDirectionsInMore.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/startReminderDirectionsInMore.pglite.mjs  # RED: the [RED] checks fail
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261207230000_start_reminder_directions_in_more.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
let reds = 0;
let redFails = 0;
const check = (ok, name, red = false, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${red ? "[RED] " : ""}${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (red) reds++;
  if (!ok) {
    failures++;
    if (red) redFails++;
  }
};

/** The LAST `CREATE [OR REPLACE] FUNCTION public.<name>(` statement in one migration file, any dollar tag. */
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
  let m, last = null;
  while ((m = re.exec(t))) last = m.index;
  if (last === null) throw new Error(`no ${name} in ${file}`);
  const tag = /\bAS\s+(\$\w*\$)/g;
  tag.lastIndex = last;
  const a = tag.exec(t);
  const end = t.indexOf(a[1], a.index + a[0].length);
  return t.slice(last, end + a[1].length) + ";";
}

const U = (n) => `0f0f0f0f-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(1), OFFERED = U(2), BOOKED = U(3), CREW_OPEN = U(4), CREW_IN = U(5);
const STREET = "1 Main St, Delcambre, LA 70528";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid, helper_id uuid, title text, location text,
  date_needed date, start_time time, status text, is_group_job boolean DEFAULT false, parent_job_id uuid,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz,
  helper_confirmed_at timestamptz);
CREATE TABLE public.helpr_travel_estimates (job_id uuid, user_id uuid, minutes integer);
CREATE TABLE public.helpr_start_reminder_sends (job_id uuid, user_id uuid, kind text, merged boolean, sent_at timestamptz,
  PRIMARY KEY (job_id, user_id, kind));
CREATE TABLE public.notification_preferences (user_id uuid, remind_starting_soon boolean, remind_two_hours boolean);
CREATE TABLE public.notifications (user_id uuid, type text, title text, message text, link text, read boolean, job_id uuid);
CREATE TABLE public.defects (fn text, key text, err text);
CREATE FUNCTION public.job_posted_by_seed(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.log_cron_defect(f text, k text, e text, c jsonb) RETURNS void LANGUAGE sql AS
  \$f\$ INSERT INTO public.defects VALUES (f, k, e) \$f\$;
`);
await db.exec(fnFrom("20261031000945_guests_get_no_poster_id_or_street.sql", "mask_job_location"));
await db.exec(fnFrom("20261203192005_confirm_reminders_say_the_deadline.sql", "sweep_helpr_start_reminders"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;

try {
  // Every job starts 2026-12-01 at 2:00 PM Central (20:00 UTC); the sweep runs 110 minutes before: the 2-hour reminder.
  const job = async (cols) => (await q(`INSERT INTO public.jobs (customer_id, title, location, date_needed, start_time, ${Object.keys(cols).join(", ")})
      VALUES ('${POSTER}', 'Move a couch', ${cols.__noLoc ? "NULL" : `'${STREET}'`}, '2026-12-01', '14:00', ${Object.entries(cols).filter(([k]) => k !== "__noLoc").map(([, v]) => (v === null ? "NULL" : `'${v}'`)).join(", ")}) RETURNING id`.replace(", __noLoc", "")))[0].id;
  const jBooked = await job({ helper_id: BOOKED, status: "accepted", helper_confirmed_at: "2026-11-30T10:00:00Z", helper_dayof_confirmed_at: "2026-12-01T12:00:00Z" });
  const jNoPlace = await job({ __noLoc: true, helper_id: OFFERED, status: "accepted", helper_confirmed_at: "2026-11-30T10:00:00Z", helper_dayof_confirmed_at: "2026-12-01T12:00:00Z" });

  const sent = (await q(`SELECT public.sweep_helpr_start_reminders('2026-12-01T18:10:00Z') AS n`))[0].n;
  const msg = async (u, j) => (await q(`SELECT message FROM public.notifications WHERE user_id = '${u}' AND job_id = '${j}'`))[0]?.message ?? "";
  const defects = await q(`SELECT * FROM public.defects`);
  check(defects.length === 0, "the sweep ran without a defect", false, JSON.stringify(defects));
  check(sent === 2, "both Helprs still get the 2-hour reminder (never trimmed)", false, String(sent));

  const mBooked = await msg(BOOKED, jBooked);
  check(mBooked === `"Move a couch" starts at 2:00 PM at ${STREET}. Tap to open the job, then More, then Directions.`, "with a place: names the place and the real path to Directions", true, mBooked);
  const mNoPlace = await msg(OFFERED, jNoPlace);
  check(mNoPlace === `"Move a couch" starts at 2:00 PM. Tap to open the job, then More, then Directions.`, "no place: still the real path to Directions", true, mNoPlace);
  const all = (await q(`SELECT string_agg(message, ' | ') m FROM public.notifications`))[0]?.m ?? "";
  check(!/Tap for directions/.test(all), "no reminder promises directions on tap", true, all);

  const acl = (await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'sweep_helpr_start_reminders'`))[0]?.a ?? "";
  check(/service_role=X/.test(acl) && !/authenticated=|anon=/.test(acl), "sweep_helpr_start_reminders: service_role only", true, acl);
} catch (err) {
  check(false, `threw: ${err.message}`);
}
console.log(`\n${reds} RED checks, ${redFails} failed`);
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

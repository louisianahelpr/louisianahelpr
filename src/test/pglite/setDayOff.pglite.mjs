/**
 * JOB-251: set_day_off(p_date, p_off), the Schedule calendar's "I'm not available this day".
 *   node src/test/pglite/setDayOff.pglite.mjs                       (all PASS)
 *   NEW_MIGRATION=skip node src/test/pglite/setDayOff.pglite.mjs    (RED: the function does not exist)
 * PGLITE_DIR = a folder with node_modules/@electric-sql/pglite (default ~/.lh-pglite).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(DIR + f, "utf8");
const fn = (file, name) => {
  const sql = read(file);
  const at = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  const rest = sql.slice(at);
  const tag = /\bAS\s+(\$[a-z_]*\$)/i.exec(rest);
  const close = rest.indexOf(tag[1], tag.index + tag[0].length);
  return rest.slice(0, rest.indexOf(";", close + tag[1].length) + 1);
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.helper_availability (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), helper_id uuid NOT NULL, day_of_week integer,
  specific_date date, start_time time, end_time time, is_available boolean DEFAULT true, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  CHECK ((is_available IS NOT TRUE) OR start_time IS NULL OR end_time IS NULL OR start_time < end_time));
ALTER TABLE public.helper_availability ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.helper_availability FOR ALL TO authenticated USING (auth.uid() = helper_id) WITH CHECK (auth.uid() = helper_id);
CREATE POLICY seen ON public.helper_availability FOR SELECT TO authenticated USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.helper_availability TO authenticated;
`);
await db.exec(fn("20260913035028_save_weekly_availability_atomically.sql", "save_weekly_availability"));
await db.exec(fn("20261101063725_instant_book_floors.sql", "instant_book_helper_free_on"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(read("20261222070105_set_day_off.sql"));

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b";
let failed = 0;
const ok = (name, pass, got) => { if (!pass) failed++; console.log(`${pass ? "PASS" : "FAILED"} ${name}${pass ? "" : ` (got ${JSON.stringify(got)})`}`); };
const as = async (uid, sql, args = [], role = "authenticated") => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`);
  try { return { rows: (await db.query(sql, args)).rows }; } catch (e) { return { code: e.code, message: e.message }; } finally { await db.exec("RESET ROLE"); }
};
const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const day = (n) => one(`SELECT ((now() AT TIME ZONE 'America/Chicago')::date + $1::int)::text`, [n]);
const set = (uid, d, off, role) => as(uid, "SELECT public.set_day_off($1::date, $2::boolean) AS r", [d, off], role);
const rows = (uid, d) => one("SELECT count(*)::int FROM helper_availability WHERE helper_id = $1 AND specific_date = $2::date AND is_available = false", [uid, d]);
const free = (uid, d) => one("SELECT public.instant_book_helper_free_on($1, $2::date)", [uid, d]);

const soon = await day(3), today = await day(0), past = await day(-1);
const week = JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((d) => ({ day_of_week: d, is_available: true, start_time: "09:00", end_time: "17:00" })));
await as(A, "SELECT public.save_weekly_availability($1::jsonb)", [week]);
await as(B, "SELECT public.save_weekly_availability($1::jsonb)", [week]);
ok("before: free by weekly hours", (await free(A, soon)) === true);

const first = await set(A, soon, true);
ok("ON returns true", first.rows?.[0]?.r === true, first);
ok("ON writes one row", (await rows(A, soon)) === 1);
ok("the day is no longer free for instant book", (await free(A, soon)) === false);
await set(A, soon, true);
ok("ON twice is still one row", (await rows(A, soon)) === 1);
ok("another Helpr's day is untouched", (await rows(B, soon)) === 0 && (await free(B, soon)) === true);
await as(A, "SELECT public.save_weekly_availability($1::jsonb)", [week]);
ok("saving weekly hours keeps the day off", (await rows(A, soon)) === 1);
await set(B, soon, false);
ok("B clearing the same date leaves A's day off", (await rows(A, soon)) === 1);
const off = await set(A, soon, false);
ok("OFF returns false and removes it", off.rows?.[0]?.r === false && (await rows(A, soon)) === 0, off);
ok("weekly hours decide again", (await free(A, soon)) === true);
ok("the weekly rows are all still there", (await one("SELECT count(*)::int FROM helper_availability WHERE helper_id = $1 AND specific_date IS NULL", [A])) === 7);
ok("today is allowed", (await set(A, today, true)).rows?.[0]?.r === true);
ok("a past day is refused", (await set(A, past, true)).code === "22023");
ok("clearing a past day is allowed", (await set(A, past, false)).rows?.[0]?.r === false);
ok("no day is refused", (await set(A, null, true)).code === "22023");
ok("no choice is refused", (await set(A, soon, null)).code === "22023");
ok("no member is refused by the function", (await set(null, soon, true)).message === "Not signed in");
const anon = await set(null, soon, true, "anon");
ok("signed out has no EXECUTE", anon.code === "42501" && /permission denied for function/.test(anon.message), anon);
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);

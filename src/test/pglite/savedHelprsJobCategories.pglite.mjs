#!/usr/bin/env node
/**
 * PGlite proof for 20261207040425_saved_helprs_job_categories (fix queue 12-03, Q5-116, FTU-0633): get_my_saved_helpers
 * returns job_categories, the distinct categories of the caller's COMPLETED jobs with each saved Helpr, so Saved Helprs'
 * "Filter by skill" finds the Helpr you hired for lawn care even when their skills text says "mowing". Same rows, same
 * name rule, same block/ban/email filters and same grants as before.
 *
 *   node src/test/pglite/savedHelprsJobCategories.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/savedHelprsJobCategories.pglite.mjs # RED: the body before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261207040425_saved_helprs_job_categories.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the body before it (expect FAILs)`);

/** The newest CREATE FUNCTION statement for `name` in a migration before this one (any dollar-quote tag). */
function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1), MOWER = id(2), NEWBIE = id(3), OTHER = id(4), BLOCKED = id(5);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.job_category AS ENUM ('lawn_care', 'moving', 'cleaning', 'pet_care');
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, avatar_url text, bio text, parish text, skills text,
  hourly_rate numeric, email_verified boolean DEFAULT true, ban_status text, available_until timestamptz);
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid, helper_id uuid, category public.job_category,
  status public.job_status, poster_completed_at timestamptz, helper_completed_at timestamptz, updated_at timestamptz DEFAULT now());
CREATE TABLE public.favorite_helpers (customer_id uuid, helper_id uuid, created_at timestamptz DEFAULT now(), private_note text);
CREATE FUNCTION public.display_name_for_viewer(p_full_name text, p_owner_id uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT split_part(p_full_name, ' ', 1) $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT b = '${BLOCKED}'::uuid $$;
GRANT USAGE ON SCHEMA public TO authenticated, anon;
INSERT INTO public.profiles (user_id, full_name, skills) VALUES
  ('${MOWER}', 'Mo Guidry', 'mowing, edging'), ('${NEWBIE}', 'Nell Broussard', 'cleaning'), ('${BLOCKED}', 'Bo Hebert', 'lawn care');
INSERT INTO public.favorite_helpers (customer_id, helper_id, created_at) VALUES
  ('${ME}', '${MOWER}', now() - interval '2 days'), ('${ME}', '${NEWBIE}', now() - interval '1 day'), ('${ME}', '${BLOCKED}', now());
INSERT INTO public.jobs (customer_id, helper_id, category, status) VALUES
  ('${ME}', '${MOWER}', 'lawn_care', 'completed'), ('${ME}', '${MOWER}', 'lawn_care', 'completed'),
  ('${ME}', '${MOWER}', 'moving', 'completed'), ('${ME}', '${MOWER}', 'pet_care', 'cancelled'),
  ('${OTHER}', '${MOWER}', 'cleaning', 'completed'), ('${ME}', '${NEWBIE}', 'cleaning', 'in_progress');
`);
if (MODE) await db.exec(bodyBefore("get_my_saved_helpers"));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`); };
const rows = async () => (await db.query(`SELECT * FROM public.get_my_saved_helpers()`)).rows;

await as(ME);
const mine = await rows();
const mo = mine.find((r) => r.helper_id === MOWER) ?? {};
const nell = mine.find((r) => r.helper_id === NEWBIE) ?? {};
check("the same rows: both saved Helprs, the blocked one left out, newest saved first", mine.length === 2 && mine[0].helper_id === NEWBIE && mine[1].helper_id === MOWER, mine.map((r) => r.helper_id).join(","));
check("the name rule and counts are unchanged", mo.full_name === "Mo" && mo.completed_jobs_together === 3, `${mo.full_name} ${mo.completed_jobs_together}`);
check("job_categories: the distinct kinds of completed job together, sorted", JSON.stringify(mo.job_categories) === JSON.stringify(["lawn_care", "moving"]), JSON.stringify(mo.job_categories));
check("a cancelled job and another poster's job do not count", !(mo.job_categories ?? []).includes("pet_care") && !(mo.job_categories ?? []).includes("cleaning"));
check("no completed job yet is an empty list, not null", Array.isArray(nell.job_categories) && nell.job_categories.length === 0, JSON.stringify(nell.job_categories));
await as(OTHER);
check("another member sees none of mine", (await rows()).length === 0);
let anonRefused = false;
try { await as(null, "anon"); await rows(); } catch (e) { anonRefused = /permission denied/.test(e.message); }
check("anon may not run it", anonRefused);

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

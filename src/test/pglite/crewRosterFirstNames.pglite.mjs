#!/usr/bin/env node
/**
 * PGlite proof for 20261221211103_crew_roster_first_names.sql (FTU-0540): an accepted crew member reads the first name
 * and photo of the members who accepted, and nothing else; someone offered a spot, an outsider and no account read
 * nothing; a blocked or banned teammate keeps their place without a name.
 *
 *   node src/test/pglite/crewRosterFirstNames.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/crewRosterFirstNames.pglite.mjs # RED: the function does not exist
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261221211103_crew_roster_first_names.sql");
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the state before it (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
function cutFn(file, start) {
  const sql = read(file);
  const st = sql.lastIndexOf(start);
  if (st < 0) throw new Error(`${start} not in ${file}`);
  const tag = sql.slice(st).match(/AS\s+(\$[A-Za-z_]*\$)/)[1];
  const bodyStart = sql.indexOf(tag, st) + tag.length;
  return sql.slice(st, sql.indexOf(tag, bodyStart) + tag.length) + ";";
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, is_group_job boolean, status text);
CREATE TABLE public.group_job_helpers (id uuid DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text DEFAULT 'accepted',
  helper_confirmed_at timestamptz, joined_at timestamptz DEFAULT now(), share_cents int DEFAULT 5000);
CREATE TABLE public.profiles (user_id uuid, full_name text, avatar_url text, phone text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
`);
await db.exec(cutFn("20261121233442_member_display_name_skips_suffixes.sql", "CREATE OR REPLACE FUNCTION public.member_display_name("));
await db.exec(cutFn("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "CREATE OR REPLACE FUNCTION public.declutter_names_hidden("));

let applied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", applied === 3, `applied ${applied}`);

async function as(role, sub, job) {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
  try { return (await db.query(`SELECT * FROM public.get_crew_roster('${job}')`)).rows; }
  catch (e) { return `refused: ${e.message}`; }
  finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);"); }
}
const id = (p, n) => `${p}0000000-0000-4000-8000-00000000000${n}`;
const [ANA, BO, CY, NEWBIE, OUT] = [1, 2, 3, 4, 5].map((n) => id("a", n));
const JOB = id("b", 1), GONE = id("b", 2);
await db.exec(`INSERT INTO public.jobs VALUES ('${JOB}', true, 'accepted'), ('${GONE}', true, 'cancelled');
INSERT INTO public.profiles (user_id, full_name, avatar_url, phone) VALUES ('${ANA}', 'Ana Smith', 'a.jpg', '337-555-0100'),
  ('${BO}', 'Bo Jones', 'b.jpg', '337-555-0101'), ('${CY}', 'Cy Doe', 'c.jpg', '337-555-0102'), ('${NEWBIE}', 'Newt Roe', 'n.jpg', '337-555-0103');
INSERT INTO public.group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES
  ('${JOB}', '${ANA}', now()), ('${JOB}', '${BO}', now()), ('${JOB}', '${CY}', now()), ('${JOB}', '${NEWBIE}', NULL), ('${JOB}', NULL, now()),
  ('${GONE}', '${ANA}', now()), ('${GONE}', '${BO}', now());`);

const names = (r) => (Array.isArray(r) ? r.map((m) => `${m.is_me ? "me:" : ""}${m.first_name}/${m.avatar_url}`).sort().join(" ") : r);
const got = await as("authenticated", ANA, JOB);
check("a member reads everyone who accepted, themselves first", names(got) === "Bo/b.jpg Cy/c.jpg me:Ana/a.jpg" && got[0].is_me, names(got));
check("only is_me, first name and photo come back", Array.isArray(got) && got.length > 0 && Object.keys(got[0]).sort().join() === "avatar_url,first_name,is_me");
check("no last name, phone or pay", Array.isArray(got) && got.length > 0 && !/Jones|Doe|555|5000/.test(JSON.stringify(got)));
const none = (r) => Array.isArray(r) && r.length === 0;
check("someone who has not accepted their spot reads nothing", none(await as("authenticated", NEWBIE, JOB)));
check("someone not on the crew reads nothing", none(await as("authenticated", OUT, JOB)));
check("a cancelled job gives nothing", none(await as("authenticated", ANA, GONE)));
check("no account is refused", /permission denied/.test(String(await as("anon", "", JOB))));
await db.exec(`INSERT INTO public.user_blocks VALUES ('${BO}', '${ANA}'); UPDATE public.profiles SET ban_status = 'banned' WHERE user_id = '${CY}';`);
const hid = await as("authenticated", ANA, JOB);
check("a blocked or banned teammate keeps the place without a name or photo", names(hid) === "me:Ana/a.jpg null/null null/null", names(hid));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

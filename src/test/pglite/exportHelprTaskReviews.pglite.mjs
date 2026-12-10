#!/usr/bin/env node
/**
 * PGlite proof for 20261210170000_export_my_data_helpr_task_reviews.sql (fix queue 1203, Q4-11 review: DEC-207's
 * privacy follow-up). Download My Data carries delivery Helpr reviews: the buyer gets every review they wrote, whole;
 * the Helpr gets the reviews about them only once public (the task confirmed 14+ days ago), without the writer's id;
 * a stranger gets an empty section.
 *
 *   node src/test/pglite/exportHelprTaskReviews.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/exportHelprTaskReviews.pglite.mjs  # RED: 20261209061600's body has no section
 *
 * Only the export_my_data statements (DROP / CREATE / REVOKE / GRANT) are applied. Every table export_my_data reads
 * is stubbed with the columns it reads (the exportShopProblemSide.pglite.mjs method); helpr_task_reviews then gets
 * its stars and comment columns, and the few helper functions the body calls answer false / today.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
const FILE = skip ? "20261209061600_export_my_data_shop_side.sql" : "20261210170000_export_my_data_helpr_task_reviews.sql";
const SQL = readFileSync(process.env.MIGRATION_PATH ?? DIR + FILE, "utf8");

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0e-0207-4000-9000-${String(n).padStart(12, "0")}`;
const [BUYER, HELPR, STRANGER] = [1, 2, 3].map(U);
const [T_OLD, T_NEW, T_OPEN] = [11, 12, 13].map(U);
const [R_OLD, R_NEW, R_OPEN] = [21, 22, 23].map(U);

/** The export_my_data statements of the migration: the no-arg DROP, the (uuid) CREATE (any dollar tag), its REVOKE/GRANT. */
function exportStatements(sql) {
  const out = [];
  const drop = /^DROP FUNCTION IF EXISTS public\.export_my_data\(\);$/m.exec(sql);
  if (drop) out.push(drop[0]);
  const s = sql.lastIndexOf("CREATE OR REPLACE FUNCTION public.export_my_data(p_user_id uuid)");
  if (s < 0) throw new Error("export_my_data(uuid) not found");
  const tag = sql.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = sql.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  out.push(sql.slice(s, sql.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";");
  for (const m of sql.matchAll(/^(?:REVOKE|GRANT) [^\n]*public\.export_my_data\(uuid\)[^\n]*;$/gm)) out.push(m[0]);
  return out.join("\n");
}

const db = await PGlite.create();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now());
`);
for (let i = 0; i < 3; i++) {
  try { await db.exec(exportStatements(SQL)); check(true, `${FILE}'s export_my_data applies (run ${i + 1} of 3)`); }
  catch (e) { check(false, `${FILE}'s export_my_data applies (run ${i + 1} of 3)`, e.message); }
}
const priv = (await db.query(`SELECT has_function_privilege('anon', 'public.export_my_data(uuid)', 'EXECUTE') AS a,
  has_function_privilege('authenticated', 'public.export_my_data(uuid)', 'EXECUTE') AS b,
  has_function_privilege('service_role', 'public.export_my_data(uuid)', 'EXECUTE') AS c`)).rows[0];
check(!priv.a && !priv.b && priv.c, "export_my_data stays service_role only", JSON.stringify(priv));

// Stub every other table the body reads, with the columns it reads.
const def = (await db.query(`SELECT pg_get_functiondef('public.export_my_data(uuid)'::regprocedure) AS d`)).rows[0].d;
const body = def.slice(def.indexOf("BEGIN"));
const tables = new Map();
for (const chunk of body.split(/;\s*\n/)) {
  const alias = new Map();
  for (const m of chunk.matchAll(/\b(?:FROM|JOIN)\s+(public|auth|storage)\.(\w+)\s+(?:AS\s+)?(\w+)/gi)) {
    const t = `${m[1]}.${m[2]}`;
    if (!tables.has(t)) tables.set(t, new Set());
    if (!alias.has(m[3])) alias.set(m[3], new Set());
    alias.get(m[3]).add(t);
  }
  for (const m of chunk.matchAll(/\b([a-z]\w*)\.([a-z_]\w*)\b/g)) for (const t of alias.get(m[1]) ?? []) tables.get(t).add(m[2]);
}
const BOOL = new Set([...body.matchAll(/coalesce\(\w+\.(\w+),\s*(?:true|false)\)|\w+\.(\w+) IS (?:NOT )?(?:TRUE|FALSE)\b/gi)].map((m) => m[1] ?? m[2]));
const TEXT_COLS = new Set([...body.matchAll(/\w+\.(\w+)\s*(?:=|<>|IN)\s*\(?'[a-z_]+'/g)].map((m) => m[1]));
const typeOf = (c) =>
  TEXT_COLS.has(c) ? "text"
  : BOOL.has(c) ? "boolean"
  : c === "id" || c.endsWith("_id") || c.endsWith("_by") ? "uuid"
  : c.endsWith("_at") || c === "slot_start" || c === "slot_end" ? "timestamptz"
  : c.endsWith("_on") || c === "pickup_day" ? "date"
  : c.startsWith("is_") ? "boolean"
  : c.endsWith("_cents") || c === "rating" || c === "slot_no" ? "integer"
  : c === "weekdays" ? "smallint[]"
  : "text";
const stubs = [];
for (const [t, cols] of tables) {
  cols.delete("id");
  const colSql = ["id uuid PRIMARY KEY DEFAULT gen_random_uuid()", ...[...cols].map((c) => `${c} ${typeOf(c)}`)];
  stubs.push(`CREATE TABLE IF NOT EXISTS ${t} (${colSql.join(", ")});`);
}
await db.exec(stubs.join("\n"));
await db.exec(`
  ALTER TABLE public.declutter_manager_grants ALTER COLUMN ended_by TYPE uuid USING NULL;
  -- The skip run (no section) stubs neither table's columns: give them the shape the rows below need.
  CREATE TABLE IF NOT EXISTS public.helpr_tasks (id uuid PRIMARY KEY);
  ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS status text, ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
  CREATE TABLE IF NOT EXISTS public.helpr_task_reviews (id uuid PRIMARY KEY, task_id uuid, reviewer_id uuid, reviewee_id uuid,
    created_at timestamptz);
  ALTER TABLE public.helpr_task_reviews ADD COLUMN IF NOT EXISTS stars smallint, ADD COLUMN IF NOT EXISTS comment text,
    ADD COLUMN IF NOT EXISTS removed_at timestamptz;
  CREATE OR REPLACE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.user_may_see_job_address(j uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
  INSERT INTO auth.users (id, email) VALUES ('${BUYER}', 'buyer@example.com'), ('${HELPR}', 'helpr@example.com'), ('${STRANGER}', 'x@example.com');
  INSERT INTO public.helpr_tasks (id, status, confirmed_at) VALUES
    ('${T_OLD}', 'confirmed', now() - interval '20 days'),
    ('${T_NEW}', 'confirmed', now() - interval '2 days'),
    ('${T_OPEN}', 'delivered', NULL);
  INSERT INTO public.helpr_task_reviews (id, task_id, reviewer_id, reviewee_id, stars, comment, created_at) VALUES
    ('${R_OLD}', '${T_OLD}', '${BUYER}', '${HELPR}', 5, 'Careful with the dresser', now() - interval '19 days'),
    ('${R_NEW}', '${T_NEW}', '${BUYER}', '${HELPR}', 2, 'Late and rude', now() - interval '1 day'),
    ('${R_OPEN}', '${T_OPEN}', '${BUYER}', '${HELPR}', 3, NULL, now());
`);
const exportOf = async (uid) => {
  try { return (await db.query(`SELECT public.export_my_data('${uid}') AS j`)).rows[0].j; } catch (e) { check(false, `export_my_data runs for ${uid}`, e.message); return null; }
};
const buyer = await exportOf(BUYER), helpr = await exportOf(HELPR), stranger = await exportOf(STRANGER);
const mine = buyer?.helpr_task_reviews;
check(Array.isArray(mine) && mine.length === 3 && mine.every((r) => r.reviewer_id === BUYER && r.reviewee_id === HELPR),
  "the buyer gets every review they wrote, with their own id", JSON.stringify(mine));
check(mine?.some((r) => r.id === R_NEW && r.stars === 2 && r.comment === "Late and rude"), "  whole: the stars and the words", JSON.stringify(mine));
const about = helpr?.helpr_task_reviews;
check(Array.isArray(about) && about.length === 1 && about[0].id === R_OLD && about[0].stars === 5,
  "the Helpr gets only the review that is public (its delivery confirmed 14+ days ago)", JSON.stringify(about));
check(Array.isArray(about) && about.every((r) => !("reviewer_id" in r)), "  without the writer's id", JSON.stringify(about));
check(!JSON.stringify(helpr ?? {}).includes("Late and rude"), "  a review still in its blind 14 days is in no part of the Helpr's export", "");
check(JSON.stringify(stranger?.helpr_task_reviews) === "[]", "a stranger gets an empty section", JSON.stringify(stranger?.helpr_task_reviews));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

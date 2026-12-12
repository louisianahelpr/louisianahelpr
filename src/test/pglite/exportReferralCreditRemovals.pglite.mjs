#!/usr/bin/env node
/**
 * PGlite proof for 20261212132303_export_my_data_referral_credit_removals.sql (FTUD-194 privacy follow-up).
 * Download My Data carries the member's removed referral credits (referral_credit_removals, 20261211235100): the
 * member gets each of their own rows, whole (reason, amount, removed_at, the friend's id as referral_credits has it);
 * the friend and a stranger get an empty section.
 *
 *   node src/test/pglite/exportReferralCreditRemovals.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/exportReferralCreditRemovals.pglite.mjs  # RED: 20261211020100's body has no section
 *
 * Only the export_my_data statements (DROP / CREATE / REVOKE / GRANT) are applied. Every table export_my_data reads
 * is stubbed with the columns it reads (the exportHelprTaskReviews.pglite.mjs method); referral_credit_removals gets
 * its real shape.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
const FILE = skip ? "20261211020100_export_my_data_helpr_task_reviews.sql" : "20261212132303_export_my_data_referral_credit_removals.sql";
const SQL = readFileSync(process.env.MIGRATION_PATH ?? DIR + FILE, "utf8");

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0e-0194-4000-9000-${String(n).padStart(12, "0")}`;
const [MEMBER, FRIEND, STRANGER] = [1, 2, 3].map(U);
const [X1, X2, X3] = [21, 22, 23].map(U);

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
  CREATE TABLE IF NOT EXISTS public.helpr_tasks (id uuid PRIMARY KEY);
  ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS status text, ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
  -- The real shape (20261211235100); the skip run (no section) stubs none of its columns.
  DROP TABLE IF EXISTS public.referral_credit_removals;
  CREATE TABLE public.referral_credit_removals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
    friend_id uuid, amount numeric NOT NULL DEFAULT 5, reason text NOT NULL, removed_at timestamptz NOT NULL DEFAULT now());
  CREATE OR REPLACE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.user_may_see_job_address(j uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
  INSERT INTO auth.users (id, email) VALUES ('${MEMBER}', 'member@example.com'), ('${FRIEND}', 'friend@example.com'), ('${STRANGER}', 'x@example.com');
  INSERT INTO public.referral_credit_removals (id, user_id, friend_id, amount, reason, removed_at) VALUES
    ('${X1}', '${MEMBER}', '${FRIEND}', 5, 'order_refunded', now() - interval '3 days'),
    ('${X2}', '${MEMBER}', NULL, 5, 'friend_left', now() - interval '1 day'),
    ('${X3}', '${STRANGER}', '${FRIEND}', 5, 'order_refunded', now());
`);
const exportOf = async (uid) => {
  try { return (await db.query(`SELECT public.export_my_data('${uid}') AS j`)).rows[0].j; } catch (e) { check(false, `export_my_data runs for ${uid}`, e.message); return null; }
};
const member = await exportOf(MEMBER), friend = await exportOf(FRIEND), stranger = await exportOf(STRANGER);
const mine = member?.referral_credit_removals;
check(Array.isArray(mine) && mine.length === 2 && mine.every((r) => r.user_id === MEMBER),
  "the member gets each of their own removed credits", JSON.stringify(mine));
check(Array.isArray(mine) && mine[0]?.id === X1 && mine[1]?.id === X2, "  oldest first", JSON.stringify(mine));
check(mine?.some((r) => r.id === X1 && r.reason === "order_refunded" && Number(r.amount) === 5 && r.friend_id === FRIEND && r.removed_at),
  "  whole: reason, amount, when, and the friend's id", JSON.stringify(mine));
check(JSON.stringify(friend?.referral_credit_removals) === "[]", "the friend gets an empty section (the rows are not theirs)", JSON.stringify(friend?.referral_credit_removals));
check(Array.isArray(stranger?.referral_credit_removals) && stranger.referral_credit_removals.length === 1 && stranger.referral_credit_removals[0].id === X3,
  "another member gets only their own row", JSON.stringify(stranger?.referral_credit_removals));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

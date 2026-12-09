#!/usr/bin/env node
/**
 * PGlite proof for 20261209061600_export_my_data_shop_side.sql (fix queue 1203, Q1-25 review: SHO-255).
 * Download My Data never hands the BUYER the shop's side of a problem report (its words and photo path: the dialog
 * promises "Only Louisiana Helpr sees this, not the buyer."); the shop gets its own side back in
 * shop_handover_problem_sides; the buyer still gets their own problem note; a stranger gets nothing.
 *
 *   node src/test/pglite/exportShopProblemSide.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/exportShopProblemSide.pglite.mjs  # RED: 20261130033223's body leaks the side
 *
 * Only the export_my_data statements (DROP / CREATE / REVOKE / GRANT) are applied; the columns come from
 * 20261209061500 (its own proof: shopsProblemSideWithdraw.pglite.mjs). shop_orders and shop_handovers are built with
 * the real shape the body reads; every other table export_my_data reads is stubbed with the columns it reads (the
 * appInstalls.pglite.mjs method), and the few helper functions it calls answer false / today.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
const FILE = skip ? "20261130033223_export_my_data_one_pass.sql" : "20261209061600_export_my_data_shop_side.sql";
const SQL = readFileSync(process.env.MIGRATION_PATH ?? DIR + FILE, "utf8");

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0e-0255-4000-9000-${String(n).padStart(12, "0")}`;
const [SELLER, BUYER, STRANGER] = [1, 2, 3].map(U);
const [O_SIDE, O_NOSIDE] = [11, 12].map(U);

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
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text DEFAULT 'accepted',
  handed_over_at timestamptz, is_digital boolean NOT NULL DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text, problem_photo_path text,
  ready_at timestamptz, confirmed_at timestamptz, confirmed_how text,
  shop_side_note text, shop_side_photo_path text, shop_side_at timestamptz, problem_withdrawn_at timestamptz);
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
  CREATE OR REPLACE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.user_may_see_job_address(j uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
  INSERT INTO auth.users (id, email) VALUES ('${SELLER}', 'shop@example.com'), ('${BUYER}', 'buyer@example.com'), ('${STRANGER}', 'x@example.com');
  INSERT INTO public.shop_orders (id, buyer_id, seller_id) VALUES ('${O_SIDE}', '${BUYER}', '${SELLER}'), ('${O_NOSIDE}', '${BUYER}', '${SELLER}');
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, shop_side_note, shop_side_photo_path, shop_side_at)
    VALUES ('${O_SIDE}', now() - interval '1 day', 'It came broken', 'It left here whole, packed in bubble wrap', '${SELLER}/${O_SIDE}/side/a.jpg', now()),
           ('${O_NOSIDE}', now() - interval '1 day', 'Wrong color', NULL, NULL, NULL);
`);
const exportOf = async (uid) => {
  try { return (await db.query(`SELECT public.export_my_data('${uid}') AS j`)).rows[0].j; } catch (e) { check(false, `export_my_data runs for ${uid}`, e.message); return null; }
};
const buyer = await exportOf(BUYER), seller = await exportOf(SELLER), stranger = await exportOf(STRANGER);
const leak = (doc) => /bubble wrap|\/side\/a\.jpg|shop_side_note|shop_side_photo_path/.test(JSON.stringify(doc ?? {}));
check(Array.isArray(buyer?.shop_handovers) && buyer.shop_handovers.length === 2, "the buyer still gets both orders' handover steps", JSON.stringify(buyer?.shop_handovers));
check(buyer && !leak(buyer), "the buyer's whole export holds no shop_side_note or shop_side_photo_path (nor their text)",
  JSON.stringify(buyer?.shop_handovers));
check(buyer?.shop_handover_problem_notes?.length === 2 && buyer.shop_handover_problem_notes.some((r) => r.problem_note === "It came broken"),
  "  the buyer still gets their own problem notes", JSON.stringify(buyer?.shop_handover_problem_notes));
check(JSON.stringify(buyer?.shop_handover_problem_sides) === "[]", "  the buyer's shop_handover_problem_sides is empty", JSON.stringify(buyer?.shop_handover_problem_sides));
const sides = seller?.shop_handover_problem_sides;
check(Array.isArray(sides) && sides.length === 1 && sides[0].order_id === O_SIDE && sides[0].shop_side_note === "It left here whole, packed in bubble wrap"
  && sides[0].shop_side_photo_path === `${SELLER}/${O_SIDE}/side/a.jpg` && !!sides[0].shop_side_at,
  "the shop gets its own side back (words, photo path, time), only for the order it answered", JSON.stringify(sides));
check(!JSON.stringify(seller?.shop_handovers ?? []).includes("shop_side_note"), "  the shop's handover steps section carries no side columns either", JSON.stringify(seller?.shop_handovers));
check(JSON.stringify(seller?.shop_handover_problem_notes) === "[]", "  the shop does not get the buyer's problem note", JSON.stringify(seller?.shop_handover_problem_notes));
check(["shop_handovers", "shop_handover_problem_notes", "shop_handover_problem_sides"].every((k) => JSON.stringify(stranger?.[k]) === "[]"),
  "a stranger gets empty sections", JSON.stringify(stranger && { a: stranger.shop_handovers, b: stranger.shop_handover_problem_sides }));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

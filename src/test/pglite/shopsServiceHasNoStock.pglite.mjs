#!/usr/bin/env node
/**
 * PGlite proof for 20261203154500_shops_service_has_no_stock.sql (SHO-108, fix queue 12-03 Q1-02).
 *
 *   node src/test/pglite/shopsServiceHasNoStock.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsServiceHasNoStock.pglite.mjs  # RED: the old bodies
 *
 * The OLD bodies come verbatim from their newest CREATE before this migration (cutFn), so NEW_MIGRATION=skip runs
 * exactly what prod runs today. The gates they call are stubs.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261203154500_shops_service_has_no_stock.sql"), "utf8");

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [OWNER, SVC, SVC_OPTS, MADE] = [11, 21, 22, 23].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT auth.uid() $$;
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text NOT NULL);
INSERT INTO public.shop_item_subtypes VALUES ('candles', 'made'), ('lawn_care', 'service'), ('digital', 'digital');
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, owner_id uuid, kind text NOT NULL, status text NOT NULL DEFAULT 'live',
  stock_count integer, lead_time_days integer NOT NULL DEFAULT 0, option_names text[] NOT NULL DEFAULT '{}', updated_at timestamptz);
CREATE FUNCTION public.shops_lock_own_item(p_item_id uuid, p_uid uuid) RETURNS public.shop_items LANGUAGE sql AS
  $$ SELECT * FROM public.shop_items WHERE id = p_item_id AND owner_id = p_uid FOR UPDATE $$;
`;

const OLD = [
  cutFn("20261108182917_shops_digital_downloads.sql", "shops_check_item_fields"),
  cutFn("20261017061157_shops_items.sql", "shops_set_item_stock"),
].join("\n");

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); }
};

const db = new PGlite();
await db.exec(SCHEMA);
await db.exec(OLD);
// Prod-shaped rows from before the migration: a service that kept a hidden count, one with option lists, a made item.
await db.exec(`
INSERT INTO public.shop_items (id, owner_id, kind, stock_count, option_names) VALUES
  ('${SVC}', '${OWNER}', 'service', 5, '{}'), ('${SVC_OPTS}', '${OWNER}', 'service', 3, '{Size}'), ('${MADE}', '${OWNER}', 'made', 4, '{}');
`);
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
}

const as = async (uid, sql) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e }; } finally {
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  }
};
const svc = async (sql) => (await db.query(sql)).rows;
const rows = Object.fromEntries((await svc(`SELECT id, stock_count FROM public.shop_items`)).map((r) => [r.id, r.stock_count]));
ok(rows[SVC] === null, "the clean-up drops a service's hidden count");
ok(rows[SVC_OPTS] === 3, "a service with option lists keeps its rolled-up count");
const check = (kind, subtype, stock) =>
  as(OWNER, `SELECT public.shops_check_item_fields('${kind}', '${subtype}', 'Yard work', '', 2000, 1, ${stock})`);

const svcStock = await check("service", "lawn_care", 5);
ok(svcStock.error && /service_no_stock/.test(svcStock.error.message), "a service saved with a stock count is refused (service_no_stock)");
ok(!(await check("service", "lawn_care", "NULL")).error, "a service with no stock count still saves");
ok(!(await check("made", "candles", 5)).error, "a made item still saves its stock count");

const setSvc = await as(OWNER, `SELECT public.shops_set_item_stock('${SVC}', 5, 1)`);
ok(setSvc.error && /service_no_stock/.test(setSvc.error.message), "Save stock on a service with a count is refused");
const setSvcNull = await as(OWNER, `SELECT public.shops_set_item_stock('${SVC}', NULL, 2)`);
ok(!setSvcNull.error, "a service's notice time still saves (no count)");
const setMade = await as(OWNER, `SELECT public.shops_set_item_stock('${MADE}', 7, 1) AS n`);
ok(setMade.rows?.[0]?.n === 7, "a made item's stock still saves");


console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);

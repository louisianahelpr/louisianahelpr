#!/usr/bin/env node
/**
 * PGlite proof for 20261207114242_shops_helpr_cant_finish_opens_shop_problem (fix queue 12-03, packet Q1-24, SHO-252).
 *
 *   node src/test/pglite/shopsHelprCantFinish.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHelprCantFinish.pglite.mjs # RED: the body before it
 *
 * SHO-252: a Helpr's "I can't deliver this" on a Shops delivery read declutter_orders for the shop order id (no row),
 *   so 'damaged' / 'other' failed outright and every other reason sent its notices to nobody and started a
 *   Declutter-only clock. Now, for EVERY reason on a shop_delivery task:
 *   - the call answers with_admin and opens the problem on the order's shop_handovers row (problem_at, a note that
 *     says what the Helpr reported), so the real helpr_task_source_held is true and the payout waits for an admin;
 *   - the task gets no stuck_stage (no Declutter clock, no sweep step) and the Helpr gets no strike here;
 *   - the buyer is told with a /shops/orders link, the shop with /shops/dashboard, every admin with /admin;
 *   - a second report answers problem_open; a test party reaches no admin;
 *   - the Declutter path is unchanged (a Declutter task's wrong_address still answers waiting_fix).
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). The "before" body of
 * helpr_task_cant_finish is cut from its newest definition before this migration (20261203193644).
 * helpr_task_source_held is the REAL newest body (20261106194913). Stubbed and said so: is_caller_banned (false),
 * helpr_task_lock (the row), declutter_order_items_named ('Oak chair'), helpr_task_log (no-op),
 * helpr_task_give_job_strike (writes a row to strikes so a strike can be counted), is_test_subject (a fixed member),
 * declutter_notify (writes a row to notices so the body and link can be read).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261207114242_shops_helpr_cant_finish_opens_shop_problem.sql");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function cut(file, name) {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const HELPR = "a0000000-0000-4000-8000-000000000001";
const BUYER = "a0000000-0000-4000-8000-000000000002";
const SELLER = "a0000000-0000-4000-8000-000000000003";
const ADMIN = "a0000000-0000-4000-8000-000000000004";
const TESTER = "a0000000-0000-4000-8000-000000000005";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text DEFAULT 'declutter_delivery', source_id uuid, status text,
  helpr_id uuid, title text DEFAULT 'Blue lamp', is_seed boolean DEFAULT false, updated_at timestamptz,
  stuck_at timestamptz, stuck_stage text, stuck_reason text, stuck_note text, stuck_fault text, stuck_fix_by timestamptz,
  stuck_return_by timestamptz, seller_no_show_reported_at timestamptz, seller_no_show_answered_at timestamptz,
  seller_no_show_settled_at timestamptz);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.declutter_orders(id),
  reporter_id uuid, reporter_side text, reason text, note text, photo_paths text[], status text DEFAULT 'open');
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY REFERENCES public.shop_orders(id), problem_at timestamptz,
  problem_note text CHECK (problem_note IS NULL OR char_length(problem_note) <= 500), is_seed boolean NOT NULL DEFAULT false,
  CONSTRAINT shop_handovers_problem CHECK ((problem_at IS NULL) = (problem_note IS NULL)));
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.notices (user_id uuid, kind text, title text, body text, link text);
CREATE TABLE public.strikes (user_id uuid, kind text);

CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.helpr_task_lock(p uuid) RETURNS public.helpr_tasks LANGUAGE sql AS $$ SELECT * FROM public.helpr_tasks WHERE id = p $$;
CREATE FUNCTION public.declutter_order_items_named(o uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Oak chair'::text $$;
CREATE FUNCTION public.helpr_task_log(t uuid, k text, a uuid, d text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_give_job_strike(u uuid, ty text, t uuid, d text) RETURNS jsonb LANGUAGE sql
  AS $$ INSERT INTO public.strikes VALUES (u, ty); SELECT '{}'::jsonb $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, ti text, b text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notices SELECT u, k, ti, b, l WHERE u IS NOT NULL $$;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
`);

const BEFORE = cut("20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql", "helpr_task_cant_finish");
await db.exec(cut("20261106194913_shops_helpr_delivery.sql", "helpr_task_source_held"));
await db.exec("SET check_function_bodies = off;");
if (skip) {
  await db.exec(BEFORE);
} else {
  for (let i = 0; i < 3; i++) await db.exec(NEW); // replay-safe
}
await db.exec("RESET check_function_bodies;");

const as = async (uid) => {
  await db.exec("RESET ROLE;");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid ?? ""]);
  await db.exec("SET ROLE authenticated;");
};
const tryQ = async (sql, params) => {
  try {
    return { rows: (await db.query(sql, params)).rows };
  } catch (e) {
    return { err: e.message };
  }
};
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

// SHO-252: one Shops delivery per reason.
const REASONS = ["wrong_address", "cant_get_in", "nobody_there", "wont_fit", "cant_finish", "damaged", "other"];
let n = 0;
for (const reason of REASONS) {
  n++;
  const task = `c0000000-0000-4000-8000-00000000000${n}`;
  const order = `d0000000-0000-4000-8000-00000000000${n}`;
  await db.exec("RESET ROLE;");
  await db.query("INSERT INTO public.shop_orders (id, buyer_id, seller_id) VALUES ($1, $2, $3)", [order, BUYER, SELLER]);
  await db.query("INSERT INTO public.helpr_tasks (id, source_kind, source_id, status, helpr_id) VALUES ($1, 'shop_delivery', $2, 'picked_up', $3)", [task, order, HELPR]);
  await db.exec("DELETE FROM public.notices; DELETE FROM public.strikes;");
  await as(HELPR);
  const note = reason === "damaged" || reason === "other" ? "The box got crushed in the rain" : null;
  const r = await tryQ("SELECT public.helpr_task_cant_finish($1, $2, $3) AS r", [task, reason, note]);
  await db.exec("RESET ROLE;");
  const h = await one("SELECT problem_at, problem_note FROM public.shop_handovers WHERE order_id = $1", [order]);
  const tk = await one("SELECT stuck_stage, stuck_reason FROM public.helpr_tasks WHERE id = $1", [task]);
  const held = (await one("SELECT public.helpr_task_source_held('shop_delivery', $1) AS h", [order])).h;
  const buyer = await one("SELECT body, link FROM public.notices WHERE user_id = $1", [BUYER]);
  const shop = await one("SELECT body, link FROM public.notices WHERE user_id = $1", [SELLER]);
  const admin = await one("SELECT link FROM public.notices WHERE user_id = $1", [ADMIN]);
  const strikes = (await one("SELECT count(*)::int AS c FROM public.strikes")).c;
  check(`SHO-252 ${reason}: the call answers with_admin`, r.rows?.[0]?.r?.result === "with_admin", r.err ?? JSON.stringify(r.rows?.[0]?.r));
  check(`SHO-252 ${reason}: the problem opens on the order's handover row`, !!h?.problem_at && /^The Helpr can't finish the delivery: /.test(h?.problem_note ?? ""), JSON.stringify(h));
  if (note) check(`SHO-252 ${reason}: the Helpr's words are on the problem`, (h?.problem_note ?? "").includes(note), h?.problem_note ?? "");
  check(`SHO-252 ${reason}: the real helpr_task_source_held now holds the money`, held === true, String(held));
  check(`SHO-252 ${reason}: no Declutter clock starts (stuck_stage stays empty)`, tk?.stuck_stage == null && tk?.stuck_reason === reason, JSON.stringify(tk));
  check(`SHO-252 ${reason}: no strike here (the admin decides)`, strikes === 0, String(strikes));
  check(`SHO-252 ${reason}: the buyer is told, with a Shops link`, buyer?.link === "/shops/orders" && (buyer?.body ?? "").includes("Blue lamp"), JSON.stringify(buyer));
  check(`SHO-252 ${reason}: the shop is told, with a Shops link`, shop?.link === "/shops/dashboard" && (shop?.body ?? "").includes("Blue lamp"), JSON.stringify(shop));
  check(`SHO-252 ${reason}: every admin is told`, admin?.link === "/admin", JSON.stringify(admin));
  await as(HELPR);
  const again = await tryQ("SELECT public.helpr_task_cant_finish($1, 'other', 'again') AS r", [task]);
  await db.exec("RESET ROLE;");
  check(`SHO-252 ${reason}: a second report answers problem_open`, /problem_open/.test(again.err ?? ""), again.err ?? JSON.stringify(again.rows?.[0]?.r));
}

// A test party never reaches an admin.
{
  const task = "c0000000-0000-4000-8000-000000000090";
  const order = "d0000000-0000-4000-8000-000000000090";
  await db.exec("RESET ROLE;");
  await db.query("INSERT INTO public.shop_orders (id, buyer_id, seller_id) VALUES ($1, $2, $3)", [order, TESTER, SELLER]);
  await db.query("INSERT INTO public.helpr_tasks (id, source_kind, source_id, status, helpr_id) VALUES ($1, 'shop_delivery', $2, 'picked_up', $3)", [task, order, HELPR]);
  await db.query("DELETE FROM public.notices");
  await as(HELPR);
  const r = await tryQ("SELECT public.helpr_task_cant_finish($1, 'nobody_there', NULL) AS r", [task]);
  await db.exec("RESET ROLE;");
  const admins = (await one("SELECT count(*)::int AS c FROM public.notices WHERE user_id = $1", [ADMIN])).c;
  check("SHO-252 a test buyer: reported, and no admin is told", r.rows?.[0]?.r?.result === "with_admin" && admins === 0, r.err ?? String(admins));
}

// The Declutter path is unchanged.
{
  const task = "c0000000-0000-4000-8000-000000000091";
  const order = "d0000000-0000-4000-8000-000000000091";
  await db.exec("RESET ROLE;");
  await db.query("INSERT INTO public.declutter_orders (id, buyer_id, seller_id) VALUES ($1, $2, $3)", [order, BUYER, SELLER]);
  await db.query("INSERT INTO public.helpr_tasks (id, source_id, status, helpr_id) VALUES ($1, $2, 'picked_up', $3)", [task, order, HELPR]);
  await as(HELPR);
  const r = await tryQ("SELECT public.helpr_task_cant_finish($1, 'wrong_address', NULL) AS r", [task]);
  await db.exec("RESET ROLE;");
  const tk = await one("SELECT stuck_stage FROM public.helpr_tasks WHERE id = $1", [task]);
  check("Declutter wrong_address still answers waiting_fix", r.rows?.[0]?.r?.result === "waiting_fix" && tk?.stuck_stage === "waiting_fix", r.err ?? JSON.stringify(tk));
}

// A stranger cannot report someone else's Shops delivery.
{
  await as(BUYER);
  const r = await tryQ("SELECT public.helpr_task_cant_finish($1, 'other', 'x') AS r", ["c0000000-0000-4000-8000-000000000001"]);
  await db.exec("RESET ROLE;");
  check("a member who is not the task's Helpr gets task_not_found", /task_not_found/.test(r.err ?? ""), r.err ?? "answered");
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

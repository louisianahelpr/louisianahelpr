#!/usr/bin/env node
/**
 * PGlite proof for 20261203193644_q1_07_cant_finish_reason_delivery_strikes (fix queue 12-03, packet Q1-07, second pass).
 *
 *   node src/test/pglite/q107CantFinishReasonStrikes.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q107CantFinishReasonStrikes.pglite.mjs # RED: the body before it
 *
 * FTU-0973: for wrong_address, cant_get_in, nobody_there and wont_fit, the buyer's "Your Helpr can't get to you" notice
 *   says what the Helpr reported, and still says how long they have to fix it.
 * FTU-1262 / DEC-199: helpr_my_delivery_strikes() gives each member their OWN delivery strike count (delivery_damage,
 *   delivery_backed_out, delivery_no_show; other violations don't count). It takes no argument, so one member can never
 *   read another's; signed out is not_authenticated; anon has no EXECUTE.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). The "before" body of
 * helpr_task_cant_finish is cut from its newest definition before this migration (20261109224952). Everything else it
 * calls is stubbed and said so: is_caller_banned (false), helpr_task_lock (the row), helpr_task_source_held (false),
 * declutter_order_items_named ('Oak chair'), helpr_task_log (no-op), helpr_task_give_job_strike (no-op),
 * is_test_subject (false), declutter_notify (writes a row to notices so the body can be read).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261203193644_q1_07_cant_finish_reason_delivery_strikes.sql");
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
const OTHER = "a0000000-0000-4000-8000-000000000004";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text DEFAULT 'declutter_delivery', source_id uuid, status text,
  helpr_id uuid, is_seed boolean DEFAULT false, updated_at timestamptz,
  stuck_at timestamptz, stuck_stage text, stuck_reason text, stuck_note text, stuck_fault text, stuck_fix_by timestamptz,
  stuck_return_by timestamptz);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid,
  reporter_side text, reason text, note text, photo_paths text[]);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.notices (user_id uuid, kind text, title text, body text);
CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, violation_type text,
  description text, action_taken text DEFAULT 'warning');

CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.helpr_task_lock(p uuid) RETURNS public.helpr_tasks LANGUAGE sql AS $$ SELECT * FROM public.helpr_tasks WHERE id = p $$;
CREATE FUNCTION public.helpr_task_source_held(k text, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_order_items_named(o uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Oak chair'::text $$;
CREATE FUNCTION public.helpr_task_log(t uuid, k text, a uuid, d text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_give_job_strike(u uuid, ty text, t uuid, d text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, ti text, b text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notices VALUES (u, k, ti, b) $$;

INSERT INTO public.user_violations (user_id, violation_type, description) VALUES
  ('${HELPR}', 'delivery_backed_out', 'x (task 1)'),
  ('${HELPR}', 'delivery_no_show', 'x (task 2)'),
  ('${HELPR}', 'no_show', 'a job no-show, not a delivery strike'),
  ('${OTHER}', 'delivery_damage', 'x (task 3)');
`);

const BEFORE = cut("20261109224952_notices_card_fee_and_our_team.sql", "helpr_task_cant_finish");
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

// FTU-0973: one task per reason, each reported by the Helpr.
const WORDS = {
  wrong_address: "the address or map pin is wrong",
  cant_get_in: "they can't get in, like a gate, a code or a locked building",
  nobody_there: "nobody was there and it can't be left",
  wont_fit: "it won't fit or isn't safe to leave there",
};
let n = 0;
for (const [reason, words] of Object.entries(WORDS)) {
  n++;
  const task = `c0000000-0000-4000-8000-00000000000${n}`;
  const order = `d0000000-0000-4000-8000-00000000000${n}`;
  await db.exec("RESET ROLE;");
  await db.query("INSERT INTO public.declutter_orders (id, buyer_id, seller_id) VALUES ($1, $2, $3)", [order, BUYER, SELLER]);
  await db.query("INSERT INTO public.helpr_tasks (id, source_id, status, helpr_id) VALUES ($1, $2, 'picked_up', $3)", [task, order, HELPR]);
  await db.query("DELETE FROM public.notices");
  await as(HELPR);
  const r = await tryQ("SELECT public.helpr_task_cant_finish($1, $2, NULL) AS r", [task, reason]);
  await db.exec("RESET ROLE;");
  const note = (await db.query("SELECT body FROM public.notices WHERE user_id = $1 AND title = $2", [BUYER, "Your Helpr can't get to you"])).rows[0]?.body ?? "";
  check(`FTU-0973 ${reason}: the call answers waiting_fix`, r.rows?.[0]?.r?.result === "waiting_fix", r.err ?? JSON.stringify(r.rows?.[0]?.r));
  check(`FTU-0973 ${reason}: the buyer's notice says what the Helpr reported`, note.includes(`Your Helpr says ${words}.`), note);
  check(`FTU-0973 ${reason}: it still names the item and the 24 hours`, note.includes("Oak chair") && note.includes("Fix it in Buying within 24 hours"), note);
}

// FTU-1262 / DEC-199: each member's own count only.
await as(HELPR);
const mine = await tryQ("SELECT public.helpr_my_delivery_strikes() AS n");
check("FTU-1262: the Helpr reads their own delivery strikes (2; a job no-show is not one)", mine.rows?.[0]?.n === 2, mine.err ?? String(mine.rows?.[0]?.n));
await as(OTHER);
const theirs = await tryQ("SELECT public.helpr_my_delivery_strikes() AS n");
check("FTU-1262: another member reads only theirs (1), never the Helpr's", theirs.rows?.[0]?.n === 1, theirs.err ?? String(theirs.rows?.[0]?.n));
const withArg = await tryQ("SELECT public.helpr_my_delivery_strikes($1::uuid) AS n", [HELPR]);
check("FTU-1262: there is no way to name another member", !!withArg.err, withArg.err ?? "an argument was accepted");
await as(BUYER);
const none = await tryQ("SELECT public.helpr_my_delivery_strikes() AS n");
check("FTU-1262: a member with no strikes reads 0", none.rows?.[0]?.n === 0, none.err ?? String(none.rows?.[0]?.n));
await as(null);
const out = await tryQ("SELECT public.helpr_my_delivery_strikes() AS n");
check("FTU-1262: signed out is not_authenticated", /not_authenticated/.test(out.err ?? ""), out.err ?? "answered");
await db.exec("RESET ROLE; SET ROLE anon;");
const anon = await tryQ("SELECT public.helpr_my_delivery_strikes() AS n");
check("FTU-1262: anon has no EXECUTE", /permission denied/.test(anon.err ?? ""), anon.err ?? "answered");
await db.exec("RESET ROLE;");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

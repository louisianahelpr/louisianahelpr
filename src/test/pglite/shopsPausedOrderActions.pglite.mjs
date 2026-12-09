#!/usr/bin/env node
/**
 * PGlite proof for 20261207103300_shops_paused_order_actions.sql (SHO-004 review 2, fix queue 12-03 Q1-04): with Shops
 * switched off, the party to an open order can still do the three order calls the paused screens make:
 *   - shop_report_helpr_no_show: the shop of an accepted Helpr delivery reports the Helpr didn't come;
 *     a stranger, the buyer and a closed order are still refused (feature_disabled);
 *   - shops_report_digital_problem: the buyer of a paid download reports it inside the 72-hour window;
 *     a stranger, a closed order and a download past its window are still refused (feature_disabled);
 *   - shops_my_order_buyer_names: a shop with a held or accepted order reads its buyers' first names (only its own
 *     orders); a stranger and a shop whose orders are all closed are still refused (feature_disabled);
 *   - shop_helpr_answer_no_show (20261209050000, SHO-004 review 3): after the paused shop reports, the booked Helpr
 *     answers (so helpr_task_sweep gives no strike to a Helpr who could not answer); a stranger, a Helpr whose report
 *     is settled and a Helpr on a closed order are still refused (feature_disabled);
 *   - Shops on: unchanged; neither PUBLIC nor anon may call any of the four.
 *
 *   node src/test/pglite/shopsPausedOrderActions.pglite.mjs                     # ALL OK (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPausedOrderActions.pglite.mjs  # RED (the old definitions)
 *   RECONCILE=skip node src/test/pglite/shopsPausedOrderActions.pglite.mjs       # RED (20261208005306 drops the download carve-out)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const read = (p) => readFileSync(url(p), "utf8");
const fnBlock = (file, name) =>
  read(file).match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$fn\\$;\\s*REVOKE[^;]*;\\s*GRANT[^;]*;`))[0];
// The previous newest definitions (applied first, as on prod), then the new migration.
const fnOnly = (file, name) =>
  read(file).match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$fn\\$;`))[0];
const OLD = [
  fnBlock("20261106211136_shops_report_helpr_no_show.sql", "shop_report_helpr_no_show"),
  fnBlock("20261206165330_shops_digital_report_once.sql", "shops_report_digital_problem"),
  fnBlock("20261106170629_shops_order_buyer_names.sql", "shops_my_order_buyer_names"),
  // The Helpr's answer as prod has it (20261208005306, grants from 20261107035259).
  fnOnly("20261208005306_shops_admin_queue_links_refunds_files.sql", "shop_helpr_answer_no_show"),
  "REVOKE ALL ON FUNCTION public.shop_helpr_answer_no_show(uuid, text, text) FROM PUBLIC, anon;" +
    " GRANT EXECUTE ON FUNCTION public.shop_helpr_answer_no_show(uuid, text, text) TO authenticated, service_role;",
];
// In replay order: this branch's 20261207103300, then the train's newer 20261208005306 restatement of
// shops_report_digital_problem (its admin link, without the carve-out), then 20261209040121, which restates the union.
// Without the reconcile file the download carve-out is lost (RECONCILE=skip is red). Then 20261209050000, the Helpr's
// answer while paused.
const NEW = [
  read("20261207103300_shops_paused_order_actions.sql"),
  fnOnly("20261208005306_shops_admin_queue_links_refunds_files.sql", "shops_report_digital_problem"),
  process.env.RECONCILE === "skip" ? "" : read("20261209040121_shops_paused_digital_report_reconcile.sql"),
  read("20261209050000_shops_paused_helpr_no_show_answer.sql"),
].join("\n");

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [BUYER, SHOP, STRANGER, SHOP_CLOSED, BUYER2] = [1, 11, 31, 41, 2].map(id);
const [O_HELPR, O_HELPR_DONE, O_DIG, O_DIG_DONE, O_DIG_OLD, O_CLOSED_SHOP, O_HELPR_SETTLED] = [91, 92, 93, 94, 95, 96, 97].map(id);
const HELPR = id(71);
const [T_OPEN, T_DONE, T_SETTLED] = [81, 82, 83].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
-- As 20261012031120: feature_enabled_for / require_feature (feature_disabled 42501 when off for the caller).
CREATE TABLE public.switch_off (k text);
CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.switch_off WHERE k = p_key) $$;
CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
BEGIN
  IF NOT public.feature_enabled_for(p_key) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
END $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.contact_leak_reason(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.notices (user_id uuid, title text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_actor uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title) $$;
CREATE TABLE public.task_log (task_id uuid, kind text);
CREATE FUNCTION public.helpr_task_log(p_task uuid, p_kind text, p_actor uuid, p_note text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.task_log VALUES (p_task, p_kind) $$;
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL,
  fulfillment text NOT NULL DEFAULT 'pickup', captured_at timestamptz, helpr_unfilled_at timestamptz,
  is_digital boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text,
  problem_photo_path text, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text NOT NULL, source_id uuid NOT NULL, status text NOT NULL,
  helpr_id uuid, title text, pickup_slot_start timestamptz, handed_over_at timestamptz, handed_over_to uuid,
  seller_no_show_reported_at timestamptz, seller_no_show_answer_by timestamptz, seller_no_show_answered_at timestamptz,
  seller_no_show_settled_at timestamptz, updated_at timestamptz);
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE storage.objects (bucket_id text, name text);
-- As 20261106194913 for a member: the task row (task_not_found when missing), locked.
CREATE FUNCTION public.helpr_task_lock(p_task uuid) RETURNS public.helpr_tasks LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE t public.helpr_tasks;
BEGIN
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404'; END IF;
  RETURN t;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
`;

const db = new PGlite();
await db.exec("SET check_function_bodies = off;");
await db.exec(SCHEMA);
for (const sql of OLD) await db.exec(sql);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(NEW);

const SEED = `
DELETE FROM public.shop_orders; DELETE FROM public.helpr_tasks; DELETE FROM public.shop_handovers;
INSERT INTO public.profiles VALUES ('${BUYER}', 'Annie Boudreaux'), ('${BUYER2}', 'Remy Guidry') ON CONFLICT DO NOTHING;
INSERT INTO public.shop_orders (id, buyer_id, seller_id, status, fulfillment, captured_at, is_digital) VALUES
  ('${O_HELPR}', '${BUYER}', '${SHOP}', 'accepted', 'helpr_delivers', now() - interval '2 days', false),
  ('${O_HELPR_DONE}', '${BUYER2}', '${SHOP}', 'completed', 'helpr_delivers', now() - interval '9 days', false),
  ('${O_DIG}', '${BUYER}', '${SHOP}', 'accepted', 'pickup', now() - interval '1 hour', true),
  ('${O_DIG_DONE}', '${BUYER}', '${SHOP}', 'completed', 'pickup', now() - interval '1 hour', true),
  ('${O_DIG_OLD}', '${BUYER}', '${SHOP}', 'accepted', 'pickup', now() - interval '80 hours', true),
  ('${O_CLOSED_SHOP}', '${BUYER}', '${SHOP_CLOSED}', 'completed', 'pickup', now() - interval '9 days', false),
  ('${O_HELPR_SETTLED}', '${BUYER2}', '${SHOP}', 'accepted', 'helpr_delivers', now() - interval '3 days', false);
INSERT INTO public.helpr_tasks (id, source_kind, source_id, status, helpr_id, title, pickup_slot_start) VALUES
  ('${T_OPEN}', 'shop_delivery', '${O_HELPR}', 'accepted', '${HELPR}', 'Candles', now() - interval '1 hour'),
  ('${T_DONE}', 'shop_delivery', '${O_HELPR_DONE}', 'accepted', '${HELPR}', 'Old', now() - interval '1 hour');
-- A report on a closed order (still open on the task) and a report an admin already settled.
UPDATE public.helpr_tasks SET seller_no_show_reported_at = now() - interval '1 hour', seller_no_show_answer_by = now() + interval '23 hours'
 WHERE id = '${T_DONE}';
INSERT INTO public.helpr_tasks (id, source_kind, source_id, status, helpr_id, title, pickup_slot_start,
  seller_no_show_reported_at, seller_no_show_answer_by, seller_no_show_settled_at) VALUES
  ('${T_SETTLED}', 'shop_delivery', '${O_HELPR_SETTLED}', 'accepted', '${HELPR}', 'Soap', now() - interval '2 days',
   now() - interval '2 days', now() - interval '1 day', now() - interval '1 day');
`;
await db.exec(SEED);

let pass = 0;
let fail = 0;
const ok = (cond, label) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
};
async function as(uid, sql, role = "authenticated") {
  try {
    if (uid) await db.exec(`SET request.jwt.claim.sub = '${uid}';`);
    await db.exec(`SET ROLE ${role};`);
    return (await db.query(sql)).rows;
  } catch (e) {
    return { error: String(e.message ?? e), code: e.code };
  } finally {
    await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`);
  }
}
const refused = (r, re) => !Array.isArray(r) && re.test(r.error);
const noShow = (o) => `SELECT public.shop_report_helpr_no_show('${o}') AS v`;
const digital = (o) => `SELECT public.shops_report_digital_problem('${o}', 'broken', 'It will not open') AS v`;
const answer = (t) => `SELECT public.shop_helpr_answer_no_show('${t}', 'I was there at 2 and nobody came to the door', NULL) AS v`;
const names = (ids) => `SELECT order_id, first_name FROM public.shops_my_order_buyer_names(ARRAY[${ids.map((x) => `'${x}'::uuid`).join(",")}]) ORDER BY first_name`;

// Shops switched OFF.
await db.exec(`INSERT INTO public.switch_off VALUES ('shops');`);
let r = await as(SHOP, noShow(O_HELPR));
ok(Array.isArray(r) && r[0]?.v?.result === "helpr_told", `off: the shop reports its Helpr didn't come on an accepted order (${JSON.stringify(r)})`);
ok((await db.query(`SELECT seller_no_show_reported_at FROM public.helpr_tasks WHERE id = '${id(81)}'`)).rows[0].seller_no_show_reported_at !== null,
  "off: the report set the hold on the task");
ok(refused(await as(STRANGER, noShow(O_HELPR)), /feature_disabled/), "off: a stranger is refused the no-show report (feature_disabled)");
ok(refused(await as(BUYER, noShow(O_HELPR)), /feature_disabled/), "off: the buyer is refused the no-show report (feature_disabled)");
ok(refused(await as(SHOP, noShow(O_HELPR_DONE)), /feature_disabled/), "off: a closed order is refused the no-show report");
ok(refused(await as(null, noShow(O_HELPR)), /not_authenticated/), "off: no sign-in is refused the no-show report");

// The Helpr's answer to that report while Shops is still off (SHO-004 review 3).
ok(refused(await as(STRANGER, answer(T_OPEN)), /feature_disabled/), "off: a stranger is refused the Helpr's answer (feature_disabled)");
ok(refused(await as(SHOP, answer(T_OPEN)), /feature_disabled/), "off: the shop is refused the Helpr's answer (feature_disabled)");
ok(refused(await as(HELPR, answer(T_SETTLED)), /feature_disabled/), "off: a Helpr whose report is settled is refused (feature_disabled)");
ok(refused(await as(HELPR, answer(T_DONE)), /feature_disabled/), "off: a Helpr on a closed order is refused (feature_disabled)");
ok(refused(await as(null, answer(T_OPEN)), /not_authenticated/), "off: no sign-in is refused the Helpr's answer");
r = await as(HELPR, answer(T_OPEN));
ok(Array.isArray(r) && r[0]?.v === O_HELPR, `off: the booked Helpr answers the shop's open report (${JSON.stringify(r)})`);
ok((await db.query(`SELECT seller_no_show_answered_at FROM public.helpr_tasks WHERE id = '${T_OPEN}'`)).rows[0].seller_no_show_answered_at !== null,
  "off: the answer is recorded on the task, so the sweep gives no strike");
ok((await db.query(`SELECT problem_at FROM public.shop_handovers WHERE order_id = '${O_HELPR}'`)).rows[0]?.problem_at != null,
  "off: the answer opens the handover problem (the money stays held for an admin)");
r = await as(HELPR, answer(T_OPEN));
ok(Array.isArray(r) && r[0]?.v === O_HELPR, "off: the same answer sent again answers the same");

r = await as(BUYER, digital(O_DIG));
ok(Array.isArray(r) && r[0]?.v?.result === "reported", `off: the buyer reports a broken download in its window (${JSON.stringify(r)})`);
ok(refused(await as(BUYER, digital(O_DIG)), /already_reported/), "off: a second report is still one report (already_reported)");
ok(refused(await as(STRANGER, digital(O_DIG)), /feature_disabled/), "off: a stranger is refused the download report (feature_disabled)");
ok(refused(await as(SHOP, digital(O_DIG)), /feature_disabled/), "off: the shop is refused the buyer's download report (feature_disabled)");
ok(refused(await as(BUYER, digital(O_DIG_DONE)), /feature_disabled/), "off: a closed download order is refused");
ok(refused(await as(BUYER, digital(O_DIG_OLD)), /feature_disabled/), "off: a download past its 72-hour window is refused");
ok(refused(await as(null, digital(O_DIG)), /feature_disabled/), "off: no sign-in is refused the download report");

r = await as(SHOP, names([O_HELPR, O_HELPR_DONE, O_CLOSED_SHOP]));
ok(Array.isArray(r) && r.length === 2 && r[0].first_name === "Annie" && r[1].first_name === "Remy",
  `off: a shop with an open order reads its own orders' buyer first names, not another shop's (${JSON.stringify(r)})`);
ok(refused(await as(STRANGER, names([O_HELPR])), /feature_disabled/), "off: a stranger is refused buyer names (feature_disabled)");
ok(refused(await as(SHOP_CLOSED, names([O_CLOSED_SHOP])), /feature_disabled/), "off: a shop with only closed orders is refused buyer names");
ok(refused(await as(BUYER, names([O_HELPR])), /feature_disabled/), "off: the buyer (no shop orders) is refused buyer names");

// Shops switched ON: unchanged.
await db.exec(`DELETE FROM public.switch_off;`);
await db.exec(SEED);
ok(refused(await as(STRANGER, noShow(O_HELPR)), /order_not_found/), "on: a stranger gets order_not_found for the no-show report");
ok(refused(await as(SHOP, noShow(O_HELPR_DONE)), /not_a_helpr_delivery/), "on: a closed order is not_a_helpr_delivery as before");
ok(refused(await as(STRANGER, answer(T_OPEN)), /task_not_found/), "on: a stranger gets task_not_found for the Helpr's answer");
ok(refused(await as(HELPR, answer(T_SETTLED)), /no_show_not_reported/), "on: a settled report is no_show_not_reported as before");
ok(refused(await as(HELPR, answer(T_OPEN)), /no_show_not_reported/), "on: a task with no report is no_show_not_reported as before");
ok(refused(await as(BUYER, digital(O_DIG_OLD)), /order_not_open/), "on: a download past its window is order_not_open as before");
r = await as(SHOP_CLOSED, names([O_CLOSED_SHOP]));
ok(Array.isArray(r) && r.length === 1 && r[0].first_name === "Annie", "on: a shop with only closed orders reads its buyer names as before");
ok(Array.isArray(await as(STRANGER, names([O_HELPR]))) && (await as(STRANGER, names([O_HELPR]))).length === 0, "on: a stranger reads no names");

// Grants.
const acl = (await db.query(`SELECT proname, proacl::text AS a FROM pg_proc WHERE proname IN ('shop_report_helpr_no_show','shops_report_digital_problem','shops_my_order_buyer_names','shop_helpr_answer_no_show')`)).rows;
ok(acl.length === 4 && acl.every((x) => !/(^|[{,])=X/.test(x.a) && !/anon=/.test(x.a)), "neither PUBLIC nor anon may call any of the four");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("RED");
  process.exit(1);
}
console.log("ALL OK");

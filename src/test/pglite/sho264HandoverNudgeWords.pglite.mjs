#!/usr/bin/env node
/**
 * PGlite proof for 20261215120100_sho264_handover_nudge_words.sql (SHO-264): the "held 24 hours after the ready date"
 * nudge (shop_handover_sweep (b)) tells each side the button it has, and leaves a Helpr delivery to the Helpr sweep.
 * The sweep is the REAL function: as 20261208005306 left it, then this migration (applied 3x). shop_order_is_service is
 * the real one (20261112081213). declutter_notify is a recorder; shop_complete_handover is never reached ((a) has no
 * order due here).
 *
 *   node src/test/pglite/sho264HandoverNudgeWords.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/sho264HandoverNudgeWords.pglite.mjs  # RED: Helpr and service words wrong
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261215120100_sho264_handover_nudge_words.sql"), "utf8");

/** The LAST definition of a function in a migration, verbatim (any dollar-quote tag). */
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
const BUYER = id(1);
const SELLER = id(2);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, captured_at timestamptz,
  handover_mode text, fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz, ready_date date, is_seed boolean DEFAULT false,
  is_digital boolean DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text, confirmed_at timestamptz,
  shop_confirmed_at timestamptz, ready_photo_path text, ready_at timestamptz, held_nudged_at timestamptz, held_admin_at timestamptz);
CREATE TABLE public.shop_order_lines (order_id uuid, kind text, at_buyer boolean DEFAULT false);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.profiles (user_id uuid, is_seed boolean DEFAULT false);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title, p_message, p_link) $$;
CREATE FUNCTION public.log_cron_defect(p_fn text, p_ref text, p_msg text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (p_fn, p_ref, p_msg) $$;
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.shop_complete_handover(p uuid, p_how text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"result":"none"}'::jsonb $$;
${cutFn("20261112081213_shops_notice_words_s011_s017.sql", "shop_order_is_service")}
${cutFn("20261208005306_shops_admin_queue_links_refunds_files.sql", "shop_handover_sweep")}
`;

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); }
};

const db = new PGlite();
await db.exec(SCHEMA);
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
}
const q = async (sql) => (await db.query(sql)).rows;
// Ready three days ago, paid, nobody has said anything: every order below is past the 24-hour mark.
const order = (n, cols) => q(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, status, captured_at, handover_mode, ready_date, fulfillment, helpr_unfilled_at)
  VALUES ('${id(n)}', '${BUYER}', '${SELLER}', 'accepted', now() - interval '5 days', '${cols.mode ?? "in_person"}', (now() - interval '3 days')::date,
          '${cols.fulfillment ?? "pickup"}', ${cols.unfilled ? "now() - interval '4 days'" : "NULL"})`);
await order(10, {});                                                  // a pickup in person
await order(11, { fulfillment: "helpr_delivers" });                   // a Helpr delivery with its Helpr
await order(12, { fulfillment: "helpr_delivers", unfilled: true });   // a Helpr delivery that fell back to pickup
await order(13, {});                                                  // a service (at the buyer's place)
await q(`INSERT INTO public.shop_order_lines VALUES ('${id(13)}', 'service', true)`);
await order(14, { fulfillment: "shop_delivers" });                    // the shop delivers
await order(15, { mode: "porch" });                                   // left out

const res = (await q(`SELECT public.shop_handover_sweep() AS r`))[0].r;
const nudged = async (n) => (await q(`SELECT held_nudged_at IS NOT NULL AS y FROM public.shop_handovers WHERE order_id = '${id(n)}'`))[0]?.y === true;

ok(!(await nudged(11)), "SHO-264: a Helpr delivery that still has its Helpr is not nudged (the Helpr sweep owns it)");
ok(await nudged(12), "a Helpr delivery that fell back to pickup is nudged as a pickup");
ok(await nudged(10) && await nudged(13) && await nudged(14) && await nudged(15), "pickups, services, shop deliveries and left-out orders are still nudged");
ok(res.held_nudged === 5, `five orders nudged (got ${res.held_nudged})`);
const shopWords = (await q(`SELECT message FROM public.notices WHERE user_id = '${SELLER}'`)).map((r) => r.message);
const buyerWords = (await q(`SELECT message FROM public.notices WHERE user_id = '${BUYER}'`)).map((r) => r.message);
ok(shopWords.some((m) => m.startsWith('If the work is done, tap "Mark complete"')), "SHO-264: the service's shop is told 'Mark complete'");
ok(buyerWords.some((m) => m.startsWith('If the work is done, tap "It\'s done"')), "SHO-264: the service's buyer is told 'It's done'");
ok(shopWords.some((m) => m.startsWith("If it's delivered, tap \"Handed over\"")), "SHO-264: a shop delivery says 'once it's delivered'");
ok(shopWords.filter((m) => m.startsWith('If they have it, tap "Handed over"')).length === 2, "the pickup and the fallen-back Helpr order keep 'If they have it'");
ok(shopWords.filter((m) => m.startsWith("If it's out, take the ready photo")).length === 1, "the left-out order keeps its photo words");
ok(buyerWords.filter((m) => m.startsWith('If you have it, tap "I got it"')).length === 4, "every goods buyer keeps 'I got it'");
ok((await q(`SELECT count(*)::int AS n FROM public.defects`))[0].n === 0, "no defect logged");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for 20261209180500_declutter_addons_q4_49 (fix queue 12-03, Q4-49):
 *   DEC-535  a haul-away job cancelled with its hold voided (payment 'cancelled') puts its items back on sale at once,
 *            with a notice that says nothing was charged (the real trigger, WHEN clause included); one whose
 *            cancellation fee was kept (cancellation_fee_status 'charged') goes back with a notice that names no money.
 *   DEC-527  a buyer-side refund that ends the order tells the buyer a linked, paid setup job is still booked; a
 *            duplicate-payment refund and a seller-fault refund do not; an unpaid setup job is not "booked".
 *   DEC-539  declutter_link_setup_job links the caller's just-paid ('escrow', under 2 h) job; an older escrow job and a
 *            released one are still refused (job_already_funded).
 *
 *   node src/test/pglite/declutterAddonsQ449.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAddonsQ449.pglite.mjs # RED: the bodies before it
 *
 * Stubbed, and said so: require_feature, is_caller_banned (false), declutter_seller_out (false), declutter_notify
 * (a bell-row insert), log_cron_defect (a row insert). pglite is loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261209180500_declutter_addons_q4_49.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the bodies before it (expect FAILs)`);

/** The newest statement before NEW_FILE that matches `re`, up to the `;` after its dollar-quoted body (or line). */
function before(re, dollar = true) {
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    if (!dollar) { found = sql.slice(m.index, sql.indexOf(";", m.index) + 1); continue; }
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}
const fnBefore = (name) => before(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"));

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), BUYER = id(2);
const ITEM = id(11), HJOB = id(21), ITEM_FEE = id(12), HJOB_FEE = id(22);
const ORDER = id(31), ORDER_DUP = id(32), ORDER_FAULT = id(33);
const SJOB = id(41), SJOB_UNPAID = id(42), SJOB_DUP = id(43), SJOB_FAULT = id(44);
const L_NEW = id(51), L_OLD = id(52), L_DONE = id(53), L_ORDER = id(61);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.bell (user_id uuid, title text, body text, link text);
CREATE FUNCTION public.declutter_notify(u uuid, kind text, title text, body text, link text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (u, title, body, link) $$;
CREATE TABLE public.defects (src text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(s text, r text, m text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (s, r, m) $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text);
CREATE TABLE public.declutter_haul_aways (item_id uuid PRIMARY KEY, job_id uuid, prior_status text);
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid, status text, payment_status text,
  cancellation_fee_status text, helper_completed_at timestamptz, created_at timestamptz DEFAULT now(), is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, paid_at timestamptz, handed_over_at timestamptz);
CREATE TABLE public.declutter_order_jobs (job_id uuid PRIMARY KEY, order_id uuid, purpose text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text, is_seed boolean DEFAULT false);
INSERT INTO public.declutter_items VALUES ('${ITEM}', '${SELLER}', 'Oak dresser', 'ended', now()),
  ('${ITEM_FEE}', '${SELLER}', 'Pine bookcase', 'ended', now());
INSERT INTO public.declutter_item_photos VALUES ('${ITEM}', 'a'), ('${ITEM_FEE}', 'b');
INSERT INTO public.declutter_haul_aways VALUES ('${ITEM}', '${HJOB}', 'live'), ('${ITEM_FEE}', '${HJOB_FEE}', 'live');
INSERT INTO public.jobs (id, title, customer_id, status, payment_status, created_at) VALUES
  ('${HJOB}', 'Haul away a dresser', '${SELLER}', 'open', 'escrow', now()),
  ('${HJOB_FEE}', 'Haul away a bookcase', '${SELLER}', 'accepted', 'escrow', now()),
  ('${SJOB}', 'Put the crib together', '${BUYER}', 'accepted', 'escrow', now()),
  ('${SJOB_UNPAID}', 'Mount the TV', '${BUYER}', 'open', 'unpaid', now()),
  ('${SJOB_DUP}', 'Hang the mirror', '${BUYER}', 'accepted', 'escrow', now()),
  ('${SJOB_FAULT}', 'Set up the desk', '${BUYER}', 'accepted', 'escrow', now()),
  ('${L_NEW}', 'Assemble the bed', '${BUYER}', 'open', 'escrow', now() - interval '10 minutes'),
  ('${L_OLD}', 'Assemble the shelf', '${BUYER}', 'open', 'escrow', now() - interval '3 hours'),
  ('${L_DONE}', 'Assemble the table', '${BUYER}', 'open', 'released', now() - interval '10 minutes');
INSERT INTO public.declutter_orders VALUES
  ('${ORDER}', '${BUYER}', '${SELLER}', 'paid', now(), NULL), ('${ORDER_DUP}', '${BUYER}', '${SELLER}', 'paid', now(), NULL),
  ('${ORDER_FAULT}', '${BUYER}', '${SELLER}', 'paid', now(), NULL), ('${L_ORDER}', '${BUYER}', '${SELLER}', 'paid', now(), NULL);
INSERT INTO public.declutter_order_jobs VALUES ('${SJOB}', '${ORDER}', 'setup'), ('${SJOB_UNPAID}', '${ORDER}', 'setup'),
  ('${SJOB_DUP}', '${ORDER_DUP}', 'setup'), ('${SJOB_FAULT}', '${ORDER_FAULT}', 'setup');
GRANT USAGE ON SCHEMA public TO authenticated;
`);
if (MODE) {
  await db.exec(fnBefore("declutter_haul_away_job_refunded"));
  await db.exec(before(/CREATE\s+TRIGGER\s+trg_declutter_haul_away_job_refunded[\s\S]*?EXECUTE\s+FUNCTION/gi, false));
  await db.exec(fnBefore("declutter_link_setup_job"));
} else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const bell = async (where) => (await db.query(`SELECT user_id, title, body, link FROM public.bell WHERE ${where}`)).rows;

// DEC-535: the hold voided on a cancelled haul-away job.
await db.exec(`UPDATE public.jobs SET status = 'cancelled', payment_status = 'cancelled' WHERE id = '${HJOB}';`);
const itemStatus = (await db.query(`SELECT status FROM public.declutter_items WHERE id = $1`, [ITEM])).rows[0].status;
check("DEC-535: a voided haul-away puts the item back on sale at once", itemStatus === "live", itemStatus);
const back = await bell(`user_id = '${SELLER}' AND body LIKE '%Oak dresser%'`);
check("DEC-535: the seller is told, and told nothing was charged",
  back.length === 1 && /cancelled and nothing was charged/.test(back[0].body) && !/refunded/.test(back[0].body), back[0]?.body);

// DEC-535 (review): a gift-funded haul-away cancelled late keeps its fee from the gift (payment 'cancelled' AND
// cancellation_fee_status 'charged'): the item still goes back, but the notice never says nothing was charged.
await db.exec(`UPDATE public.jobs SET status = 'cancelled', payment_status = 'cancelled', cancellation_fee_status = 'charged' WHERE id = '${HJOB_FEE}';`);
const feeItem = (await db.query(`SELECT status FROM public.declutter_items WHERE id = $1`, [ITEM_FEE])).rows[0].status;
check("DEC-535: a cancelled haul-away whose fee was kept still puts the item back on sale", feeItem === "live", feeItem);
const feeBell = await bell(`user_id = '${SELLER}' AND body LIKE '%Pine bookcase%'`);
check("DEC-535: a kept-fee cancel never says nothing was charged (and never says refunded)",
  feeBell.length === 1 && /was cancelled, so "Pine bookcase" is back on sale/.test(feeBell[0].body)
    && !/nothing was charged/.test(feeBell[0].body) && !/refunded/.test(feeBell[0].body), feeBell[0]?.body);

// DEC-527: refunds.
await db.exec(`INSERT INTO public.declutter_refunds (order_id, reason, fee_policy) VALUES
  ('${ORDER}', 'buyer_cancelled', 'keep_card_fee'),
  ('${ORDER_DUP}', 'duplicate_payment', 'full_platform_absorbs'),
  ('${ORDER_FAULT}', 'seller_backed_out', 'full_seller_pays_fee');`);
const told = await bell(`user_id = '${BUYER}'`);
check("DEC-527: a buyer-cancelled refund tells the buyer their paid setup job is still booked",
  told.some((b) => b.title === "Your Helpr job is still booked" && b.body.includes("Put the crib together") && b.link === `/jobs?job=${SJOB}`),
  JSON.stringify(told));
check("DEC-527: exactly one notice (not the unpaid job, not the duplicate payment, not the seller-fault refund)", told.length === 1, String(told.length));
// A late payment refunded on the order the first refund already ended ('order_closed') tells nobody again.
await db.exec(`INSERT INTO public.declutter_refunds (order_id, reason, fee_policy) VALUES ('${ORDER}', 'order_closed', 'full_platform_absorbs');`);
const toldAgain = await bell(`user_id = '${BUYER}'`);
check("DEC-527: a later 'order_closed' refund of the same order sends no second notice", toldAgain.length === 1, String(toldAgain.length));
check("DEC-527: nothing failed inside the trigger", (await db.query(`SELECT count(*)::int AS n FROM public.defects`)).rows[0].n === 0);

// DEC-539: the link retry after Stripe.
await db.exec(`SELECT set_config('request.jwt.claim.sub', '${BUYER}', false);`);
const link = async (job) => {
  await db.exec("SET ROLE authenticated");
  try { return (await db.query(`SELECT public.declutter_link_setup_job($1::uuid, $2::uuid) AS ok`, [L_ORDER, job])).rows[0].ok; }
  catch (e) { return `error: ${e.message}`; }
  finally { await db.exec("RESET ROLE"); }
};
await db.exec(`GRANT SELECT, INSERT ON public.declutter_order_jobs TO authenticated; GRANT SELECT ON public.jobs, public.declutter_orders TO authenticated;`);
const fresh = await link(L_NEW);
check("DEC-539: a job paid 10 minutes ago links to its order", fresh === true, String(fresh));
const old = await link(L_OLD);
check("DEC-539: an escrow job 3 hours old is still refused", /job_already_funded/.test(String(old)), String(old));
const done = await link(L_DONE);
check("DEC-539: a released job is still refused", /job_already_funded/.test(String(done)), String(done));

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

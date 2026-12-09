#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-46, DEC-242 + DEC-461:
 * 20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql (sweep_needs_you_reminders + a refund-request retire
 * trigger), applied 3x for replay-safety. Its SMS half: fixQueueQ446Sms.pglite.mjs.
 *   DEC-461: the offer reminder opens that offer (&offer=<id>) and is retired when the offer is answered; a refund
 *            reminder opens ITS order (&order=<id>), never an order an earlier notice in the run set, and is retired
 *            when the request moves on.
 *   DEC-242: a seller with a buyer's no-show report unanswered gets "Answer the no-show report" (never once a problem is
 *            open, never on a test order); an item coming back reminds the buyer (drop-off with no photo, collect with
 *            no address) or the seller (dropped off, or theirs to collect), before the backstop; the buyer's reminder
 *            is retired once the drop-off photo is in.
 *
 *   node src/test/pglite/fixQueueQ446Reminders.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ446Reminders.pglite.mjs  # RED: 20261206193852's sweep
 *
 * Real: sweep_needs_you_reminders, needs_you_reminder_quiet, the sends table + CHECK, declutter_notify_strict,
 * declutter_notice_order_link, declutter_notice_ref, declutter_notice_about, declutter_retire_ref_notices + the offer
 * trigger, declutter_return_backstop_at. Stubbed, and said so: tables cut to the columns read; declutter_notice_link,
 * declutter_notice_type, declutter_price_words, declutter_notice_names_item pass their input through; is_test_subject
 * false. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql";
const OLD = "20261206193852_shops_order_reminders_before_quiet_hours.sql";
const BASE = "20261102002011_needs_you_deadline_reminders.sql";
const RETIRE = "20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running 20261206193852's sweep (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, head) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const U = (n) => `4a460000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), BUYER2 = U(3);
const base = readFileSync(DIR + BASE, "utf8");
const tblAt = base.indexOf("CREATE TABLE IF NOT EXISTS public.needs_you_reminder_sends");
const sendsTable = base.slice(tblAt, base.indexOf(");", tblAt) + 2);
const retire = readFileSync(DIR + RETIRE, "utf8");
const retireFn = fnFrom(RETIRE, "CREATE OR REPLACE FUNCTION public.declutter_retire_ref_notices(");
const offerTrigger = retire.slice(retire.indexOf("DROP TRIGGER IF EXISTS trg_declutter_offers_retire_notices"),
  retire.indexOf("DROP TRIGGER IF EXISTS trg_declutter_offers_drop_notices"));

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);
  INSERT INTO auth.users SELECT ('4a460000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid FROM generate_series(1, 20) g;
  ${sendsTable}
  ALTER TABLE public.needs_you_reminder_sends DROP CONSTRAINT IF EXISTS needs_you_reminder_sends_step_check;
  ALTER TABLE public.needs_you_reminder_sends ADD CONSTRAINT needs_you_reminder_sends_step_check
    CHECK (step IN ('offer', 'refund_answer', 'refund_offer', 'shop_order'));
  CREATE TABLE public.profiles (user_id uuid, is_seed boolean DEFAULT false);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
    declutter_ref uuid, message text, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, seller_id uuid, status text,
    awaiting text, respond_by timestamptz, is_seed boolean DEFAULT false);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
    is_seed boolean DEFAULT false);
  CREATE TABLE public.declutter_cart_items (order_id uuid, item_id uuid, created_at timestamptz DEFAULT now(), id uuid DEFAULT gen_random_uuid());
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, answer_by timestamptz,
    offer_answer_by timestamptz, is_seed boolean DEFAULT false, return_way text, return_by timestamptz, return_day date,
    return_at timestamptz, return_address text, return_dropped_off_at timestamptz, returned_at timestamptz);
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, no_show_reported_at timestamptz, no_show_answer_by timestamptz);
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, name text);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text,
    accept_by timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.defects (what text);
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS
    $f$ INSERT INTO public.defects VALUES (c) $f$;
  CREATE FUNCTION public.declutter_notice_link(p_link text) RETURNS text LANGUAGE sql AS $f$ SELECT p_link $f$;
  CREATE FUNCTION public.declutter_notice_type(p_type text, p_title text, p_link text) RETURNS text LANGUAGE sql AS $f$ SELECT p_type $f$;
  CREATE FUNCTION public.declutter_price_words(p_text text) RETURNS text LANGUAGE sql AS $f$ SELECT p_text $f$;
  CREATE FUNCTION public.declutter_notice_names_item(p_user uuid, p_other uuid, p_link text, p_message text) RETURNS text
    LANGUAGE sql AS $f$ SELECT p_message $f$;
  CREATE FUNCTION public.is_test_subject(p_user_id uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
`);
for (const name of ["needs_you_reminder_quiet", "declutter_notice_ref", "declutter_notice_about", "declutter_notice_order_link",
  "declutter_notify_strict", "declutter_return_backstop_at"]) {
  await db.exec(newestFunction(name).stmt);
}
await db.exec(retireFn);
await db.exec(offerTrigger);
if (skip) await db.exec(fnFrom(OLD, "CREATE OR REPLACE FUNCTION public.sweep_needs_you_reminders("));
// The migration's SMS half (sms_kind_for, sms_claim_due) is proved in fixQueueQ446Sms.pglite.mjs; this world has no SMS
// tables, so bodies are not checked at CREATE (the sweep and the trigger run for real below).
else { await db.exec("SET check_function_bodies = off"); for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8")); await db.exec("RESET check_function_bodies"); }

// 3:00 PM Louisiana time on a Tuesday: outside quiet hours.
const NOW = "2026-12-08 15:00:00-06";
const at = (h) => `('${NOW}'::timestamptz + interval '${h} hours')`;
const O = { offer: U(100), refundOpen: U(101), refundOpen2: U(102), noShow: U(103), noShowAnswered: U(104), noShowSeed: U(105),
  dropNoPhoto: U(106), dropped: U(107), collectNoAddr: U(108), collectSoon: U(109) };
const R = { open: U(201), open2: U(202), dropNoPhoto: U(206), dropped: U(207), collectNoAddr: U(208), collectSoon: U(209) };
await db.exec(`
  INSERT INTO public.declutter_items VALUES ('${U(50)}', 'Oak rocking chair');
  INSERT INTO public.declutter_offers VALUES ('${O.offer}', '${U(50)}', '${BUYER}', '${SELLER}', 'open', 'seller', ${at(6)});
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, is_seed) VALUES
    ('${O.refundOpen}', '${BUYER}', '${SELLER}', 'handed_over', 'pickup', false),
    ('${O.refundOpen2}', '${BUYER2}', '${SELLER}', 'handed_over', 'pickup', false),
    ('${O.noShow}', '${BUYER}', '${SELLER}', 'paid', 'seller_delivery', false),
    ('${O.noShowAnswered}', '${BUYER2}', '${SELLER}', 'paid', 'pickup', false),
    ('${O.noShowSeed}', '${BUYER2}', '${SELLER}', 'paid', 'pickup', true),
    ('${O.dropNoPhoto}', '${BUYER}', '${SELLER}', 'handed_over', 'pickup', false),
    ('${O.dropped}', '${BUYER2}', '${SELLER}', 'handed_over', 'pickup', false),
    ('${O.collectNoAddr}', '${BUYER}', '${SELLER}', 'handed_over', 'pickup', false),
    ('${O.collectSoon}', '${BUYER2}', '${SELLER}', 'handed_over', 'pickup', false);
  INSERT INTO public.declutter_cart_items (order_id, item_id) SELECT id, '${U(50)}' FROM public.declutter_orders;
  INSERT INTO public.declutter_refund_requests (id, order_id, status, answer_by) VALUES
    ('${R.open}', '${O.refundOpen}', 'open', ${at(5)}),
    ('${R.open2}', '${O.refundOpen2}', 'open', ${at(5)});
  INSERT INTO public.declutter_refund_requests (id, order_id, status, return_way, return_day, return_by, return_at,
      return_address, return_dropped_off_at) VALUES
    ('${R.dropNoPhoto}', '${O.dropNoPhoto}', 'returning', 'drop_off', '2026-12-05', ${at(8)}, NULL, NULL, NULL),
    ('${R.dropped}', '${O.dropped}', 'returning', 'drop_off', '2026-12-05', ${at(8)}, NULL, NULL, ${at(-3)}),
    ('${R.collectNoAddr}', '${O.collectNoAddr}', 'returning', 'collect', NULL, ${at(8)}, ${at(-20)}, NULL, NULL),
    ('${R.collectSoon}', '${O.collectSoon}', 'returning', 'collect', NULL, ${at(8)}, ${at(-20)}, '12 Elm St', NULL);
  INSERT INTO public.declutter_handovers VALUES
    ('${O.noShow}', ${at(-14)}, ${at(10)}),
    ('${O.noShowAnswered}', ${at(-14)}, ${at(10)}),
    ('${O.noShowSeed}', ${at(-14)}, ${at(10)});
  INSERT INTO public.declutter_problems (order_id, status) VALUES ('${O.noShowAnswered}', 'open');
`);
check(await db.query(`SELECT public.declutter_return_backstop_at(r) = ${at(8)} AS ok FROM public.declutter_refund_requests r WHERE r.id = '${R.dropNoPhoto}'`)
  .then((r) => r.rows[0].ok), "setup: the drop-off's backstop is its return_by, 8 hours out");

const sent = (await db.query(`SELECT public.sweep_needs_you_reminders('${NOW}'::timestamptz) AS n`)).rows[0].n;
const rows = (await db.query(`SELECT user_id, title, link, declutter_ref, read FROM public.notifications ORDER BY created_at, title`)).rows;
const find = (user, title, refOrLink) => rows.find((n) => n.user_id === user && n.title === title && (!refOrLink || (n.link ?? "").includes(refOrLink)));
console.log(`sent ${sent}; defects ${(await db.query("SELECT count(*)::int n FROM public.defects")).rows[0].n}`);

// DEC-461
const offerN = find(SELLER, "Answer the offer");
check(offerN?.link === `/declutter?tab=selling&offer=${O.offer}`, "DEC-461 the offer reminder opens that offer", offerN?.link);
check(offerN?.declutter_ref === O.offer, "DEC-461 the offer reminder carries the offer as its ref", offerN?.declutter_ref);
const ref1 = rows.filter((n) => n.title === "Answer the refund request");
check(ref1.length === 2, "setup: two refund-request reminders", ref1.length);
check(ref1.every((n) => n.link === `/declutter?tab=selling&order=${n.link?.split("order=")[1]}`)
  && ref1.some((n) => n.link?.endsWith(O.refundOpen)) && ref1.some((n) => n.link?.endsWith(O.refundOpen2)),
  "DEC-461 each refund reminder opens its OWN order", ref1.map((n) => n.link));
check(ref1.some((n) => n.declutter_ref === R.open), "DEC-461 the refund reminder carries the request as its ref", ref1.map((n) => n.declutter_ref));

// DEC-242
const ns = rows.filter((n) => n.title === "Answer the no-show report");
check(ns.length === 1 && ns[0].user_id === SELLER && ns[0].link === `/declutter?tab=selling&order=${O.noShow}`,
  "DEC-242 the seller is reminded to answer the no-show report, on that order", ns.map((n) => n.link));
check(!ns.some((n) => (n.link ?? "").includes(O.noShowAnswered)) && !ns.some((n) => (n.link ?? "").includes(O.noShowSeed)),
  "DEC-242 never once answered (open problem), never on a test order");
check(!!find(BUYER, "Bring the item back", O.dropNoPhoto), "DEC-242 the buyer is reminded to bring it back (no photo yet)");
check(!!find(SELLER, "Confirm the return", O.dropped), "DEC-242 the seller is reminded to confirm a dropped-off return");
check(!!find(BUYER, "Send your return address", O.collectNoAddr), "DEC-242 the buyer is reminded to send the collect address");
check(!!find(SELLER, "Pick up the return", O.collectSoon), "DEC-242 the seller is reminded to collect the return");
check(!rows.some((n) => n.user_id === SELLER && (n.link ?? "").includes(O.dropNoPhoto)), "DEC-242 the seller hears nothing while the buyer still owes the drop-off");

// Retirement (DEC-461; DEC-242's return step).
await db.exec(`UPDATE public.declutter_offers SET status = 'accepted' WHERE id = '${O.offer}'`);
await db.exec(`UPDATE public.declutter_refund_requests SET status = 'returning' WHERE id = '${R.open}'`);
await db.exec(`UPDATE public.declutter_refund_requests SET return_dropped_off_at = '${NOW}' WHERE id = '${R.dropNoPhoto}'`);
const readOf = async (ref, title) => (await db.query(`SELECT read FROM public.notifications WHERE declutter_ref = $1 AND title = $2`, [ref, title])).rows[0]?.read;
check((await readOf(O.offer, "Answer the offer")) === true, "DEC-461 the offer reminder turns read once the offer is answered");
check((await readOf(R.open, "Answer the refund request")) === true, "DEC-461 the refund reminder turns read once the request moves on");
check((await readOf(R.dropNoPhoto, "Bring the item back")) === true, "DEC-242 the bring-it-back reminder turns read once the photo is in");
check((await readOf(R.open2, "Answer the refund request")) === false, "control: the other request's reminder stays unread");
// DEC-242 review: the seller answers the no-show report (an open problem; the order stays 'paid', so the order's
// status trigger never fires). The no-show answer reminder turns read; the order's other notices are left alone.
await db.exec(`INSERT INTO public.notifications (user_id, type, title, declutter_ref, message)
  VALUES ('${SELLER}', 'declutter_pickups', 'Buyer paid', '${O.noShow}', 'control')`);
check((await readOf(O.noShow, "Answer the no-show report")) === false, "setup: the no-show answer reminder is unread before the answer");
await db.exec(`INSERT INTO public.declutter_problems (order_id, status) VALUES ('${O.noShow}', 'open')`);
check((await readOf(O.noShow, "Answer the no-show report")) === true, "DEC-242 the no-show answer reminder turns read once the seller answers");
check((await readOf(O.noShow, "Buyer paid")) === false, "control: the order's other notice stays unread");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

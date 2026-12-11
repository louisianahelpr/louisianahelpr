#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-94: 20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql,
 * applied 3x for replay-safety.
 *
 *   node src/test/pglite/fixQueueQ494.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ494.pglite.mjs  # RED: the bodies before it
 *
 *   DEC-086  a saver offer / auto-liker offer that runs out tells the saver "The seller's offer on X ended." and sends
 *            the seller nothing per saver; an ordinary counteroffer still tells both sides as before.
 *   DEC-500  an accepted, unpaid line whose buyer is out (3 strikes or a ban) closes with no strike, the item goes
 *            back up and both sides are told; a buyer who is not out still gets the missed_checkout strike.
 *   DEC-088  Buy now by a buyer with their own open offer: their offer closes with the hold (reopens if it lapses) but
 *            they get no "on hold for another buyer" notice, and declutter_my_offers reads it as 'own_hold'; another
 *            buyer's offer still gets the notice and reads 'hold'.
 *
 * Real: declutter_deadline_sweep, declutter_take_item, declutter_my_offers (newest before this migration, or this
 * migration's), declutter_reopen_voided_offers. Stubbed (said below): notify (writes the row), give_strike (a row),
 * declutter_member_out (a stub table), names/price/hold helpers, the review-reminder and block helpers.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql");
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

const SELLER = "c0000000-0000-4000-8000-000000000001";
const SAVER = "c0000000-0000-4000-8000-000000000002";
const LIKER = "c0000000-0000-4000-8000-000000000003";
const BUYER = "c0000000-0000-4000-8000-000000000004";
const OUT = "c0000000-0000-4000-8000-000000000005";
const OK = "c0000000-0000-4000-8000-000000000006";
const TAKER = "c0000000-0000-4000-8000-000000000007";
const OTHER = "c0000000-0000-4000-8000-000000000008";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  current_price_cents int DEFAULT 500, status text DEFAULT 'live', updated_at timestamptz DEFAULT now(), is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_item_private (item_id uuid, floor_price_cents int);
CREATE TABLE public.declutter_wanted (id uuid PRIMARY KEY, user_id uuid, status text);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, close_reason text, closed_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, buyer_id uuid,
  seller_id uuid, status text DEFAULT 'in_cart', closed_at timestamptz, price_cents int DEFAULT 500, source text DEFAULT 'offer',
  offer_id uuid, swap_id uuid, checkout_by timestamptz DEFAULT now() + interval '20 hours', created_at timestamptz DEFAULT now(),
  reminded_24h_at timestamptz, reminded_2h_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, item_id uuid,
  status text DEFAULT 'open', respond_by timestamptz DEFAULT now() + interval '48 hours', awaiting text, closed_at timestamptz,
  updated_at timestamptz DEFAULT now(), wanted_id uuid, amount_cents int DEFAULT 400, counter_count int DEFAULT 0,
  voided_by_line uuid, close_reason text, saver_offer_id uuid, auto_liker boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_handover_talks (buyer_id uuid, seller_id uuid, opened_at timestamptz, closed_at timestamptz, expires_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
-- Stub-only tables: the strikes given, the members who are out of Declutter, cron defects.
CREATE TABLE public.stub_strikes (user_id uuid, reason text, line_id uuid);
CREATE TABLE public.stub_out (user_id uuid);
CREATE TABLE public.stub_defects (job text, ref text, err text);

CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, ty, ti, m, l) $$;
CREATE FUNCTION public.declutter_notify_strict(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ SELECT public.declutter_notify(u, ty, ti, m, l, oth) $$;
CREATE FUNCTION public.declutter_give_strike(u uuid, s text, r text, i uuid, why text, line uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.stub_strikes VALUES (u, r, line) $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.stub_out WHERE user_id = u) $$;
CREATE FUNCTION public.log_cron_defect(j text, r text, e text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.stub_defects VALUES (j, r, e) $$;
CREATE FUNCTION public.member_display_name(n text, x text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql AS $$ SELECT coalesce(nullif(btrim(n), ''), x) $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_pair_talking(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_pair_needs_talk(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_end_swap(s uuid, u uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_end_line_across_block(l uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_review_reminders() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_price_text(c integer) RETURNS text LANGUAGE sql AS $$ SELECT '$' || to_char(c / 100.0, 'FM999990.00') $$;
CREATE FUNCTION public.declutter_buyer_fee_cents(c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_hold_length(c integer, s text) RETURNS interval LANGUAGE sql AS $$ SELECT CASE WHEN s = 'buy' THEN interval '30 minutes' ELSE interval '24 hours' END $$;
CREATE FUNCTION public.continue_day_label(d date, t time) RETURNS text LANGUAGE sql AS $$ SELECT 'soon' $$;
CREATE FUNCTION public.declutter_notice_ref(l uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_free_hold_charge_words(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT '' $$;
`);
await db.exec(cut("20261101032626_declutter_checkout_page_inside_hold.sql", "declutter_reopen_voided_offers"));
// The bodies before this migration.
await db.exec(cut("20261209150000_declutter_review_asks_and_block_ends_waiting_sales.sql", "declutter_deadline_sweep"));
await db.exec(cut("20261209210000_q4_53_declutter_offers_bundles_recheck.sql", "declutter_take_item"));
await db.exec(cut("20261209210000_q4_53_declutter_offers_bundles_recheck.sql", "declutter_my_offers"));

let applied = 0;
if (!skip) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
await db.exec(`INSERT INTO public.profiles VALUES ('${SELLER}', 'Sam S.'), ('${SAVER}', 'Ann A.'), ('${LIKER}', 'Lee L.'),
  ('${BUYER}', 'Bea B.'), ('${OUT}', 'Oz O.'), ('${OK}', 'Kay K.'), ('${TAKER}', 'Tia T.'), ('${OTHER}', 'Ole O.');`);
const notes = (user) => q(`SELECT title, message FROM public.notifications WHERE user_id = $1 ORDER BY title, message`, [user]);
const item = async (title, status = "live") => (await one(`INSERT INTO public.declutter_items (seller_id, title, status) VALUES ($1, $2, $3) RETURNING id`, [SELLER, title, status])).id;

// ── DEC-086: saver / auto-liker offers run out ──
const lamp = await item("Lamp");
const send = "c1000000-0000-4000-8000-000000000001";
await q(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, awaiting, respond_by, saver_offer_id) VALUES ($1, $2, $3, 'buyer', now() - interval '1 minute', $4)`, [SAVER, SELLER, lamp, send]);
await q(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, awaiting, respond_by, auto_liker) VALUES ($1, $2, $3, 'buyer', now() - interval '1 minute', true)`, [LIKER, SELLER, lamp]);
// An ordinary counteroffer (the buyer offered, the seller countered) keeps the old notices.
const desk = await item("Desk");
await q(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, awaiting, counter_count, respond_by) VALUES ($1, $2, $3, 'buyer', 1, now() - interval '1 minute')`, [BUYER, SELLER, desk]);
await q(`SELECT public.declutter_deadline_sweep()`);
const sellerNotes = await notes(SELLER);
check("[fix] DEC-086: the seller gets no per-saver 'did not answer your counteroffer' notice",
  !sellerNotes.some((n) => /Lamp/.test(n.message)), JSON.stringify(sellerNotes));
const saverNote = (await notes(SAVER))[0];
check("[fix] DEC-086: the saver is told the seller's offer ended (never 'You did not answer the counteroffer')",
  saverNote?.title === "Offer ended" && saverNote?.message === 'The seller\'s offer on "Lamp" ended. Nothing was charged.', JSON.stringify(saverNote));
const likerNote = (await notes(LIKER))[0];
check("[fix] DEC-086: a new liker's auto offer reads the same", likerNote?.message === 'The seller\'s offer on "Lamp" ended. Nothing was charged.', JSON.stringify(likerNote));
check("DEC-086 (kept): an ordinary counteroffer still tells the seller who did not answer",
  sellerNotes.some((n) => n.message === 'Bea B. did not answer your counteroffer on "Desk" within 48 hours, so it closed.'), JSON.stringify(sellerNotes));
check("DEC-086 (kept): and the buyer that they did not answer it",
  (await notes(BUYER)).some((n) => n.message === 'You did not answer the counteroffer on "Desk" within 48 hours, so it closed.'));
check("DEC-086 (kept): every run-out offer is still expired with its event",
  (await one(`SELECT count(*)::int AS n FROM public.declutter_offers WHERE status = 'expired'`)).n === 3
  && (await one(`SELECT count(*)::int AS n FROM public.declutter_offer_events WHERE action = 'expire'`)).n === 3);

// ── DEC-500: a buyer who is out of Declutter when an accepted offer's checkout ends ──
await db.exec(`DELETE FROM public.notifications`);
const chair = await item("Chair", "reserved");
const rug = await item("Rug", "reserved");
await db.exec(`INSERT INTO public.stub_out VALUES ('${OUT}')`);
const outLine = (await one(`INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, checkout_by) VALUES ($1, $2, $3, now() - interval '1 hour') RETURNING id`, [chair, OUT, SELLER])).id;
const okLine = (await one(`INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, checkout_by) VALUES ($1, $2, $3, now() - interval '1 hour') RETURNING id`, [rug, OK, SELLER])).id;
const res = (await one(`SELECT public.declutter_deadline_sweep() AS r`)).r;
check("[fix] DEC-500: a buyer the app refused at checkout (3 strikes or a ban) gets no missed_checkout strike",
  !(await q(`SELECT 1 FROM public.stub_strikes WHERE user_id = $1`, [OUT])).length, JSON.stringify(await q(`SELECT * FROM public.stub_strikes`)));
check("[fix] DEC-500: their line closes as missed and the item goes back up",
  (await one(`SELECT status FROM public.declutter_cart_items WHERE id = $1`, [outLine])).status === "missed"
  && (await one(`SELECT status FROM public.declutter_items WHERE id = $1`, [chair])).status === "live");
const outNote = (await notes(OUT))[0];
check("[fix] DEC-500: the buyer is told checkout closed with no strike",
  outNote?.message === 'Declutter is paused on your account, so checkout for "Chair" closed. You were not charged and this adds no strike.', JSON.stringify(outNote));
check("[fix] DEC-500: the seller is told it is back up, without the buyer's reason",
  (await notes(SELLER)).some((n) => n.title === "Sale closed" && n.message === 'The buyer can\'t check out right now, so "Chair" is back up for sale.'));
check("[fix] DEC-500: the sweep counts it", res?.buyer_out_without_strike === 1, JSON.stringify(res));
check("DEC-500 (kept): a buyer who is not out still gets the missed_checkout strike",
  (await q(`SELECT 1 FROM public.stub_strikes WHERE user_id = $1 AND reason = 'missed_checkout' AND line_id = $2`, [OK, okLine])).length === 1);

// ── DEC-088: Buy now by a buyer who has their own open offer ──
await db.exec(`DELETE FROM public.notifications`);
const vase = await item("Vase");
const mine = (await one(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, awaiting) VALUES ($1, $2, $3, 'seller') RETURNING id`, [TAKER, SELLER, vase])).id;
const theirs = (await one(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, awaiting) VALUES ($1, $2, $3, 'seller') RETURNING id`, [OTHER, SELLER, vase])).id;
const line = (await one(`SELECT public.declutter_take_item($1, $2, 500, 'buy', NULL) AS l`, [vase, TAKER])).l;
const takerNotes = await notes(TAKER);
check("[fix] DEC-088: the buyer who took it is never told it is 'on hold for another buyer'",
  !takerNotes.some((n) => n.title === "Item on hold for another buyer"), JSON.stringify(takerNotes));
check("DEC-088 (kept): another buyer's offer still gets the hold notice",
  (await notes(OTHER)).some((n) => n.title === "Item on hold for another buyer"));
const mineRow = await one(`SELECT status, voided_by_line FROM public.declutter_offers WHERE id = $1`, [mine]);
check("DEC-088 (kept): the taker's own offer still closes with the hold, so it reopens if the hold lapses",
  mineRow.status === "voided" && mineRow.voided_by_line === line, JSON.stringify(mineRow));
await db.exec(`SET request.jwt.claim.sub = '${TAKER}'`);
const myRow = (await q(`SELECT offer_id, close_reason FROM public.declutter_my_offers()`)).find((r) => r.offer_id === mine);
check("[fix] DEC-088: the taker's offer card reads 'own_hold', never 'went to someone else' / 'on hold for another buyer'",
  myRow?.close_reason === "own_hold", JSON.stringify(myRow));
await db.exec(`SET request.jwt.claim.sub = '${OTHER}'`);
const otherRow = (await q(`SELECT offer_id, close_reason FROM public.declutter_my_offers()`)).find((r) => r.offer_id === theirs);
check("DEC-088 (kept): the other buyer's card still reads 'hold'", otherRow?.close_reason === "hold", JSON.stringify(otherRow));
await db.exec(`RESET request.jwt.claim.sub`);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for 20261209150000_declutter_review_asks_and_block_ends_waiting_sales.sql and
 * 20261210130000_q4_34_review_asks_on_the_newest_handover.sql and
 * 20261210200527_q4_34_block_preview_free_and_seller_review_links.sql (fix queue 12-03, Q4-34).
 *
 *   node src/test/pglite/q434ReviewAsksAndBlockSales.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q434ReviewAsksAndBlockSales.pglite.mjs # RED: the bodies before it
 *   REVIEW_MIGRATION=skip node src/test/pglite/q434ReviewAsksAndBlockSales.pglite.mjs # RED: without 20261210200527 only
 *
 * Q4-34 review (20261210200527): declutter_block_preview marks a free claim (is_free), so the sheet never tells a giver
 *   the claimer still has to pay; the seller's and giver's "Handover done" links open the order's review sheet.
 *
 * DEC-496 part 2: the seller's "Handover done" notice asks for a review (paid and free); the deadline sweep sends one
 *   review ask 7 days after the handover to a side that hasn't reviewed, once, and never to a test member, a blocked
 *   pair, a sale refunded in full, or past day 14.
 * DEC-501: a seller who blocks the buyer of an accepted, unpaid sale ends it at once (the sweep's seller_blocked
 *   outcome, strike included); a buyer who blocks the seller has the line taken out of the cart with no strike, and a
 *   line left for the sweep (Stripe page open) gets no missed_checkout strike either. declutter_block_preview tells
 *   the caller their own waiting sales with the other person and nobody else's. A trade line is left alone.
 *
 * Real: declutter_deadline_sweep, declutter_complete_handover, declutter_names_hidden, declutter_order_items_named,
 * declutter_reopen_voided_offers (each the newest definition before this migration, or this migration's). Stubbed
 * (said in the SQL below): declutter_notify / declutter_notify_strict (write the row as given), declutter_give_strike
 * (writes a strike row), log_cron_defect, is_test_member, member_display_name, declutter_full_refund_cents,
 * declutter_pair_talking / declutter_pair_needs_talk (false), declutter_seller_out (false), feature_enabled_for_user
 * (true), declutter_new_handover_code, the manager-share and fee-debt helpers (0), declutter_delivery_tip_open (false).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261209150000_declutter_review_asks_and_block_ends_waiting_sales.sql");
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

const SELLER = "b0000000-0000-4000-8000-000000000001";
const BUYER = "b0000000-0000-4000-8000-000000000002";
const BUYER2 = "b0000000-0000-4000-8000-000000000003";
const TESTER = "b0000000-0000-4000-8000-000000000004";
const SELLER2 = "b0000000-0000-4000-8000-000000000005";
const BUYER3 = "b0000000-0000-4000-8000-000000000006";
const SELLER3 = "b0000000-0000-4000-8000-000000000007";
const BUYER4 = "b0000000-0000-4000-8000-000000000008";
const STRANGER = "b0000000-0000-4000-8000-000000000009";
const SELLER5 = "b0000000-0000-4000-8000-00000000000a";
const BUYER5 = "b0000000-0000-4000-8000-00000000000b";
const NONAME = "b0000000-0000-4000-8000-00000000000c";
const SELLER6 = "b0000000-0000-4000-8000-00000000000d";
const BUYER6 = "b0000000-0000-4000-8000-00000000000e";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, stripe_account_id text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  current_price_cents int DEFAULT 500, status text DEFAULT 'live', updated_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, status text,
  close_reason text, closed_at timestamptz, handed_over_at timestamptz, is_seed boolean DEFAULT false, paid_with text,
  handover text DEFAULT 'pickup', items_cents int DEFAULT 500, delivery_cents int DEFAULT 0, stripe_checkout_session_id text,
  checkout_page_open_until timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, buyer_id uuid,
  seller_id uuid, status text DEFAULT 'in_cart', closed_at timestamptz, price_cents int DEFAULT 500, source text DEFAULT 'offer',
  swap_id uuid, checkout_by timestamptz DEFAULT now() + interval '20 hours', created_at timestamptz DEFAULT now(),
  reminded_24h_at timestamptz, reminded_2h_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, item_id uuid,
  status text, respond_by timestamptz, awaiting text, closed_at timestamptz, updated_at timestamptz, wanted_id uuid,
  amount_cents int, voided_by_line uuid);
CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
CREATE TABLE public.declutter_handover_talks (buyer_id uuid, seller_id uuid, opened_at timestamptz, closed_at timestamptz, expires_at timestamptz);
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_id uuid, reviewee_id uuid,
  reviewer_side text, stars smallint, UNIQUE (order_id, reviewer_side));
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_cents int);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, status text, refund_id uuid);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, confirmed_at timestamptz, confirmed_by text);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, seller_id uuid,
  items_cents int, delivery_cents int, manager_share_cents int, debt_cents int, amount_cents int, status text);
CREATE TABLE public.declutter_order_manager_shares (order_id uuid, grant_id uuid, manager_id uuid, share_type text, share_pct int);
-- Only for the row types complete_handover declares (a pickup order never reads them).
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, status text, stuck_stage text);
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
-- Stub-only (not real tables): the p_other each notice got, the strikes given, the cron defects filed.
CREATE TABLE public.stub_notify_other (notification_id uuid, other uuid);
CREATE TABLE public.stub_strikes (user_id uuid, side text, reason text, item_id uuid, line_id uuid);
CREATE TABLE public.stub_defects (job text, ref text, err text);
CREATE TABLE public.stub_end_swap (swap_id uuid);

CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ WITH n AS (INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, ty, ti, m, l) RETURNING id)
        INSERT INTO public.stub_notify_other (notification_id, other) SELECT id, oth FROM n $$;
CREATE FUNCTION public.declutter_notify_strict(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ SELECT public.declutter_notify(u, ty, ti, m, l, oth) $$;
CREATE FUNCTION public.declutter_give_strike(u uuid, s text, r text, i uuid, why text, line uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.stub_strikes VALUES (u, s, r, i, line) $$;
CREATE FUNCTION public.log_cron_defect(j text, r text, e text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.stub_defects VALUES (j, r, e) $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION public.member_display_name(n text, x text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql AS $$ SELECT coalesce(nullif(btrim(n), ''), x) $$;
CREATE FUNCTION public.declutter_full_refund_cents(o uuid) RETURNS integer LANGUAGE sql AS $$ SELECT coalesce((SELECT sum(price_cents)::int FROM public.declutter_cart_items WHERE order_id = o), 0) $$;
CREATE FUNCTION public.declutter_pair_talking(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_pair_needs_talk(b uuid, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_end_swap(s uuid, u uuid) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.stub_end_swap VALUES (s) $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
CREATE FUNCTION public.declutter_manager_share_cents(o uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_consume_fee_debt(u uuid, k text, c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_manager_first_name(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'M' $$;
CREATE FUNCTION public.declutter_delivery_tip_open(o uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
await db.exec(cut("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "declutter_names_hidden"));
await db.exec(cut("20261028210552_declutter_sale_notices_name_inline.sql", "declutter_order_items_named"));
await db.exec(cut("20261101032626_declutter_checkout_page_inside_hold.sql", "declutter_reopen_voided_offers"));
// The bodies before this migration.
await db.exec(cut("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "declutter_deadline_sweep"));
await db.exec(cut("20261120184430_declutter_no_id_no_setup_fee.sql", "declutter_complete_handover"));

let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(NEW);
    applied++;
  }
}
// Q4-54 (20261209213000) restated declutter_complete_handover after this migration from the older body, so the replay
// runs it next, then 20261210130000 puts the two review asks back on top of it (that file is part of this proof).
await db.exec(cut("20261209213000_q4_54_enjoy_notice_opens_the_review.sql", "declutter_complete_handover"));
const NEWEST = read("20261210130000_q4_34_review_asks_on_the_newest_handover.sql");
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEWEST);
// The Q4-34 review migration restates declutter_complete_handover and declutter_block_preview on top of both.
const REVIEW = read("20261210200527_q4_34_block_preview_free_and_seller_review_links.sql");
const skipReview = skip || process.env.REVIEW_MIGRATION === "skip";
if (process.env.REVIEW_MIGRATION === "skip") console.log("REVIEW_MIGRATION=skip: running WITHOUT 20261210200527 (expect FAILs)");
if (!skipReview) for (let i = 0; i < 3; i++) await db.exec(REVIEW);
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);
await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
  GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO authenticated;`);

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
await db.exec(`INSERT INTO public.profiles (user_id, full_name, stripe_account_id) VALUES
  ('${SELLER}', 'Sam S.', 'acct_1'), ('${BUYER}', 'Bea B.', NULL), ('${BUYER2}', 'Cal C.', NULL), ('${TESTER}', 'Tess T.', NULL), ('${SELLER2}', 'Dee D.', NULL),
  ('${BUYER3}', 'Eve E.', NULL), ('${SELLER3}', 'Fay F.', NULL), ('${BUYER4}', 'Gus G.', NULL), ('${STRANGER}', 'Hal H.', NULL),
  ('${SELLER5}', 'Ida I.', NULL), ('${BUYER5}', 'Jo J.', NULL), ('${NONAME}', NULL, NULL), ('${SELLER6}', 'Kit K.', NULL),
  ('${BUYER6}', 'Lou L.', NULL);`);

/** A paid or free order with one line of an item, handed over `days` ago (or paid and waiting). */
async function order({ seller, buyer, title, status = "handed_over", days = 0, free = false }) {
  const it = await one(`INSERT INTO public.declutter_items (seller_id, title, status) VALUES ($1, $2, 'sold') RETURNING id`, [seller, title]);
  const o = await one(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at, paid_with)
    VALUES ($1, $2, $3, CASE WHEN $3 = 'handed_over' THEN now() - make_interval(days => $4) END, $5) RETURNING id`,
    [seller, buyer, status, days, free ? "free" : "card"]);
  await q(`INSERT INTO public.declutter_cart_items (order_id, item_id, buyer_id, seller_id, status, price_cents)
    VALUES ($1, $2, $3, $4, 'paid', $5)`, [o.id, it.id, buyer, seller, free ? 0 : 500]);
  return o.id;
}
const notes = async (user, title) => q(`SELECT title, message, link FROM public.notifications WHERE user_id = $1 AND ($2::text IS NULL OR title = $2) ORDER BY title`, [user, title ?? null]);

// ── DEC-496 part 2: the handover notice ──
const paid = await order({ seller: SELLER, buyer: BUYER, title: "Oak desk", status: "paid" });
await q(`SELECT public.declutter_complete_handover($1, 'code')`, [paid]);
const hd = (await notes(SELLER, "Handover done"))[0]?.message ?? "";
check("DEC-496: the seller's Handover done ends with the review ask",
  hd === 'The handover of "Oak desk" is done. We send your $5.00 once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', hd);
const hdLink = (await notes(SELLER, "Handover done"))[0]?.link ?? "";
check("DEC-496 review: the seller's Handover done opens this order's review sheet",
  hdLink === `/declutter?tab=selling&order=${paid}&review=1`, hdLink);
check("DEC-496: the payout row is unchanged ($5.00 pending)",
  (await one(`SELECT amount_cents, status FROM public.declutter_payouts WHERE order_id = $1`, [paid]))?.amount_cents === 500);
const free = await order({ seller: SELLER2, buyer: BUYER2, title: "Lamp", status: "paid", free: true });
await db.exec(`UPDATE public.declutter_orders SET items_cents = 0 WHERE id = '${free}'`);
await q(`SELECT public.declutter_complete_handover($1, 'code')`, [free]);
const fd = (await notes(SELLER2, "Handover done"))[0]?.message ?? "";
check("DEC-496: the giver's Handover done asks for a review too",
  fd === 'Thank you for giving away "Lamp". It has a new home. Leave them a review.', fd);
const fdLink = (await notes(SELLER2, "Handover done"))[0]?.link ?? "";
check("DEC-496 review: the giver's Handover done opens this order's review sheet",
  fdLink === `/declutter?tab=selling&order=${free}&review=1`, fdLink);
const fb = (await notes(BUYER2, "Enjoy your item"))[0]?.link ?? "";
check("DEC-496: Q4-54's review link on the buyer's Enjoy your item is kept", fb === `/declutter?tab=buying&order=${free}&review=1`, fb);
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.stub_notify_other;`);

// ── DEC-496 part 2: the day-7 ask ──
const due = await order({ seller: SELLER, buyer: BUYER, title: "Chair", days: 8 });
await q(`INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars) VALUES ($1, $2, $3, 'buyer', 5)`, [due, BUYER, SELLER]);
const early = await order({ seller: SELLER, buyer: BUYER, title: "Rug", days: 3 });
const late = await order({ seller: SELLER, buyer: BUYER, title: "Vase", days: 15 });
const tester = await order({ seller: SELLER, buyer: TESTER, title: "Test thing", days: 8 });
const refunded = await order({ seller: SELLER3, buyer: BUYER4, title: "Mirror", days: 8 });
const rf = await one(`INSERT INTO public.declutter_refunds (refund_cents) VALUES (500) RETURNING id`);
await q(`INSERT INTO public.declutter_refund_requests (order_id, status, refund_id) VALUES ($1, 'agreed', $2)`, [refunded, rf.id]);
const blockedPair = await order({ seller: SELLER2, buyer: BUYER3, title: "Shelf", days: 8 });
await q(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BUYER3, SELLER2]);
const bothDue = await order({ seller: SELLER5, buyer: BUYER5, title: "Bike", days: 9 });
const noName = await order({ seller: NONAME, buyer: BUYER2, title: "Stool", days: 8 });

for (let i = 0; i < 3; i++) await q(`SELECT public.declutter_deadline_sweep()`);
const asks = await q(`SELECT user_id, message, link FROM public.notifications WHERE title = 'How did the handover go?' ORDER BY user_id, link`);
const sellerAsk = asks.filter((a) => a.user_id === SELLER);
check("DEC-496: the seller who hasn't reviewed is asked once, 7 days after the handover",
  sellerAsk.length === 1 && sellerAsk[0].message === 'Leave Bea B. a review for "Chair". Reviews close 14 days after the handover.'
  && sellerAsk[0].link === `/declutter?tab=selling&order=${due}&review=1`, JSON.stringify(sellerAsk));
check("DEC-496: the buyer who already reviewed is not asked", !asks.some((a) => a.user_id === BUYER), JSON.stringify(asks));
check("DEC-496: both sides of an order with no reviews are asked, once each",
  asks.filter((a) => a.user_id === SELLER5).length === 1 && asks.filter((a) => a.user_id === BUYER5).length === 1
  && asks.find((a) => a.user_id === BUYER5)?.link === `/declutter?tab=buying&order=${bothDue}&review=1`, JSON.stringify(asks));
check("DEC-496: no ask before day 7, past day 14, to a test member's pair, a refunded sale or a blocked pair",
  !asks.some((a) => [early, late, tester, refunded, blockedPair].some((id) => a.link.includes(id))), JSON.stringify(asks.map((a) => a.link)));
const noNameAsk = asks.find((a) => a.user_id === BUYER2 && a.link.includes(noName));
check("DEC-496 review: no name on file reads 'the seller', not 'A neighbor' mid-sentence",
  noNameAsk?.message === 'Leave the seller a review for "Stool". Reviews close 14 days after the handover.', JSON.stringify(noNameAsk));
const noNameSeller = asks.find((a) => a.user_id === NONAME && a.link.includes(noName));
check("DEC-496 review: the nameless seller's own ask still names the buyer",
  noNameSeller?.message === 'Leave Cal C. a review for "Stool". Reviews close 14 days after the handover.', JSON.stringify(noNameSeller));
check("DEC-496: nothing filed as a cron defect", (await q(`SELECT * FROM public.stub_defects`)).length === 0,
  JSON.stringify(await q(`SELECT * FROM public.stub_defects`)));
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.stub_notify_other; DELETE FROM public.user_blocks;`);

// ── DEC-501: blocks across an accepted, unpaid sale ──
/** An accepted offer waiting at checkout, with its order; `page` opens its Stripe page now. */
async function waiting({ seller, buyer, title, page = false, swap = false, swapId = "c0000000-0000-4000-8000-000000000001", cents = 500 }) {
  const it = await one(`INSERT INTO public.declutter_items (seller_id, title, status) VALUES ($1, $2, 'reserved') RETURNING id`, [seller, title]);
  const o = await one(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, stripe_checkout_session_id, checkout_page_open_until)
    VALUES ($1, $2, 'awaiting_payment', $3, $4) RETURNING id`, [seller, buyer, page ? "cs_test_1" : null, page ? new Date(Date.now() + 20 * 60000).toISOString() : null]);
  const l = await one(`INSERT INTO public.declutter_cart_items (order_id, item_id, buyer_id, seller_id, swap_id, price_cents)
    VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [o.id, it.id, buyer, seller, swap ? swapId : null, cents]);
  return { item: it.id, order: o.id, line: l.id };
}
const state = async (w) => one(`SELECT c.status AS line, o.status AS ord, o.close_reason, i.status AS item
  FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id OR (c.order_id IS NULL AND o.id = $2)
  JOIN public.declutter_items i ON i.id = c.item_id WHERE c.id = $1`, [w.line, w.order]);

// Preview first (before any block): the caller's own waiting sales only.
const sb = await waiting({ seller: SELLER, buyer: BUYER, title: "Desk lamp" });
const trade = await waiting({ seller: SELLER, buyer: BUYER, title: "Trade rug", swap: true });
const asUser = async (uid, fn) => {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`); }
};
const prevSeller = await asUser(SELLER, () => q(`SELECT title, my_side, is_free FROM public.declutter_block_preview($1)`, [BUYER])).catch((e) => e.message);
check("DEC-501: the preview tells the seller their waiting sale (not the trade), marked not free",
  Array.isArray(prevSeller) && prevSeller.length === 1 && prevSeller[0].title === "Desk lamp" && prevSeller[0].my_side === "seller"
  && prevSeller[0].is_free === false, JSON.stringify(prevSeller));
// DEC-501 review: a free claim (price 0) waiting for pickup is marked is_free, for the giver and the claimer.
const freeClaim = await waiting({ seller: SELLER2, buyer: BUYER2, title: "Free lamp", cents: 0 });
const prevGiver = await asUser(SELLER2, () => q(`SELECT title, my_side, is_free FROM public.declutter_block_preview($1)`, [BUYER2])).catch((e) => e.message);
check("DEC-501 review: the preview marks a free claim is_free for the giver",
  Array.isArray(prevGiver) && prevGiver.length === 1 && prevGiver[0].title === "Free lamp" && prevGiver[0].my_side === "seller"
  && prevGiver[0].is_free === true, JSON.stringify(prevGiver));
const prevClaimer = await asUser(BUYER2, () => q(`SELECT my_side, is_free FROM public.declutter_block_preview($1)`, [SELLER2])).catch((e) => e.message);
check("DEC-501 review: ...and for the claimer",
  Array.isArray(prevClaimer) && prevClaimer.length === 1 && prevClaimer[0].my_side === "buyer" && prevClaimer[0].is_free === true, JSON.stringify(prevClaimer));
const prevAcl = await one(`SELECT has_function_privilege('anon', 'public.declutter_block_preview(uuid)', 'EXECUTE') AS anon_x,
  has_function_privilege('authenticated', 'public.declutter_block_preview(uuid)', 'EXECUTE') AS auth_x`).catch((e) => ({ error: e.message }));
check("DEC-501 review: the re-created preview keeps its grants (authenticated yes, anon no)",
  prevAcl?.anon_x === false && prevAcl?.auth_x === true, JSON.stringify(prevAcl));
await q(`UPDATE public.declutter_cart_items SET status = 'removed' WHERE id = $1`, [freeClaim.line]);
const prevBuyer = await asUser(BUYER, () => q(`SELECT title, my_side FROM public.declutter_block_preview($1)`, [SELLER])).catch((e) => e.message);
check("DEC-501: the preview tells the buyer the same sale as theirs",
  Array.isArray(prevBuyer) && prevBuyer.length === 1 && prevBuyer[0].my_side === "buyer", JSON.stringify(prevBuyer));
const prevStranger = await asUser(STRANGER, () => q(`SELECT title FROM public.declutter_block_preview($1)`, [SELLER])).catch((e) => e.message);
check("DEC-501: a stranger's preview shows nothing of the pair", Array.isArray(prevStranger) && prevStranger.length === 0, JSON.stringify(prevStranger));
const prevAnon = await asUser(null, () => q(`SELECT title FROM public.declutter_block_preview($1)`, [SELLER])).then(() => "no error", (e) => e.message);
check("DEC-501: the preview refuses a signed-out caller", prevAnon === "not_authenticated", prevAnon);

// Seller blocks the buyer: ended at once, the seller's strike, the buyer told no strike.
await q(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [SELLER, BUYER]);
const s1 = await state(sb);
check("DEC-501: seller blocks -> the sale ends now (line cancelled_by_seller, order seller_blocked, item withdrawn)",
  s1?.line === "cancelled_by_seller" && s1?.ord === "expired" && s1?.close_reason === "seller_blocked" && s1?.item === "withdrawn", JSON.stringify(s1));
const st1 = await q(`SELECT user_id, reason FROM public.stub_strikes`);
check("DEC-501: seller blocks -> the seller's cancelled_after_offers strike, none for the buyer",
  st1.length === 1 && st1[0].user_id === SELLER && st1[0].reason === "cancelled_after_offers", JSON.stringify(st1));
check("DEC-501: seller blocks -> the buyer is told not charged, no strike",
  (await notes(BUYER, "The seller cancelled"))[0]?.message === 'The seller cancelled the sale of "Desk lamp". You were not charged and you get no strike.');
check("DEC-501: a trade line between them is left for the sweep", (await state(trade))?.line === "in_cart", JSON.stringify(await state(trade)));
await db.exec(`DELETE FROM public.stub_strikes; DELETE FROM public.notifications; DELETE FROM public.stub_notify_other;`);

// Buyer blocks the seller: out of the cart, item back up, an offer the hold voided reopens, no strike.
const bb = await waiting({ seller: SELLER3, buyer: BUYER4, title: "Fern pot" });
await q(`INSERT INTO public.declutter_offers (buyer_id, seller_id, item_id, status, voided_by_line) VALUES ($1, $2, $3, 'voided', $4)`,
  [BUYER2, SELLER3, bb.item, bb.line]);
await q(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BUYER4, SELLER3]);
const s2 = await state(bb);
check("DEC-501: buyer blocks -> the line comes out of the cart, the order is superseded, the item is back up",
  s2?.line === "removed" && s2?.ord === "superseded" && s2?.item === "live", JSON.stringify(s2));
check("DEC-501: buyer blocks -> no strike for anyone", (await q(`SELECT * FROM public.stub_strikes`)).length === 0);
check("DEC-501: buyer blocks -> the seller is told it is back on sale",
  (await notes(SELLER3, "Back on sale"))[0]?.message === 'The buyer let "Fern pot" go before checking out. It\'s back on sale.');
check("DEC-501: buyer blocks -> another buyer's offer the hold voided is open again",
  (await one(`SELECT status FROM public.declutter_offers WHERE item_id = $1`, [bb.item]))?.status === "open");

// Buyer blocks while their Stripe page is open: left for now; at the deadline the sweep ends it with no strike.
const pg = await waiting({ seller: SELLER5, buyer: BUYER5, title: "Bike rack", page: true });
await q(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BUYER5, SELLER5]);
check("DEC-501: buyer blocks with the payment page open -> the line waits (a payment may still land)", (await state(pg))?.line === "in_cart");
await q(`UPDATE public.declutter_cart_items SET checkout_by = now() - interval '1 hour' WHERE id = $1`, [pg.line]);
await q(`UPDATE public.declutter_orders SET checkout_page_open_until = now() - interval '1 hour' WHERE id = $1`, [pg.order]);
await q(`SELECT public.declutter_deadline_sweep()`);
const st3 = await q(`SELECT user_id, reason FROM public.stub_strikes`);
check("DEC-501: at the deadline the sweep gives the buyer who blocked no missed_checkout strike", st3.length === 0, JSON.stringify(st3));
check("DEC-501: ...and takes the line out of the cart, item back up", (await state(pg))?.line === "removed" && (await state(pg))?.item === "live",
  JSON.stringify(await state(pg)));

// DEC-501 review: a trade line where the BUYER blocked the seller is not ended at block time, and at the deadline the
// sweep must still end it (missed, item back up, the whole trade ended), not skip it forever.
await db.exec(`DELETE FROM public.stub_strikes; DELETE FROM public.stub_end_swap;`);
const SWAP2 = "c0000000-0000-4000-8000-000000000002";
const tb = await waiting({ seller: SELLER6, buyer: BUYER6, title: "Trade lamp", swap: true, swapId: SWAP2, cents: 0 });
await q(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BUYER6, SELLER6]);
check("DEC-501 review: buyer blocks across a trade line -> left for the sweep at block time", (await state(tb))?.line === "in_cart",
  JSON.stringify(await state(tb)));
await q(`UPDATE public.declutter_cart_items SET checkout_by = now() - interval '1 hour' WHERE id = $1`, [tb.line]);
await q(`SELECT public.declutter_deadline_sweep()`);
const s4 = await state(tb);
check("DEC-501 review: at the deadline the sweep ends the buyer-blocked trade line (missed, item back up)",
  s4?.line === "missed" && s4?.item === "live", JSON.stringify(s4));
const swaps = await q(`SELECT swap_id FROM public.stub_end_swap`);
check("DEC-501 review: ...and ends the whole trade (declutter_end_swap called once for it)",
  swaps.length === 1 && swaps[0].swap_id === SWAP2, JSON.stringify(swaps));
check("DEC-501 review: ...with no strike for anyone", (await q(`SELECT * FROM public.stub_strikes`)).length === 0,
  JSON.stringify(await q(`SELECT * FROM public.stub_strikes`)));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

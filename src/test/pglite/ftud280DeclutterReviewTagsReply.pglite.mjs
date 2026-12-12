#!/usr/bin/env node
/**
 * PGlite proof for 20261212001030_ftud_280_281_declutter_review_tags_and_reply.sql (FTUD-280 / FTUD-281, 12-11).
 *
 *   node src/test/pglite/ftud280DeclutterReviewTagsReply.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/ftud280DeclutterReviewTagsReply.pglite.mjs # RED: 20261208040000's bodies
 *
 * FTUD-280: a seller's NEW review may use picked_up_as_planned / clear_messages and no longer paid_fast; an OLD row
 *   carrying paid_fast stays valid (the CHECK reads the append-only allowed list) and can still be updated.
 * FTUD-281: the reviewee replies once, in public (declutter_visible_reviews returns it); a second reply, someone
 *   else's reply, an empty or 501-character reply, a hidden (blind) review and a removed one are refused.
 *
 * Real: the table, its tags CHECK from 20261021023530, and every function the two migrations define (the "before"
 * state is 20261021023530 then 20261208040000's leave_review and visible_reviews). Stubbed, said so: auth.uid() from
 * a setting, require_feature (on), is_caller_banned (no), contact_leak_reason (none), declutter_order_side,
 * declutter_full_refund_cents (0, so nothing reads as refunded), is_test_member / profile_review_same_person (no),
 * seed_hidden_from_caller (true). pglite loads from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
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

const SELLER = "a0000000-0000-4000-8000-000000000001";
const BUYER = "a0000000-0000-4000-8000-000000000002";
const OTHER = "a0000000-0000-4000-8000-000000000003";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, status text,
  handed_over_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_cents int, status text);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, refund_id uuid);
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_id uuid, reviewee_id uuid,
  reviewer_side text, stars smallint, comment text, is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz, UNIQUE (order_id, reviewer_side));
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
  AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_full_refund_cents(o uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 999999 $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_from_caller() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
`);
// The "before": the tags list + CHECK (20261021023530), then 20261208040000's leave_review and visible_reviews.
const tagsMig = read("20261021023530_declutter_review_tags.sql");
await db.exec(cut("20261021023530_declutter_review_tags.sql", "declutter_review_tags_for"));
await db.exec(tagsMig.slice(tagsMig.indexOf("ALTER TABLE public.declutter_reviews ADD COLUMN IF NOT EXISTS tags"), tagsMig.indexOf("DROP FUNCTION IF EXISTS public.declutter_leave_review")));
await db.exec(cut("20261208040000_declutter_reviews_badges_close_and_notify.sql", "declutter_leave_review"));
await db.exec("DROP FUNCTION IF EXISTS public.declutter_visible_reviews(uuid);");
await db.exec(cut("20261208040000_declutter_reviews_badges_close_and_notify.sql", "declutter_visible_reviews"));

// An OLD seller review carrying paid_fast, written before the change.
const OLD_ORDER = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at) VALUES ($1, $2, 'handed_over', now() - interval '30 days') RETURNING id`, [SELLER, BUYER])).rows[0].id;
const OLD_REVIEW = (await db.query(`INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars, tags) VALUES ($1, $2, $3, 'seller', 2, ARRAY['paid_fast']) RETURNING id`, [OLD_ORDER, SELLER, BUYER])).rows[0].id;

if (!skip) {
  const sql = read("20261212001030_ftud_280_281_declutter_review_tags_and_reply.sql");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("migration applies 3x", true);
  // land/ftud-1211 (2026-12-11): Q5-39's 20261212010000 restates both functions after this one, and 20261212020404 puts FTUD-280/281's
  // lines back on top of it. Apply the real order, each 3x, so this proof reads the newest definitions.
  // FINAL_MIGRATION=skip stops after 20261212010000 (RED: the tag check and the reply in the list are gone).
  for (let i = 0; i < 3; i++) await db.exec(read("20261212010000_declutter_q5_39_review_mine_and_other_side_gone.sql"));
  if (process.env.FINAL_MIGRATION !== "skip") {
    for (let i = 0; i < 3; i++) await db.exec(read("20261212020404_ftud_280_281_with_q5_39_reviews.sql"));
    const cols = (await db.query(`SELECT array_agg(a ORDER BY o) AS c FROM unnest((SELECT proargnames FROM pg_proc WHERE proname = 'declutter_visible_reviews')) WITH ORDINALITY AS t(a, o)`)).rows[0].c;
    check("visible_reviews returns both mine (Q5-39) and response_text (FTUD-281)", cols.includes("mine") && cols.includes("response_text"));
  }
}

const as = async (uid, q, params = []) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`);
  try { return { rows: (await db.query(q, params)).rows }; } catch (e) { return { error: e.message }; }
};

// ── FTUD-280 ──
const NEW_ORDER = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at) VALUES ($1, $2, 'handed_over', now() - interval '1 day') RETURNING id`, [SELLER, OTHER])).rows[0].id;
let r = await as(SELLER, `SELECT public.declutter_leave_review($1, 5, 'great', ARRAY['picked_up_as_planned','clear_messages']) AS id`, [NEW_ORDER]);
check("a seller's new review takes Picked up as planned and Clear messages", !r.error, r.error);
const ORDER3 = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at) VALUES ($1, $2, 'handed_over', now() - interval '1 day') RETURNING id`, [SELLER, BUYER])).rows[0].id;
r = await as(SELLER, `SELECT public.declutter_leave_review($1, 5, 'ok', ARRAY['paid_fast']) AS id`, [ORDER3]);
check("a seller's new review no longer takes Paid fast", /invalid_tags/.test(r.error ?? ""), r.error ?? "accepted");
r = await as(SELLER, `UPDATE public.declutter_reviews SET reviewer_id = NULL WHERE id = $1 RETURNING tags`, [OLD_REVIEW]);
check("an old review carrying paid_fast stays valid and can be updated", !r.error && r.rows[0]?.tags?.[0] === "paid_fast", r.error);
await db.query(`UPDATE public.declutter_reviews SET reviewer_id = $2 WHERE id = $1`, [OLD_REVIEW, SELLER]);

// ── FTUD-281 ──
r = await as(BUYER, `SELECT public.declutter_reply_to_review($1, '  It was raining, sorry I was late.  ')`, [OLD_REVIEW]);
check("the person the review is about can reply", !r.error, r.error);
r = await as(BUYER, `SELECT id, response_text FROM public.declutter_visible_reviews($1)`, [BUYER]);
check("the reply shows with the review (trimmed)", r.rows?.[0]?.response_text === "It was raining, sorry I was late.", r.error ?? JSON.stringify(r.rows));
r = await as(OTHER, `SELECT response_text FROM public.declutter_visible_reviews($1)`, [BUYER]);
check("everyone who can see the review sees the reply", r.rows?.[0]?.response_text === "It was raining, sorry I was late.", r.error ?? JSON.stringify(r.rows));
r = await as(BUYER, `SELECT public.declutter_reply_to_review($1, 'second try')`, [OLD_REVIEW]);
check("a second reply is refused (one-time)", /already_replied/.test(r.error ?? ""), r.error ?? "accepted");
const ORDER4 = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at) VALUES ($1, $2, 'handed_over', now() - interval '20 days') RETURNING id`, [OTHER, BUYER])).rows[0].id;
const R4 = (await db.query(`INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars) VALUES ($1, $2, $3, 'seller', 1) RETURNING id`, [ORDER4, OTHER, BUYER])).rows[0].id;
r = await as(SELLER, `SELECT public.declutter_reply_to_review($1, 'not mine')`, [R4]);
check("someone else cannot reply", /review_not_found/.test(r.error ?? ""), r.error ?? "accepted");
r = await as(BUYER, `SELECT public.declutter_reply_to_review($1, '   ')`, [R4]);
check("an empty reply is refused", /invalid_reply/.test(r.error ?? ""), r.error ?? "accepted");
r = await as(BUYER, `SELECT public.declutter_reply_to_review($1, repeat('a', 501))`, [R4]);
check("a reply over 500 characters is refused", /invalid_reply/.test(r.error ?? ""), r.error ?? "accepted");
r = await as(OTHER, `SELECT public.declutter_reply_to_review($1, 'hidden')`, [(await db.query(`SELECT id FROM public.declutter_reviews WHERE order_id = $1`, [NEW_ORDER])).rows[0]?.id ?? null]);
check("a review still hidden by the blind rule cannot be answered", /review_not_found/.test(r.error ?? ""), r.error ?? "accepted");
// refusalsFailClosedOnNull: an order with no handed_over_at (NULL) and one review is still hidden, never answerable.
await db.query(`UPDATE public.declutter_orders SET handed_over_at = NULL WHERE id = $1`, [NEW_ORDER]);
r = await as(OTHER, `SELECT public.declutter_reply_to_review($1, 'null clock')`, [(await db.query(`SELECT id FROM public.declutter_reviews WHERE order_id = $1`, [NEW_ORDER])).rows[0]?.id ?? null]);
check("a review on an order with no hand-over time cannot be answered (NULL fails closed)", /review_not_found/.test(r.error ?? ""), r.error ?? "accepted");
await db.query(`UPDATE public.declutter_reviews SET removed_at = now() WHERE id = $1`, [R4]);
r = await as(BUYER, `SELECT public.declutter_reply_to_review($1, 'removed')`, [R4]);
check("a removed review cannot be answered", /review_not_found/.test(r.error ?? ""), r.error ?? "accepted");
r = await as(BUYER, `UPDATE public.declutter_reviews SET response_text = '' WHERE id = $1`, [OLD_REVIEW]);
check("the table refuses an empty reply written directly", /declutter_reviews_response_len/.test(r.error ?? ""), r.error ?? "accepted");
const acl = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE proname = 'declutter_reply_to_review'`)).rows[0]?.a ?? "";
check("the reply RPC is not callable by anon", acl !== "" && !/anon=/.test(acl) && !/(^|[{,])=X/.test(acl), acl);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);

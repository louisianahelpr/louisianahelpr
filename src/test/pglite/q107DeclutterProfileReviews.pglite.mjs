#!/usr/bin/env node
/**
 * PGlite proof for 20261206142829_public_profile_declutter_reviews (fix queue 12-03, packet Q1-07, DEC-493).
 *
 *   node src/test/pglite/q107DeclutterProfileReviews.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q107DeclutterProfileReviews.pglite.mjs # RED: the body before it
 *
 * DEC-493: /u/<handle> (public_profile_by_handle) carries the member's Declutter reviews and "N sold", to a guest and
 * to a member, under the Declutter rules of the REAL get_public_profile_stats (cut from 20261105171508), so
 * helpr.review_total + poster.review_total + declutter.review_total equals the seller card's review_count. Left out,
 * each on its own row: a review still blind (handover under 14 days, one side only), one an admin removed, a seed one,
 * one from a test member, one between one person's own accounts, one on an order not handed over. Never a reviewer
 * id; a guest reads a phone number in a comment masked. Sold is 0 across a block.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). The "before" body is
 * cut from its newest definition before this migration. Stubbed and said so: is_test_member (true for TESTER only),
 * profile_review_same_person (true for the TWIN pair only), member_under_18 (false), declutter_member_out /
 * declutter_seller_out / declutter_seller_hidden (false), declutter_open_to_guests (true), member_display_name (the
 * name), review_text (the feedback), mask_job_location (the text), seed_hidden_from_caller (true).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261206142829_public_profile_declutter_reviews.sql");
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
const BUYER2 = "a0000000-0000-4000-8000-000000000003";
const TESTER = "a0000000-0000-4000-8000-000000000004";
const TWIN = "a0000000-0000-4000-8000-000000000005"; // the seller's own second account (same phone)
const BLOCKER = "a0000000-0000-4000-8000-000000000006";
const POSTER = "a0000000-0000-4000-8000-000000000007";
const ONLYDC = "a0000000-0000-4000-8000-000000000008"; // a member with Declutter reviews only

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('cleaning', 'yard');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 50,
  date_needed date DEFAULT (now() + interval '3 days')::date, start_time time, date_window_end date,
  location text DEFAULT 'Lafayette, LA', status public.job_status DEFAULT 'open', expires_at timestamptz, parent_job_id uuid,
  payment_status text DEFAULT 'escrow', customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text,
  credential_tier int DEFAULT 0, is_seed boolean DEFAULT false, pricing_mode text, urgent_fee numeric, is_group_job boolean DEFAULT false,
  helpers_needed int, helper_fee_flat_cents int, helper_fee_percent numeric, revision_count int, helper_arrived_at timestamptz,
  cancelled_by uuid, cancellation_reason text
);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_arrived_at timestamptz);
CREATE TABLE public.helper_credentials (user_id uuid, status text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, id uuid DEFAULT gen_random_uuid(), full_name text, avatar_url text, created_at timestamptz DEFAULT now(),
  handle text, show_in_search boolean, bio text, location text, skills text, portfolio_urls text[],
  is_licensed boolean, license_status text, is_insured boolean, insurance_status text, business_name text,
  email_verified boolean DEFAULT true, ban_status text, is_seed boolean DEFAULT false, anonymized_at timestamptz,
  idv_status text, stripe_account_id text, background_check_status text);
CREATE TABLE public.profile_handles_retired (handle text, user_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  current_price_cents int DEFAULT 500, area_label text, live_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(),
  status text DEFAULT 'live', seller_hidden boolean DEFAULT false, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_item_photos (id uuid, item_id uuid, position int);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, status text,
  handed_over_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_cart_items (order_id uuid, item_id uuid, price_cents int);
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_id uuid, reviewee_id uuid,
  reviewer_side text, stars smallint, comment text, tags text[] NOT NULL DEFAULT '{}', is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz);
CREATE TABLE public.feature_switches (key text, audience text);
CREATE TABLE public.reviews (rating int, feedback text, tags text[], created_at timestamptz DEFAULT now(), response_text text,
  response_at timestamptz, reviewer_id uuid, reviewee_id uuid, job_id uuid, status text, feedback_visible_at timestamptz);
CREATE TABLE public.declutter_wanted (id uuid DEFAULT gen_random_uuid(), what text, category text, max_price_cents int,
  created_at timestamptz DEFAULT now(), user_id uuid, status text DEFAULT 'open', public boolean DEFAULT true,
  removed_at timestamptz, expires_at timestamptz DEFAULT now() + interval '7 days', is_seed boolean DEFAULT false);
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_hidden(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql
  AS $$ SELECT (a = '${TWIN}'::uuid AND b = '${SELLER}'::uuid) OR (a = '${SELLER}'::uuid AND b = '${TWIN}'::uuid) $$;
CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
CREATE FUNCTION public.review_text(f text, t text[]) RETURNS text LANGUAGE sql AS $$ SELECT f $$;
CREATE FUNCTION public.seed_hidden_from_caller() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
`);
await db.exec(cut("20261114234033_guests_read_masked_job_text.sql", "mask_guest_contact"));
await db.exec(cut("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));
// The real stats read the seller card counts from (newest definition).
await db.exec(cut("20261105171508_public_profile_stats_same_person.sql", "get_public_profile_stats"));
// The "before" body: the newest definition before this migration.
await db.exec(cut("20261205181600_public_profile_review_side_job_price_blocked.sql", "public_profile_by_handle"));
await db.exec(`GRANT EXECUTE ON FUNCTION public.public_profile_by_handle(text) TO PUBLIC, anon, authenticated, service_role;`);

let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(NEW);
    applied++;
  }
}
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

// ── Data ──
for (const [u, name] of [[SELLER, "Sally Seller"], [BUYER, "Bea Buyer"], [BUYER2, "Bo Buyer"], [TESTER, "Tess Tester"],
  [TWIN, "Sally Two"], [BLOCKER, "Blake Blocker"], [POSTER, "Pat Poster"], [ONLYDC, "Olive Only"]]) {
  await db.query(`INSERT INTO public.profiles (user_id, full_name, handle) VALUES ($1, $2, $3)`, [u, name, name.split(" ")[0].toLowerCase()]);
}
await db.query(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BLOCKER, SELLER]);

const OLD = "now() - interval '20 days'";
const NEWISH = "now() - interval '2 days'";
async function order({ seller = SELLER, buyer = BUYER, status = "handed_over", at = OLD, seed = false, price = 500 } = {}) {
  const id = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at, is_seed)
    VALUES ($1, $2, $3, ${at}, $4) RETURNING id`, [seller, buyer, status, seed])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_cart_items (order_id, price_cents) VALUES ($1, $2)`, [id, price]);
  return id;
}
async function review(o, { by = BUYER, about = SELLER, side = "buyer", stars = 5, comment = null, tags = [], seed = false, removed = false, ago = "1 day" } = {}) {
  await db.query(`INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, tags, is_seed, removed_at, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ${removed ? "now()" : "NULL"}, now() - interval '${ago}')`, [o, by, about, side, stars, comment, tags, seed]);
}

// Counted (3): two from buyers (one past 14 days, one blind-lifted because both sides reviewed), one from a seller.
const o1 = await order();
await db.query(`INSERT INTO public.declutter_cart_items (order_id, price_cents) VALUES ($1, 0)`, [o1]); // a free line is not "sold"
await review(o1, { stars: 5, comment: "Easy pickup, chair was just like the photos. Call me 337-555-0142", tags: ["on_time"], ago: "3 days" });
const o2 = await order({ buyer: BUYER2, at: NEWISH });
await review(o2, { by: BUYER2, stars: 4, comment: "Nice lamp.", ago: "1 day" });
await review(o2, { by: SELLER, about: BUYER2, side: "seller", stars: 5 }); // makes o2's reviews public (both sides)
const o3 = await order({ seller: BUYER, buyer: SELLER });
await review(o3, { by: BUYER, about: SELLER, side: "seller", stars: 3, comment: "Paid on time.", ago: "5 days" });
// Left out, one rule each.
const blind = await order({ at: NEWISH });
await review(blind, { stars: 1, comment: "blind" }); // under 14 days, only one side
const gone = await order();
await review(gone, { stars: 1, comment: "removed", removed: true });
const seedO = await order();
await review(seedO, { stars: 1, comment: "seed review", seed: true });
const seedOrder = await order({ seed: true });
await review(seedOrder, { stars: 1, comment: "seed order" });
const testO = await order({ buyer: TESTER });
await review(testO, { by: TESTER, stars: 1, comment: "tester" });
const twinO = await order({ buyer: TWIN });
await review(twinO, { by: TWIN, stars: 5, comment: "twin" });
const openO = await order({ status: "refunded" }); // old enough, but never a finished sale
await review(openO, { stars: 1, comment: "not handed over" });
// One job review the member got as a Helpr and one as a poster, so the sum check covers all three halves.
const j1 = (await db.query(`INSERT INTO public.jobs (title, customer_id, helper_id, status) VALUES ('Yard', $1, $2, 'completed') RETURNING id`, [POSTER, SELLER])).rows[0].id;
await db.query(`INSERT INTO public.reviews (rating, reviewer_id, reviewee_id, job_id, status, feedback_visible_at) VALUES (4, $1, $2, $3, 'published', now() - interval '1 day')`, [POSTER, SELLER, j1]);
const j2 = (await db.query(`INSERT INTO public.jobs (title, customer_id, helper_id, status) VALUES ('Clean', $1, $2, 'completed') RETURNING id`, [SELLER, POSTER])).rows[0].id;
await db.query(`INSERT INTO public.reviews (rating, reviewer_id, reviewee_id, job_id, status, feedback_visible_at) VALUES (5, $1, $2, $3, 'published', now() - interval '1 day')`, [POSTER, SELLER, j2]);
// A member with only a Declutter review.
const oo = await order({ seller: ONLYDC });
await review(oo, { about: ONLYDC, stars: 4, comment: "Good" });

async function as(role, sub, sql) {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${role};`);
  try {
    return { rows: (await db.query(sql)).rows };
  } catch (e) {
    return { error: e.message };
  } finally {
    await db.exec(`RESET ROLE;`);
  }
}
const page = async (role, sub, handle) => (await as(role, sub, `SELECT public.public_profile_by_handle('${handle}') AS p`)).rows?.[0]?.p;
const card = async (u) => (await db.query(`SELECT review_count FROM public.get_public_profile_stats(ARRAY['${u}'::uuid])`)).rows[0]?.review_count;

for (const [role, sub, who] of [["anon", null, "a guest"], ["authenticated", BUYER2, "a member"]]) {
  const p = await page(role, sub, "sally");
  const d = p?.declutter;
  check(`DEC-493: ${who} gets the member's Declutter reviews on /u`, d && Array.isArray(d.reviews) && d.reviews.length === 3, JSON.stringify(d)?.slice(0, 120));
  check(`DEC-493: ...3 counted: 2 from buyers (4.5), 1 from a seller (3)`,
    d?.review_total === 3 && d?.buyer_total === 2 && d?.seller_total === 1 && Number(d?.buyer_avg) === 4.5 && Number(d?.seller_avg) === 3,
    `total ${d?.review_total}, buyers ${d?.buyer_total}/${d?.buyer_avg}, sellers ${d?.seller_total}/${d?.seller_avg}`);
  const comments = (d?.reviews ?? []).map((r) => r.comment);
  check(`DEC-493: ...blind, removed, seed, test, same-person and not-handed-over reviews left out`,
    comments.length === 3 && !["blind", "removed", "seed review", "seed order", "tester", "twin", "not handed over"].some((c) => comments.includes(c)), JSON.stringify(comments));
  check(`DEC-493: ...never a reviewer id or name`, (d?.reviews?.length ?? 0) > 0 && d.reviews.every((r) => !("reviewer_id" in r) && !("reviewer_name" in r) && !("order_id" in r)),
    Object.keys(d?.reviews?.[0] ?? {}).join(","));
  check(`DEC-493: ...newest first, with side, stars, tags and the month`, d?.reviews?.[0]?.side && typeof d?.reviews?.[0]?.stars === "number"
    && Array.isArray(d?.reviews?.[0]?.tags) && Date.parse(d?.reviews?.[0]?.created_at) >= Date.parse(d?.reviews?.[1]?.created_at));
  const sum = (p?.helpr?.review_total ?? 0) + (p?.poster?.review_total ?? 0) + (d?.review_total ?? 0);
  const c = await card(SELLER);
  check(`DEC-493: ...Helpr + poster + Declutter totals equal the seller card's review count`, d != null && sum === c, `page ${sum}, card ${c}`);
  check(`DEC-493: ...and "N sold" counts paid lines handed over (8 orders)`, d?.sold === 8, `sold ${d?.sold}`);
}
const guestOne = (await page("anon", null, "sally"))?.declutter?.reviews?.find((r) => /Easy pickup/.test(r.comment ?? ""));
check("DEC-493: a guest reads a phone number in a comment masked", guestOne && !/337-555-0142/.test(guestOne.comment), guestOne?.comment);
const memberOne = (await page("authenticated", BUYER2, "sally"))?.declutter?.reviews?.find((r) => /Easy pickup/.test(r.comment ?? ""));
check("DEC-493: a member reads the comment as written", memberOne && /337-555-0142/.test(memberOne.comment), memberOne?.comment);
const blocked = (await page("authenticated", BLOCKER, "sally"))?.declutter;
check("DEC-493: sold is 0 across a block", blocked?.sold === 0, `sold ${blocked?.sold}`);
const only = (await page("anon", null, "olive"))?.declutter;
check("DEC-493: a member with only Declutter reviews gets a rating on /u", only?.review_total === 1 && Number(only?.avg_rating) === 4, JSON.stringify(only));
check("DEC-493: ...that equals their seller card count", only?.review_total === (await card(ONLYDC)));

// ── Grants and settings, unchanged ──
const a = (await db.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE oid = 'public.public_profile_by_handle(text)'::regprocedure`)).rows[0];
check("public_profile_by_handle: SECURITY DEFINER, anon + authenticated + service_role, never PUBLIC",
  a.prosecdef && ["anon=X", "authenticated=X", "service_role=X"].every((g) => a.acl.includes(g)) && !/[{,]=X/.test(a.acl), a.acl);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

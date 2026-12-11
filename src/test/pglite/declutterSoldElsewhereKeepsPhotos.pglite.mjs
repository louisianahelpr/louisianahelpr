#!/usr/bin/env node
/**
 * PGlite proof for 20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql (owner 12-10: "on my helpr
 * account all my sold things should show on my profile").
 *
 *   node src/test/pglite/declutterSoldElsewhereKeepsPhotos.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSoldElsewhereKeepsPhotos.pglite.mjs # RED: the bodies before it
 *
 * declutter_mark_sold_elsewhere keeps the photo rows and returns no path to delete (offers still voided, saves still
 * cleared; with the train's close_reason column the voided offer says 'sold'); public_profile_by_handle's "N sold"
 * adds the sold-elsewhere items ($0 and test items left out, 0 across a block) and equals declutter_seller_sold_count.
 *
 * World: src/test/pglite/q434DeclutterReviewsBadges.pglite.mjs's (same stubs, said there), then the "before" bodies:
 * 20261208040000 applied once, 20261210211744 (the count) once, and declutter_mark_sold_elsewhere cut from
 * 20261103142625. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql");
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
const BADGE = "a0000000-0000-4000-8000-000000000007"; // a seller for the on-time badge
const BADGE2 = "a0000000-0000-4000-8000-000000000008";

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
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, auto_suspended_until timestamptz, under_13_blocked_at timestamptz, id uuid DEFAULT gen_random_uuid(), full_name text, avatar_url text, created_at timestamptz DEFAULT now(),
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
  handed_over_at timestamptz, closed_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, price_cents int,
  created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_cents int, status text);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, status text, refund_id uuid);
CREATE TABLE public.declutter_strikes (user_id uuid, offender_side text, reason text, removed_at timestamptz, given_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
-- Stub-only (not a real table): the p_other each declutter_notify call got, kept beside its notice row so the real
-- notifications columns stay the real ones (pgliteNotificationsFixtureIsReal).
CREATE TABLE public.stub_notify_other (notification_id uuid, other uuid);
-- Stubs, said so: the full refund is the order's one line price; notices land as written (declutter_notify's writer
-- is tested on its own); features are on; no caller is banned; no contact details in a comment.
CREATE FUNCTION public.declutter_full_refund_cents(o uuid) RETURNS integer LANGUAGE sql AS $$ SELECT coalesce((SELECT sum(price_cents)::int FROM public.declutter_cart_items WHERE order_id = o), 0) $$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ WITH n AS (INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, ty, ti, m, l) RETURNING id)
        INSERT INTO public.stub_notify_other (notification_id, other) SELECT id, oth FROM n $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_review_tags_for(s text) RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY['friendly','on_time']::text[] $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
  AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_id uuid, reviewee_id uuid,
  reviewer_side text, stars smallint, comment text, tags text[] NOT NULL DEFAULT '{}', is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz, UNIQUE (order_id, reviewer_side));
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

await db.exec(cut("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "declutter_names_hidden"));
await db.exec(cut("20261028210552_declutter_sale_notices_name_inline.sql", "declutter_order_items_named"));
await db.exec(cut("20261105171508_public_profile_stats_same_person.sql", "get_public_profile_stats"));
await db.exec(cut("20261103055505_declutter_shops_homes_messages_not_found_is_404.sql", "declutter_leave_review"));
await db.exec(cut("20261102040000_declutter_review_report.sql", "declutter_visible_reviews"));
await db.exec(cut("20261108001932_last_active_band_and_seller_badge_blocks.sql", "declutter_seller_sold_count"));
await db.exec(cut("20261108001932_last_active_band_and_seller_badge_blocks.sql", "declutter_seller_on_time_handovers"));
await db.exec(cut("20261206142829_public_profile_declutter_reviews.sql", "public_profile_by_handle"));
await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, anon;
  GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO authenticated, anon;`);

// The bodies this migration restates, as they are before it.
await db.exec(read("20261208040000_declutter_reviews_badges_close_and_notify.sql"));
await db.exec(read("20261210211744_declutter_sold_items_on_profile.sql"));
await db.exec(cut("20261103142625_q2390_deposit_wanted_dispute_sold_elsewhere_hand_refund_fault_fee_not_found_is_404.sql", "declutter_mark_sold_elsewhere"));
await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, anon;`);

let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(NEW);
    applied++;
  }
}
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

for (const [u, name] of [[SELLER, "Sally S."], [BUYER, "Bea B."], [BUYER2, "Bo B."], [TESTER, "Tess T."], [TWIN, "Sally T."],
  [BLOCKER, "Blake B."], [BADGE, "Gus G."], [BADGE2, "Hal H."]]) {
  await db.query(`INSERT INTO public.profiles (user_id, full_name, handle) VALUES ($1, $2, $3)`, [u, name, name.split(" ")[0].toLowerCase()]);
}
await db.query(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BLOCKER, SELLER]);

async function order({ seller = SELLER, buyer = BUYER, days = 20, seed = false, price = 500, title = "Lamp" } = {}) {
  const id = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at, closed_at, is_seed)
    VALUES ($1, $2, 'handed_over', now() - make_interval(days => $3), now() - make_interval(days => $3), $4) RETURNING id`,
    [seller, buyer, days, seed])).rows[0].id;
  const item = (await db.query(`INSERT INTO public.declutter_items (seller_id, title) VALUES ($1, $2) RETURNING id`, [seller, title])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_cart_items (order_id, item_id, price_cents) VALUES ($1, $2, $3)`, [id, item, price]);
  return id;
}
async function refund(o, cents) {
  const f = (await db.query(`INSERT INTO public.declutter_refunds (refund_cents, status) VALUES ($1, 'succeeded') RETURNING id`, [cents])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_refund_requests (order_id, status, refund_id) VALUES ($1, 'agreed', $2)`, [o, f]);
}
async function review(o, { by = BUYER, about = SELLER, side = "buyer", stars = 5, comment = null } = {}) {
  await db.query(`INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars, comment)
    VALUES ($1, $2, $3, $4, $5, $6)`, [o, by, about, side, stars, comment]);
}
async function as(sub, sql) {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${sub ? "authenticated" : "anon"};`);
  try {
    return { rows: (await db.query(sql)).rows };
  } catch (e) {
    return { error: e.message };
  } finally {
    await db.exec(`RESET ROLE;`);
  }
}
const leave = (sub, o) => as(sub, `SELECT public.declutter_leave_review('${o}', 4, 'Good', '{}') AS id`);

// ── declutter_mark_sold_elsewhere keeps the photos ──
await db.exec(`
CREATE TABLE IF NOT EXISTS public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid,
  status text DEFAULT 'open', closed_at timestamptz, updated_at timestamptz);
CREATE TABLE IF NOT EXISTS public.declutter_offer_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid, actor_side text, action text);
CREATE TABLE IF NOT EXISTS public.declutter_watchlist (user_id uuid, item_id uuid);
ALTER TABLE public.declutter_item_photos ADD COLUMN IF NOT EXISTS storage_path text;
ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS admin_approved_at timestamptz;
CREATE TABLE IF NOT EXISTS public.declutter_item_private (item_id uuid PRIMARY KEY, ai_flag_reason text, ai_checked_at timestamptz);
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO authenticated, anon;`);
async function listing(title, { status = "live", price = 900 } = {}) {
  const id = (await db.query(`INSERT INTO public.declutter_items (seller_id, title, status, current_price_cents) VALUES ($1, $2, $3, $4) RETURNING id`,
    [SELLER, title, status, price])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_item_photos (id, item_id, position, storage_path) VALUES (gen_random_uuid(), $1, 0, $2), (gen_random_uuid(), $1, 1, $3)`,
    [id, `${SELLER}/declutter/${id}/a.jpg`, `${SELLER}/declutter/${id}/b.jpg`]);
  return id;
}
const chair = await listing("Chair");
const offer = (await db.query(`INSERT INTO public.declutter_offers (item_id, buyer_id) VALUES ($1, $2) RETURNING id`, [chair, BUYER])).rows[0].id;
await db.query(`INSERT INTO public.declutter_watchlist (user_id, item_id) VALUES ($1, $2)`, [BUYER, chair]);
let m = await as(SELLER, `SELECT public.declutter_mark_sold_elsewhere('${chair}') AS paths`);
const photosLeft = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_item_photos WHERE item_id = $1`, [chair])).rows[0].n;
check("sold elsewhere: the listing's photos stay (owner 12-10)", photosLeft === 2, `photo rows left ${photosLeft}`);
check("sold elsewhere: no path goes back to the app to delete", Array.isArray(m.rows?.[0]?.paths) && m.rows[0].paths.length === 0,
  JSON.stringify(m.rows ?? m.error));
const st = (await db.query(`SELECT status FROM public.declutter_items WHERE id = $1`, [chair])).rows[0].status;
const off = (await db.query(`SELECT status FROM public.declutter_offers WHERE id = $1`, [offer])).rows[0].status;
const saved = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_watchlist WHERE item_id = $1`, [chair])).rows[0].n;
check("sold elsewhere: still marked sold_elsewhere, its open offer voided, its saves cleared", st === "sold_elsewhere" && off === "voided" && saved === 0,
  `${st} ${off} ${saved}`);
// The train's close_reason (20261209210000) once the column exists.
await db.exec(`ALTER TABLE public.declutter_offers ADD COLUMN IF NOT EXISTS close_reason text;`);
const lamp = await listing("Floor lamp");
const offer2 = (await db.query(`INSERT INTO public.declutter_offers (item_id, buyer_id) VALUES ($1, $2) RETURNING id`, [lamp, BUYER])).rows[0].id;
m = await as(SELLER, `SELECT public.declutter_mark_sold_elsewhere('${lamp}') AS paths`);
const cr = (await db.query(`SELECT status, close_reason FROM public.declutter_offers WHERE id = $1`, [offer2])).rows[0];
check("with the train's close_reason column, the voided offer says 'sold'", cr.status === "voided" && cr.close_reason === "sold", JSON.stringify(cr) + (m.error ?? ""));

// ── /u/<handle> "N sold" counts sold-elsewhere items, as declutter_seller_sold_count does ──
await listing("Free box", { status: "sold_elsewhere", price: 0 });
await db.query(`INSERT INTO public.declutter_items (seller_id, title, status, is_seed) VALUES ($1, 'Fixture', 'sold_elsewhere', true)`, [SELLER]);
await order({ days: 3 }); // one Declutter sale
// Held by the automatic check, never cleared: marked sold elsewhere, it stays off /u's count (security review 12-10).
const held = await listing("Held knife set");
await db.query(`INSERT INTO public.declutter_item_private (item_id, ai_flag_reason, ai_checked_at) VALUES ($1, 'Weapon', now())`, [held]);
await as(SELLER, `SELECT public.declutter_mark_sold_elsewhere('${held}')`);
const u = (await as(BUYER2, `SELECT public.public_profile_by_handle('sally') AS p`)).rows?.[0]?.p?.declutter;
const n = (await as(BUYER2, `SELECT public.declutter_seller_sold_count('${SELLER}') AS n`)).rows?.[0]?.n;
check("/u's N sold adds the sold-elsewhere items (2 + 1 sale), leaving out $0, test and held items", u?.sold === 3, `sold ${u?.sold}`);
check("/u's N sold equals declutter_seller_sold_count (this proof's world)", typeof n === "number" && u?.sold === n, `u ${u?.sold} count ${n}`);
const blocked = (await as(BLOCKER, `SELECT public.public_profile_by_handle('sally') AS p`)).rows?.[0]?.p?.declutter;
check("/u reads 0 sold across a block", (blocked?.sold ?? 0) === 0, JSON.stringify(blocked?.sold));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

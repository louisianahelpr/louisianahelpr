#!/usr/bin/env node
/**
 * PGlite proof for 20261203175650_q1_07_delivery_address_strikes_profile (fix queue 12-03, packet Q1-07) and its
 * DEC-494 follow-up 20261210120000_q1_07_profile_page_hidden_no_declutter_strikes (NEW_MIGRATION=skip skips both).
 *
 *   node src/test/pglite/q107DeliveryAddressProfile.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q107DeliveryAddressProfile.pglite.mjs # RED: the bodies before it
 *
 * DEC-195: the buyer of a Helpr delivery order gets item_not_found from declutter_item_address (never the seller's
 *   home address); a pickup_home buyer and the seller still get it; a meetup buyer still doesn't.
 * DEC-202: helpr_task_view gives the seller (pickup_contact) the buyer's stuck_choice.
 * DEC-494: a member out of Declutter (3 strikes) still has a public page and a handle; a banned member still has
 *   neither, so public_profile_by_handle and handle_for_user keep agreeing. profile_page_hidden agrees too, so that
 *   member's picked job after-photo still comes back from public_profile_work_photos and profile_work_photo_object.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). Each "before" body is
 * cut from its newest definition before this migration. Everything else those bodies call is stubbed and said so:
 * require_feature (passes), declutter_in_agreed_sale (false), declutter_held_address_closed (false),
 * helpr_task_source_held (false), member_display_name (the name), declutter_member_out (true for OUT only).
 * check_function_bodies is off while the migration is applied, because it also restates functions this world does
 * not test (each tested one is called below, so a missing table or column would still fail).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261203175650_q1_07_delivery_address_strikes_profile.sql");
const FOLLOW_UP = read(process.env.FOLLOW_UP_PATH ?? "20261210120000_q1_07_profile_page_hidden_no_declutter_strikes.sql");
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
const DELIV_BUYER = "a0000000-0000-4000-8000-000000000002";
const HOME_BUYER = "a0000000-0000-4000-8000-000000000003";
const MEET_BUYER = "a0000000-0000-4000-8000-000000000004";
const HELPR = "a0000000-0000-4000-8000-000000000005";
const OUT = "a0000000-0000-4000-8000-000000000006"; // 3 active Declutter strikes
const BANNED = "a0000000-0000-4000-8000-000000000007";
const ITEM_D = "b0000000-0000-4000-8000-000000000001";
const ITEM_H = "b0000000-0000-4000-8000-000000000002";
const ITEM_M = "b0000000-0000-4000-8000-000000000003";
const TASK = "c0000000-0000-4000-8000-000000000001";
const OUT_JOB = "d0000000-0000-4000-8000-000000000001"; // a completed job OUT did, with one after photo OUT picked
const POSTER = "a0000000-0000-4000-8000-000000000008";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

-- DEC-195 world.
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  current_price_cents int DEFAULT 500, area_label text, live_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(),
  status text DEFAULT 'live', seller_hidden boolean DEFAULT false, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, status text, handover text, paid_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_cart_items (item_id uuid, order_id uuid, status text);
CREATE TABLE public.declutter_item_private (item_id uuid, pickup_address text, pickup_lat numeric, pickup_lng numeric);
CREATE TABLE public.declutter_order_porch_places (order_id uuid, address text, lat numeric, lng numeric);
CREATE FUNCTION public.declutter_held_address_closed(o uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_in_agreed_sale(i uuid, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;

-- DEC-202 world.
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text DEFAULT 'declutter_delivery', source_id uuid, status text,
  size text DEFAULT 'small', title text DEFAULT 'Oak chair', customer_id uuid, pickup_contact_id uuid, helpr_id uuid,
  pay_cents int DEFAULT 1500, fee_cents int DEFAULT 0, trip_miles numeric, pickup_area text, dropoff_area text,
  pickup_address text, pickup_lat numeric, pickup_lng numeric, dropoff_address text, dropoff_lat numeric, dropoff_lng numeric,
  pickup_photo_path text, dropoff_photo_path text, handed_over_at timestamptz, handed_over_to uuid,
  accepted_at timestamptz, picked_up_at timestamptz, delivered_at timestamptz, confirmed_at timestamptz, confirmed_by uuid,
  pickup_slot_start timestamptz, latest_pickup_at timestamptz, open_until timestamptz,
  stuck_stage text, stuck_reason text, stuck_note text, stuck_fault text, stuck_fix_by timestamptz, stuck_fix_note text,
  stuck_return_by timestamptz, stuck_choice text, stuck_choice_by timestamptz, stuck_collect_note text,
  returned_at timestamptz, return_photo_path text, return_answer_by timestamptz);
CREATE FUNCTION public.helpr_task_source_held(k text, s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.helpr_payout_round_down_cents(c int) RETURNS int LANGUAGE sql AS $$ SELECT c $$;
CREATE FUNCTION public.helpr_task_dropoff_shows_at(h uuid, s text, p timestamptz) RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() $$;
CREATE FUNCTION public.helpr_task_source_require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_assert_helpr() RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_vehicle_fits(u uuid, s text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.helpr_task_same_stripe_mode(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(n text, x text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;

-- DEC-494 world (the shape publicProfileWholePageHidesBlocked.pglite.mjs uses).
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('cleaning', 'yard');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 50,
  date_needed date DEFAULT (now() + interval '3 days')::date, start_time time, date_window_end date,
  location text DEFAULT 'Lafayette, LA', status public.job_status DEFAULT 'open', expires_at timestamptz, parent_job_id uuid,
  payment_status text DEFAULT 'escrow', customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text,
  credential_tier int DEFAULT 0, is_seed boolean DEFAULT false
);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, avatar_url text, created_at timestamptz DEFAULT now(),
  handle text, show_in_search boolean, bio text, location text, skills text, portfolio_urls text[],
  is_licensed boolean, license_status text, is_insured boolean, insurance_status text, business_name text,
  email_verified boolean DEFAULT true, ban_status text, is_seed boolean DEFAULT false, anonymized_at timestamptz);
CREATE TABLE public.profile_handles_retired (handle text, user_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
CREATE TABLE public.declutter_item_photos (id uuid, item_id uuid, position int);
CREATE TABLE public.feature_switches (key text, audience text);
CREATE TABLE public.reviews (rating int, feedback text, tags text[], created_at timestamptz, response_text text,
  response_at timestamptz, reviewer_id uuid, reviewee_id uuid, job_id uuid, status text, feedback_visible_at timestamptz);
CREATE TABLE public.declutter_wanted (id uuid DEFAULT gen_random_uuid(), what text, category text, max_price_cents int,
  created_at timestamptz DEFAULT now(), user_id uuid, status text DEFAULT 'open', public boolean DEFAULT true,
  removed_at timestamptz, expires_at timestamptz DEFAULT now() + interval '7 days', is_seed boolean DEFAULT false);
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${OUT}'::uuid $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${OUT}'::uuid $$;
CREATE FUNCTION public.declutter_seller_hidden(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${OUT}'::uuid $$;
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
CREATE FUNCTION public.review_text(f text, t text[]) RETURNS text LANGUAGE sql AS $$ SELECT f $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
-- The job photo world of 20261105172514 (profile_job_photos without its auth.users FK; no auth.users here).
ALTER TABLE public.jobs ADD COLUMN proof_after_urls text[], ADD COLUMN completed_at timestamptz, ADD COLUMN updated_at timestamptz DEFAULT now(),
  ADD COLUMN is_group_job boolean DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN share_job_photos boolean DEFAULT false;
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, proof_after_urls text[]);
CREATE TABLE public.profile_job_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, job_id uuid NOT NULL,
  photo_path text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.job_booked_helpr_ids(j uuid) RETURNS uuid[] LANGUAGE sql AS $$ SELECT ARRAY[helper_id] FROM public.jobs WHERE id = j $$;
CREATE FUNCTION public.get_public_profile_stats(ids uuid[]) RETURNS TABLE(user_id uuid, review_count int, avg_rating numeric,
  completed_jobs_as_helper int, completed_jobs_total int, posted_jobs_total int, on_time_rate numeric,
  repeat_hire_percent numeric, is_id_verified boolean, is_background_checked boolean)
  LANGUAGE sql AS $$ SELECT NULL::uuid, 0, NULL::numeric, 0, 0, 0, NULL::numeric, NULL::numeric, false, false WHERE false $$;
`);
await db.exec(cut("20261114234033_guests_read_masked_job_text.sql", "mask_guest_contact"));
await db.exec(cut("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));

// The "before" bodies: each one's newest definition before this migration.
await db.exec(cut("20261031004529_declutter_handover_both_confirm.sql", "declutter_address_access"));
await db.exec(cut("20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql", "declutter_item_address"));
await db.exec(cut("20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql", "helpr_task_view"));
await db.exec(cut("20261115073802_public_profile_hides_items_and_wanted_across_block.sql", "public_profile_by_handle"));
await db.exec(cut("20261105171316_handle_for_user.sql", "handle_for_user"));
for (const fn of ["job_photos_withheld", "profile_page_hidden", "helpr_job_after_photos", "profile_job_photo_visible",
  "public_profile_work_photos", "profile_work_photo_object"]) {
  await db.exec(cut("20261105172514_profile_job_photos.sql", fn));
}
// Supabase's default: a new function is EXECUTE-able by PUBLIC. Emulate, so the migration's REVOKEs have to bite.
await db.exec(`GRANT EXECUTE ON FUNCTION public.declutter_item_address(uuid), public.helpr_task_view(uuid),
  public.public_profile_by_handle(text), public.handle_for_user(uuid), public.profile_page_hidden(uuid)
  TO PUBLIC, anon, authenticated, service_role;`);

let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(`SET check_function_bodies = false;`);
    await db.exec(NEW);
    await db.exec(FOLLOW_UP);
    await db.exec(`RESET check_function_bodies;`);
    applied++;
  }
}
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

// ── Data ──
for (const [u, name, extra] of [[SELLER, "Sally Seller", ""], [DELIV_BUYER, "Dee Buyer", ""], [HOME_BUYER, "Hal Buyer", ""],
  [MEET_BUYER, "Mia Buyer", ""], [HELPR, "Yusef Helpr", ""], [OUT, "Oscar Out", ""], [BANNED, "Ben Banned", "banned"]]) {
  await db.query(`INSERT INTO public.profiles (user_id, full_name, handle, ban_status) VALUES ($1, $2, $3, $4)`,
    [u, name, name.split(" ")[0].toLowerCase(), extra || null]);
}
for (const [item, buyer, handover] of [[ITEM_D, DELIV_BUYER, "delivery"], [ITEM_H, HOME_BUYER, "pickup_home"], [ITEM_M, MEET_BUYER, "meetup"]]) {
  await db.query(`INSERT INTO public.declutter_items (id, seller_id, title, status) VALUES ($1, $2, 'Oak chair', 'sold')`, [item, SELLER]);
  await db.query(`INSERT INTO public.declutter_item_private VALUES ($1, '12 Home St, Lafayette, LA', 30.2, -92.0)`, [item]);
  const o = (await db.query(`INSERT INTO public.declutter_orders (buyer_id, status, handover) VALUES ($1, 'paid', $2) RETURNING id`, [buyer, handover])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_cart_items VALUES ($1, $2, 'paid')`, [item, o]);
}
await db.query(`INSERT INTO public.helpr_tasks (id, status, customer_id, pickup_contact_id, helpr_id, stuck_stage, stuck_fault, stuck_choice)
  VALUES ($1, 'picked_up', $2, $3, $4, 'returned', 'helpr', 'repost')`, [TASK, DELIV_BUYER, SELLER, HELPR]);
await db.query(`INSERT INTO public.jobs (title, customer_id) VALUES ('Oscar job', $1)`, [OUT]);
await db.query(`INSERT INTO public.declutter_items (seller_id, title) VALUES ($1, 'Oscar lamp')`, [OUT]);
// OUT was the booked Helpr on POSTER's completed job; both allow sharing; OUT picked its one after photo.
await db.query(`INSERT INTO public.profiles (user_id, full_name, handle, share_job_photos) VALUES ($1, 'Pat Poster', 'pat', true)`, [POSTER]);
await db.query(`UPDATE public.profiles SET share_job_photos = true WHERE user_id = $1`, [OUT]);
await db.query(`INSERT INTO public.jobs (id, title, customer_id, helper_id, status, completed_at, proof_after_urls)
  VALUES ($1, 'Pat yard', $2, $3, 'completed', '2026-11-20T18:00:00Z', ARRAY[$4])`, [OUT_JOB, POSTER, OUT, `${OUT_JOB}/after-1.jpg`]);
const PICK = (await db.query(`INSERT INTO public.profile_job_photos (user_id, job_id, photo_path) VALUES ($1, $2, $3) RETURNING id`,
  [OUT, OUT_JOB, `${OUT_JOB}/after-1.jpg`])).rows[0].id;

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
const address = (sub, item) => as("authenticated", sub, `SELECT pickup_address FROM public.declutter_item_address('${item}')`);

// ── DEC-195 ──
const d = await address(DELIV_BUYER, ITEM_D);
check("DEC-195: the buyer of a Helpr delivery order gets item_not_found, never the seller's address",
  d.error === "item_not_found" && !d.rows, JSON.stringify(d));
const h = await address(HOME_BUYER, ITEM_H);
check("DEC-195: a pickup_home buyer still gets the address", h.rows?.[0]?.pickup_address === "12 Home St, Lafayette, LA", JSON.stringify(h));
const s = await address(SELLER, ITEM_D);
check("DEC-195: the seller still gets their own address", s.rows?.[0]?.pickup_address === "12 Home St, Lafayette, LA", JSON.stringify(s));
const m = await address(MEET_BUYER, ITEM_M);
check("DEC-195: a meetup buyer still gets item_not_found", m.error === "item_not_found", JSON.stringify(m));
// Once the no-Helpr fallback really makes it pickup_home, the buyer reads it (the fallback rule is unchanged here).
await db.query(`UPDATE public.declutter_orders SET handover = 'pickup_home' WHERE buyer_id = $1`, [DELIV_BUYER]);
const d2 = await address(DELIV_BUYER, ITEM_D);
check("DEC-195: after the order turns into pickup_home, that buyer gets the address", d2.rows?.[0]?.pickup_address === "12 Home St, Lafayette, LA", JSON.stringify(d2));
await db.query(`UPDATE public.declutter_orders SET handover = 'delivery' WHERE buyer_id = $1`, [DELIV_BUYER]);

// ── DEC-202 ──
const view = async (sub) => (await as("authenticated", sub, `SELECT public.helpr_task_view('${TASK}') AS v`)).rows?.[0]?.v;
const sellerView = await view(SELLER);
check("DEC-202: the seller (pickup_contact) reads the buyer's choice", sellerView?.role === "pickup_contact" && sellerView?.stuck_choice === "repost",
  `role ${sellerView?.role}, stuck_choice ${sellerView?.stuck_choice}`);
const buyerView = await view(DELIV_BUYER);
check("DEC-202: the buyer still reads it", buyerView?.stuck_choice === "repost");
check("DEC-202: the seller still never reads the buyer's fix note or collect note",
  sellerView && !("stuck_fix_note" in sellerView && sellerView.stuck_fix_note) && !sellerView.stuck_collect_note);

// ── DEC-494 ──
const page = async (role, sub, handle) => (await as(role, sub, `SELECT public.public_profile_by_handle('${handle}') AS p`)).rows?.[0]?.p;
const handleOf = async (role, sub, u) => (await as(role, sub, `SELECT public.handle_for_user('${u}') AS h`)).rows?.[0]?.h;
for (const [role, sub, who] of [["anon", null, "a guest"], ["authenticated", SELLER, "a member"]]) {
  const p = await page(role, sub, "oscar");
  check(`DEC-494: ${who} still opens the page of a member with 3 Declutter strikes`, p?.handle === "oscar", JSON.stringify(p)?.slice(0, 80));
  check(`DEC-494: ...with their open job, and none of their listings`, p?.jobs?.length === 1 && p?.listings?.length === 0 && p?.listing_count === 0,
    `jobs ${p?.jobs?.length}, listings ${p?.listings?.length}/${p?.listing_count}`);
  check(`DEC-494: handle_for_user answers their handle to ${who}`, (await handleOf(role, sub, OUT)) === "oscar");
  check(`DEC-494: a banned member still has no page for ${who}`, (await page(role, sub, "ben")) == null);
  check(`DEC-494: ...and no handle, so both functions still agree`, (await handleOf(role, sub, BANNED)) == null);
}

const hidden = async (u) => (await as("service_role", null, `SELECT public.profile_page_hidden('${u}') AS h`)).rows?.[0]?.h;
check("DEC-494: profile_page_hidden is false for the member with 3 Declutter strikes", (await hidden(OUT)) === false, String(await hidden(OUT)));
check("DEC-494: profile_page_hidden still hides a banned member", (await hidden(BANNED)) === true);
check("DEC-494: profile_page_hidden still hides a NULL member",
  (await as("service_role", null, `SELECT public.profile_page_hidden(NULL) AS h`)).rows?.[0]?.h === true);
for (const [role, sub, who] of [["anon", null, "a guest"], ["authenticated", SELLER, "a member"]]) {
  const w = (await as(role, sub, `SELECT public.public_profile_work_photos('oscar') AS w`)).rows?.[0]?.w;
  check(`DEC-494: ${who} sees that member's picked job photo on their page`,
    Array.isArray(w) && w.length === 1 && w[0].id === PICK && w[0].category === "yard" && w[0].month === "2026-11", JSON.stringify(w));
}
const obj = (await as("service_role", null, `SELECT public.profile_work_photo_object('${PICK}') AS o`)).rows?.[0]?.o;
check("DEC-494: the edge function's lookup still serves that photo", obj === `${OUT_JOB}/after-1.jpg`, String(obj));
await db.query(`UPDATE public.profiles SET ban_status = 'temp_banned' WHERE user_id = $1`, [OUT]);
const wb = (await as("anon", null, `SELECT public.public_profile_work_photos('oscar') AS w`)).rows?.[0]?.w;
check("DEC-494: once that member is temp banned, the photos are gone again", Array.isArray(wb) && wb.length === 0, JSON.stringify(wb));
await db.query(`UPDATE public.profiles SET ban_status = NULL WHERE user_id = $1`, [OUT]);

// ── Grants and settings, unchanged ──
const acl = async (sig) => (await db.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE oid = '${sig}'::regprocedure`)).rows[0];
const aa = await acl("public.declutter_address_access(uuid, uuid)");
check("declutter_address_access: no grant to PUBLIC, anon or authenticated", !/(^|[{,])(=|anon=|authenticated=)X/.test(aa.acl ?? ""), aa.acl);
const tv = await acl("public.helpr_task_view(uuid)");
check("helpr_task_view: SECURITY DEFINER, authenticated + service_role only", tv.prosecdef && tv.acl.includes("authenticated=X") && !/[{,]=X/.test(tv.acl) && !tv.acl.includes("anon=X"), tv.acl);
const ph = await acl("public.profile_page_hidden(uuid)");
check("profile_page_hidden: SECURITY DEFINER, service_role only", ph.prosecdef && ph.acl.includes("service_role=X") &&
  !/(^|[{,])(=|anon=|authenticated=)X/.test(ph.acl), ph.acl);
for (const sig of ["public.public_profile_by_handle(text)", "public.handle_for_user(uuid)"]) {
  const a = await acl(sig);
  check(`${sig}: SECURITY DEFINER, anon + authenticated + service_role, never PUBLIC`,
    a.prosecdef && ["anon=X", "authenticated=X", "service_role=X"].every((g) => a.acl.includes(g)) && !/[{,]=X/.test(a.acl), a.acl);
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

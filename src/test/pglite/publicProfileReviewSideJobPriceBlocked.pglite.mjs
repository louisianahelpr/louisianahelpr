#!/usr/bin/env node
/**
 * PGlite proof for 20261205181600_public_profile_review_side_job_price_blocked (fix queue 12-03 Q4-30):
 *   FTU-0198: each review says its side; helpr.reviews / helpr.review_total / stats.review_count + avg_rating are the
 *             Helpr side only, and 'poster' holds the poster side (reviews, total, stars).
 *   FTU-0199: each open job carries pricing_mode, urgent_fee, is_group_job, helpers_needed and the fee stamp;
 *             customer_id only to the job's own poster.
 *   FTU-0208: blocked_by_me is true only when the viewer blocked the member; false the other way round and for a guest;
 *             blocked_user_id (for Unblock) only to the blocker.
 *
 *   node src/test/pglite/publicProfileReviewSideJobPriceBlocked.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/publicProfileReviewSideJobPriceBlocked.pglite.mjs # RED: 20261203175650's body
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR). The "before" function is
 * cut from its newest definition before this one (20261203175650), with the REAL mask_guest_contact and
 * job_offer_cutoff; everything else it calls is stubbed permissive.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read("20261205181600_public_profile_review_side_job_price_blocked.sql");
const PREV = "20261203175650_q1_07_delivery_address_strikes_profile.sql";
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

const ME = "a0000000-0000-4000-8000-000000000001";
const PAGE = "a0000000-0000-4000-8000-000000000002"; // the page's member
const H1 = "a0000000-0000-4000-8000-000000000003";
const H2 = "a0000000-0000-4000-8000-000000000004";
const BLOCKER = "a0000000-0000-4000-8000-000000000005"; // blocked ME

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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 120,
  date_needed date DEFAULT (now() + interval '3 days')::date, start_time time, date_window_end date,
  location text DEFAULT 'Lafayette, LA', status public.job_status DEFAULT 'open', expires_at timestamptz, parent_job_id uuid,
  payment_status text DEFAULT 'escrow', customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text,
  credential_tier int DEFAULT 0, is_seed boolean DEFAULT false, pricing_mode text NOT NULL DEFAULT 'fixed', urgent_fee numeric,
  is_group_job boolean DEFAULT false, helpers_needed int, helper_fee_flat_cents int, helper_fee_percent numeric
);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, avatar_url text, created_at timestamptz DEFAULT now(),
  handle text, show_in_search boolean, bio text, location text, skills text, portfolio_urls text[],
  is_licensed boolean, license_status text, is_insured boolean, insurance_status text, business_name text,
  email_verified boolean DEFAULT true, ban_status text, is_seed boolean DEFAULT false, anonymized_at timestamptz);
CREATE TABLE public.profile_handles_retired (handle text, user_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
REVOKE ALL ON public.user_blocks FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE public.declutter_items (id uuid DEFAULT gen_random_uuid(), seller_id uuid, title text, current_price_cents int DEFAULT 500,
  area_label text, live_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(), status text DEFAULT 'live',
  seller_hidden boolean DEFAULT false, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_item_photos (id uuid, item_id uuid, position int);
CREATE TABLE public.feature_switches (key text, audience text);
CREATE TABLE public.reviews (rating int, feedback text, tags text[], created_at timestamptz DEFAULT now(), response_text text,
  response_at timestamptz, reviewer_id uuid, reviewee_id uuid, job_id uuid, status text DEFAULT 'published',
  feedback_visible_at timestamptz DEFAULT now() - interval '1 day');
CREATE TABLE public.declutter_wanted (id uuid DEFAULT gen_random_uuid(), what text, category text, max_price_cents int,
  created_at timestamptz DEFAULT now(), user_id uuid, status text DEFAULT 'open', public boolean DEFAULT true,
  removed_at timestamptz, expires_at timestamptz DEFAULT now() + interval '7 days', is_seed boolean DEFAULT false);
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_hidden(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
CREATE FUNCTION public.review_text(f text, t text[]) RETURNS text LANGUAGE sql AS $$ SELECT f $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.get_public_profile_stats(ids uuid[]) RETURNS TABLE(user_id uuid, review_count int, avg_rating numeric,
  completed_jobs_as_helper int, completed_jobs_total int, posted_jobs_total int, on_time_rate numeric,
  repeat_hire_percent numeric, is_id_verified boolean, is_background_checked boolean)
  LANGUAGE sql AS $$ SELECT NULL::uuid, 0, NULL::numeric, 0, 0, 0, NULL::numeric, NULL::numeric, false, false WHERE false $$;
`);
await db.exec(cut("20261114234033_guests_read_masked_job_text.sql", "mask_guest_contact"));
await db.exec(`GRANT EXECUTE ON FUNCTION public.mask_guest_contact(text) TO anon, authenticated, service_role;`);
await db.exec(cut("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));
await db.exec(cut(PREV, "public_profile_by_handle"));
await db.exec(`GRANT EXECUTE ON FUNCTION public.public_profile_by_handle(text) TO PUBLIC, anon, authenticated, service_role;`);
let applied = 0;
if (!skip) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

for (const [u, h] of [[ME, "me"], [PAGE, "page"], [H1, "hone"], [H2, "htwo"], [BLOCKER, "blocker"]]) {
  await db.query(`INSERT INTO public.profiles (user_id, full_name, handle) VALUES ($1, $2, $3)`, [u, h, h]);
}
// PAGE posted two finished jobs (H1 did one, a group job had H1 + H2), and did one job for ME as the Helpr.
await db.exec(`
INSERT INTO public.jobs (id, title, customer_id, helper_id, status) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'posted 1', '${PAGE}', '${H1}', 'completed'),
  ('b0000000-0000-4000-8000-000000000002', 'group', '${PAGE}', '${H1}', 'completed'),
  ('b0000000-0000-4000-8000-000000000003', 'did for me', '${ME}', '${PAGE}', 'completed');
INSERT INTO public.reviews (rating, feedback, reviewer_id, reviewee_id, job_id) VALUES
  (5, 'Paid fast', '${H1}', '${PAGE}', 'b0000000-0000-4000-8000-000000000001'),
  (3, 'Fine', '${H2}', '${PAGE}', 'b0000000-0000-4000-8000-000000000002'),
  (4, 'Good yard work', '${ME}', '${PAGE}', 'b0000000-0000-4000-8000-000000000003'),
  (5, 'Great boss', '${PAGE}', '${ME}', 'b0000000-0000-4000-8000-000000000003');
INSERT INTO public.jobs (title, customer_id, budget, pricing_mode, urgent_fee, is_group_job, helpers_needed, helper_fee_flat_cents, helper_fee_percent)
  VALUES ('open job', '${PAGE}', 120, 'fixed', 10, true, 2, 300, 7.5);
INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${ME}', '${PAGE}'), ('${BLOCKER}', '${ME}');
`);

async function page(role, sub, handle) {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${role};`);
  try {
    return (await db.query(`SELECT public.public_profile_by_handle('${handle}') AS p`)).rows[0].p;
  } finally {
    await db.exec(`RESET ROLE;`);
  }
}

// FTU-0198
const g = await page("anon", null, "page");
const hr = g?.helpr?.reviews ?? [];
check("FTU-0198 Helpr work lists only the review PAGE got as the Helpr", hr.length === 1 && hr[0].feedback === "Good yard work" && hr[0].side === "helpr", JSON.stringify(hr.map((r) => r.feedback)));
check("FTU-0198 helpr.review_total and the trust line's count/stars are the Helpr side", g?.helpr?.review_total === 1 && g?.stats?.review_count === 1 && Number(g?.stats?.avg_rating) === 4, JSON.stringify({ t: g?.helpr?.review_total, s: g?.stats }));
const pr = g?.poster?.reviews ?? [];
check("FTU-0198 poster side: both reviews from Helprs (a group job's second Helpr included), total 2, stars 4", pr.length === 2 && pr.every((r) => r.side === "poster") && g?.poster?.review_total === 2 && Number(g?.poster?.avg_rating) === 4, JSON.stringify(g?.poster));

// FTU-0199
const j = g?.jobs?.[0] ?? {};
check("FTU-0199 the open job carries what Search prices it from", j.pricing_mode === "fixed" && Number(j.urgent_fee) === 10 && j.is_group_job === true && j.helpers_needed === 2 && j.helper_fee_flat_cents === 300 && Number(j.helper_fee_percent) === 7.5, JSON.stringify(j));
check("FTU-0199 a guest is never told the poster's id", "customer_id" in j && j.customer_id === null, JSON.stringify(j.customer_id));
const own = await page("authenticated", PAGE, "page");
check("FTU-0199 the poster's own page carries their id, so their price stays the budget", own?.jobs?.[0]?.customer_id === PAGE, JSON.stringify(own?.jobs?.[0]?.customer_id));

// FTU-0208
const blocked = await page("authenticated", ME, "page");
check("FTU-0208 I blocked PAGE: blocked_by_me is true", blocked?.blocked_by_me === true, JSON.stringify(blocked?.blocked_by_me));
const blockedMe = await page("authenticated", ME, "blocker");
check("FTU-0208 BLOCKER blocked me: the page never says so (false)", blockedMe?.blocked_by_me === false, JSON.stringify(blockedMe?.blocked_by_me));
check("FTU-0208 ...and gets PAGE's id for Unblock", blocked?.blocked_user_id === PAGE, JSON.stringify(blocked?.blocked_user_id));
check("FTU-0208 nobody else gets the id (the blocked side, a guest)", blockedMe?.blocked_user_id == null && g?.blocked_user_id == null && "blocked_user_id" in g, JSON.stringify([blockedMe?.blocked_user_id, g?.blocked_user_id]));
check("FTU-0208 a guest: false", g?.blocked_by_me === false, JSON.stringify(g?.blocked_by_me));
const clean = await page("authenticated", H1, "page");
check("FTU-0208 an unrelated member: false", clean?.blocked_by_me === false, JSON.stringify(clean?.blocked_by_me));

const acl = (await db.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE oid = 'public.public_profile_by_handle(text)'::regprocedure`)).rows[0];
check("still SECURITY DEFINER", acl.prosecdef === true);
check("grants: anon, authenticated, service_role; never PUBLIC", ["anon=X", "authenticated=X", "service_role=X"].every((x) => acl.acl.includes(x)) && !/[{,]=X/.test(acl.acl), acl.acl);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

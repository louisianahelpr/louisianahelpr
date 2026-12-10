#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-55, DEC-573: 20261210211000_q4_55_dec573_reported_listing_copy_and_admin_read.sql,
 * applied 3x for replay-safety, over the REAL report_message_party_and_copy (its newest CREATE, 20261112094500) and its
 * trigger, so the proof shows the new trigger runs after that one clears the copy.
 *   A listing report keeps "Item: / Price: / words / Photos:"; a listing the reporter can't be shown (paused, hidden,
 *   held) is refused as not found; the seller can't report their own; a buyer of a sold listing can.
 *   declutter_admin_item reads a paused listing with its photos and review note for an admin, refuses a member, and
 *   says not found for a missing id.
 *
 *   node src/test/pglite/dec573ReportedListing.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec573ReportedListing.pglite.mjs  # RED: no copy, no admin read
 *
 * Stubbed, and said so: tables cut to the columns read (the trigger's other ROWTYPE tables are bare); auth.uid from
 * request.uid; has_role reads user_roles; require_feature always on; is_server_context reads request.server;
 * seed_hidden_in_discovery is true. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261210211000_q4_55_dec573_reported_listing_copy_and_admin_read.sql";
const OLD_TRIGGER_FN = "20261112094500_shops_review_report.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: only the old trigger (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 3) + tag.length + 1);
}
const U = (n) => `5a730000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), MEMBER = U(3), ADMIN = U(9);
const LIVE = U(11), PAUSED = U(12), HIDDEN = U(13), SOLD = U(14);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE
    AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $f$;
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE
    AS $f$ SELECT coalesce(current_setting('request.server', true), '') = 'on' $f$;
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, description text, status text,
    current_price_cents integer, seller_hidden boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false,
    category text NOT NULL DEFAULT 'home', condition_stars integer NOT NULL DEFAULT 4);
  CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, storage_path text,
    position integer, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, review_note text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, status text);
  CREATE TABLE public.messages (id uuid); CREATE TABLE public.declutter_wanted (id uuid);
  CREATE TABLE public.declutter_questions (id uuid); CREATE TABLE public.declutter_reviews (id uuid);
  CREATE TABLE public.declutter_orders (id uuid); CREATE TABLE public.shops (id uuid); CREATE TABLE public.shop_items (id uuid);
  CREATE TABLE public.shop_talk_messages (id uuid); CREATE TABLE public.shop_talks (id uuid);
  CREATE TABLE public.rental_listings (id uuid); CREATE TABLE public.home_talk_messages (id uuid);
  CREATE TABLE public.home_talks (id uuid); CREATE TABLE public.shop_reviews (id uuid); CREATE TABLE public.shop_orders (id uuid);
  CREATE TABLE public.reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid, reported_type text,
    reported_id uuid, reported_content text);
  INSERT INTO public.declutter_items (id, seller_id, title, description, status, current_price_cents, seller_hidden) VALUES
    ('${LIVE}', '${SELLER}', 'Oak rocking chair', 'Call me at 555-0100 off the app', 'live', 4050, false),
    ('${PAUSED}', '${SELLER}', 'Paused lamp', 'Brass lamp', 'paused', 1500, false),
    ('${HIDDEN}', '${SELLER}', 'Hidden rug', '', 'live', 2000, true),
    ('${SOLD}', '${SELLER}', 'Sold table', 'Pine table', 'sold', 6000, false);
  INSERT INTO public.declutter_item_photos (item_id, storage_path, position) VALUES
    ('${LIVE}', '${SELLER}/chair-2.jpg', 2), ('${LIVE}', '${SELLER}/chair-1.jpg', 1), ('${PAUSED}', '${SELLER}/lamp.jpg', 1);
  INSERT INTO public.declutter_item_private VALUES ('${PAUSED}', 'Paused after a report');
  INSERT INTO public.declutter_cart_items (item_id, buyer_id, status) VALUES ('${SOLD}', '${BUYER}', 'paid');
`);
await db.exec(fnFrom(OLD_TRIGGER_FN, "report_message_party_and_copy"));
await db.exec(`CREATE TRIGGER trg_report_message_party_and_copy BEFORE INSERT ON public.reports
  FOR EACH ROW EXECUTE FUNCTION public.report_message_party_and_copy();`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));

const as = async (uid) => db.exec(`SELECT set_config('request.uid', '${uid}', false)`);
async function report(uid, itemId) {
  await as(uid);
  try {
    const r = await db.query(`INSERT INTO public.reports (reporter_id, reported_type, reported_id) VALUES ($1, 'declutter_item', $2)
      RETURNING reported_content`, [uid, itemId]);
    return { content: r.rows[0].reported_content };
  } catch (e) {
    return { error: e.message };
  }
}

const live = await report(MEMBER, LIVE);
check(live.content === `Item: Oak rocking chair\nPrice: $40.50\nCall me at 555-0100 off the app\nPhotos: ${SELLER}/chair-1.jpg, ${SELLER}/chair-2.jpg`,
  "DEC-573 a live listing report keeps title, price, words and photos in order", live);
check((await report(MEMBER, PAUSED)).error === "report_target_not_found", "DEC-573 a paused listing a member can't see is not found");
check((await report(MEMBER, HIDDEN)).error === "report_target_not_found", "DEC-573 a seller-hidden listing is not found");
check((await report(SELLER, LIVE)).error === "report_own_content", "DEC-573 the seller can't report their own listing");
const sold = await report(BUYER, SOLD);
check(sold.content === "Item: Sold table\nPrice: $60.00\nPine table", "DEC-573 the buyer of a sold listing can report it, no photos line when none", sold);
await db.exec(`SELECT set_config('request.server', 'on', false)`);
check((await report(MEMBER, PAUSED)).content?.startsWith("Item: Paused lamp") === true, "DEC-573 server context reports any listing");
await db.exec(`SELECT set_config('request.server', '', false)`);
await db.exec(`UPDATE public.declutter_items SET description = 'edited later' WHERE id = '${LIVE}'`);
const kept = await db.query(`SELECT reported_content FROM public.reports WHERE reported_id = '${LIVE}' LIMIT 1`);
check(kept.rows[0]?.reported_content?.includes("555-0100") === true, "DEC-573 the copy stays after the seller edits the listing");

async function adminRead(uid, id) {
  await as(uid);
  try {
    return { row: (await db.query(`SELECT public.declutter_admin_item($1) AS j`, [id])).rows[0].j };
  } catch (e) {
    return { error: e.message };
  }
}
const a = await adminRead(ADMIN, PAUSED);
check(a.row?.status === "paused" && a.row?.title === "Paused lamp" && a.row?.price_cents === 1500
  && JSON.stringify(a.row?.photo_paths) === JSON.stringify([`${SELLER}/lamp.jpg`]) && a.row?.review_note === "Paused after a report",
  "DEC-573 declutter_admin_item reads a paused listing, its photos and review note", a);
check((await adminRead(MEMBER, PAUSED)).error === "not_admin", "DEC-573 declutter_admin_item refuses a member");
check((await adminRead(ADMIN, U(99))).error === "item_not_found", "DEC-573 declutter_admin_item says not found for a missing id");

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);

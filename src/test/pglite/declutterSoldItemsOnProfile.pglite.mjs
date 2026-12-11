#!/usr/bin/env node
/**
 * PGlite proof for 20261210211744_declutter_sold_items_on_profile.sql (owner 12-10: "on my helpr account all my sold
 * things should show on my profile").
 *
 *   node src/test/pglite/declutterSoldItemsOnProfile.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSoldItemsOnProfile.pglite.mjs # RED: the count before it, no list
 *
 * Checks: the "Sold" list holds both a Declutter sale and a sold-elsewhere item, newest first, with only item_id,
 * title, price_cents, sold_at and cover_path (no buyer, order, address or amount paid); the price is the listed price,
 * not the accepted offer; declutter_seller_sold_count equals the list's length; test data, a test buyer, the seller's
 * own second account, a full refund, a $0 item, a block and a banned seller stay out; the limit caps the rows; a guest
 * is refused (EXECUTE for authenticated only); a sale whose listing was deleted still shows and still counts.
 *
 * The "before" count is cut from its newest definition before this migration (20261208040000). Stubbed (said in the
 * SQL below): require_feature (on), seed_hidden_for (true), is_test_member, profile_review_same_person,
 * declutter_full_refund_cents (the order's line prices). pglite is not a dependency (CLAUDE.md): loaded from
 * ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261210211744_declutter_sold_items_on_profile.sql");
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
const TESTER = "b0000000-0000-4000-8000-000000000003";
const TWIN = "b0000000-0000-4000-8000-000000000004";
const VIEWER = "b0000000-0000-4000-8000-000000000005";
const BLOCKER = "b0000000-0000-4000-8000-000000000006";
const BANNED = "b0000000-0000-4000-8000-000000000007";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, ban_status text, auto_suspended_until timestamptz,
  under_13_blocked_at timestamptz, is_seed boolean DEFAULT false, full_name text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  price_cents int DEFAULT 500, current_price_cents int DEFAULT 500, status text DEFAULT 'live', area_label text DEFAULT 'Lafayette',
  is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  admin_approved_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_flag_reason text, ai_checked_at timestamptz);
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, storage_path text, position int);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, status text,
  handed_over_at timestamptz, closed_at timestamptz, created_at timestamptz DEFAULT now(), is_seed boolean DEFAULT false,
  total_cents int);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid,
  price_cents int, list_price_cents int, item_title text, buyer_id uuid);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_cents int);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, refund_id uuid);
GRANT USAGE ON SCHEMA public TO anon, authenticated;
-- Stubs, said so: the switch is on; test accounts are hidden from every viewer; the full refund is the order's lines.
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql
  AS $$ SELECT (a = '${TWIN}'::uuid AND b = '${SELLER}'::uuid) OR (a = '${SELLER}'::uuid AND b = '${TWIN}'::uuid) $$;
CREATE FUNCTION public.declutter_full_refund_cents(o uuid) RETURNS integer LANGUAGE sql
  AS $$ SELECT coalesce((SELECT sum(price_cents)::int FROM public.declutter_cart_items WHERE order_id = o), 0) $$;
INSERT INTO public.profiles (user_id, ban_status) VALUES
  ('${SELLER}', NULL), ('${BUYER}', NULL), ('${TESTER}', NULL), ('${TWIN}', NULL), ('${VIEWER}', NULL), ('${BLOCKER}', NULL),
  ('${BANNED}', 'banned');
INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${BLOCKER}', '${SELLER}');
`);
// The count as it was (newest definition before this migration).
await db.exec(cut("20261208040000_declutter_reviews_badges_close_and_notify.sql", "declutter_seller_sold_count"));
await db.exec(`GRANT EXECUTE ON FUNCTION public.declutter_seller_sold_count(uuid) TO authenticated`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);

async function item({ seller = SELLER, title, price = 2000, status = "sold", seed = false, daysAgo = 1, photo = true } = {}) {
  const id = (await db.query(`INSERT INTO public.declutter_items (seller_id, title, price_cents, current_price_cents, status, is_seed, updated_at)
    VALUES ($1, $2, $3, $3, $4, $5, now() - make_interval(days => $6)) RETURNING id`, [seller, title, price, status, seed, daysAgo])).rows[0].id;
  if (photo) {
    await db.query(`INSERT INTO public.declutter_item_photos (item_id, storage_path, position) VALUES ($1, $2, 1), ($1, $3, 0)`,
      [id, `${seller}/declutter/${id}/second.jpg`, `${seller}/declutter/${id}/cover.jpg`]);
  }
  return id;
}
async function sale(itemId, { seller = SELLER, buyer = BUYER, paid = 1500, list = 2000, daysAgo = 1, seed = false, status = "handed_over" } = {}) {
  const o = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at, is_seed, total_cents)
    VALUES ($1, $2, $3, now() - make_interval(days => $4), $5, $6) RETURNING id`, [seller, buyer, status, daysAgo, seed, paid])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_cart_items (order_id, item_id, price_cents, list_price_cents, item_title, buyer_id)
    VALUES ($1, $2, $3, $4, (SELECT title FROM public.declutter_items WHERE id = $2), $5)`, [o, itemId, paid, list, buyer]);
  return o;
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

// The world: what counts.
const desk = await item({ title: "Oak desk", daysAgo: 5 });
await sale(desk, { daysAgo: 5, paid: 1500 }); // accepted an offer: paid 15, listed 20
const lamp = await item({ title: "Brass lamp", status: "sold_elsewhere", price: 1200, daysAgo: 2 });
const boots = await item({ title: "Rain boots", status: "sold_elsewhere", price: 2000, daysAgo: 10, photo: false });
// What does not.
const free = await item({ title: "Free box", status: "sold_elsewhere", price: 0, daysAgo: 1 });
const seedElsewhere = await item({ title: "Fixture chair", status: "sold_elsewhere", seed: true, daysAgo: 1 });
await sale(await item({ title: "Tester sale" }), { buyer: TESTER });
await sale(await item({ title: "Twin sale" }), { buyer: TWIN });
await sale(await item({ title: "Seed order" }), { seed: true });
await sale(await item({ title: "Not handed over" }), { status: "paid" });
const refunded = await sale(await item({ title: "Refunded" }), { paid: 900 });
const rf = (await db.query(`INSERT INTO public.declutter_refunds (refund_cents) VALUES (900) RETURNING id`)).rows[0].id;
await db.query(`INSERT INTO public.declutter_refund_requests (order_id, status, refund_id) VALUES ($1, 'agreed', $2)`, [refunded, rf]);
await item({ title: "Still live", status: "live" });
await item({ seller: BANNED, title: "Banned seller's", status: "sold_elsewhere" });
// Security review 12-10: held by the automatic check and never cleared = stays out; cleared by an admin after = counts.
const flagged = await item({ title: "Flagged chair", status: "sold_elsewhere", daysAgo: 1 });
await db.query(`INSERT INTO public.declutter_item_private (item_id, ai_flag_reason, ai_checked_at) VALUES ($1, 'Weapon', now() - interval '1 day')`, [flagged]);
const cleared = await item({ title: "Cleared rug", status: "sold_elsewhere", daysAgo: 20 });
await db.query(`INSERT INTO public.declutter_item_private (item_id, ai_flag_reason, ai_checked_at) VALUES ($1, 'Unsure', now() - interval '30 days')`, [cleared]);
await db.query(`UPDATE public.declutter_items SET admin_approved_at = now() - interval '25 days' WHERE id = $1`, [cleared]);

let r = await as(VIEWER, `SELECT * FROM public.declutter_seller_sold_items('${SELLER}')`);
const rows = r.rows ?? [];
check("the list answers a signed-in member", !r.error, r.error);
check("both kinds show: a Declutter sale and the sold-elsewhere items", rows.length === 4
  && rows.some((x) => x.item_id === desk) && rows.some((x) => x.item_id === lamp) && rows.some((x) => x.item_id === boots),
  rows.map((x) => x.title).join(", "));
check("newest first", rows.map((x) => x.title).join("|") === "Brass lamp|Oak desk|Rain boots|Cleared rug", rows.map((x) => x.title).join("|"));
const cols = r.rows?.[0] ? Object.keys(r.rows[0]).sort().join(",") : "";
check("only public-safe columns (no buyer, order, address or amount paid)", cols === "cover_path,item_id,price_cents,sold_at,title", cols);
const deskRow = rows.find((x) => x.item_id === desk);
check("a Declutter sale shows the listed price, not what was paid", deskRow?.price_cents === 2000, String(deskRow?.price_cents));
check("the cover is the first photo by position", deskRow?.cover_path?.endsWith("/cover.jpg") === true, deskRow?.cover_path);
check("an item with no photo still shows (cover null)", rows.find((x) => x.item_id === boots)?.cover_path === null);
check("a listing the automatic check held (never cleared) stays out; one an admin cleared after shows",
  !rows.some((x) => x.item_id === flagged) && rows.some((x) => x.item_id === cleared));
check("free, test, refunded, test-buyer, twin and live items stay out",
  !rows.some((x) => [free, seedElsewhere].includes(x.item_id) || ["Tester sale", "Twin sale", "Seed order", "Not handed over", "Refunded", "Still live"].includes(x.title)));

r = await as(VIEWER, `SELECT public.declutter_seller_sold_count('${SELLER}') AS n`);
check("the count includes sold-elsewhere items and equals the list", r.rows?.[0]?.n === 4, `count ${r.rows?.[0]?.n ?? r.error}`);

r = await as(VIEWER, `SELECT * FROM public.declutter_seller_sold_items('${SELLER}', 2)`);
check("the limit caps the rows", r.rows?.length === 2, String(r.rows?.length ?? r.error));
r = await as(BLOCKER, `SELECT (SELECT count(*)::int FROM public.declutter_seller_sold_items('${SELLER}')) AS l, public.declutter_seller_sold_count('${SELLER}') AS n`);
check("nothing across a block", r.rows?.[0]?.l === 0 && r.rows?.[0]?.n === 0, JSON.stringify(r.rows ?? r.error));
r = await as(VIEWER, `SELECT (SELECT count(*)::int FROM public.declutter_seller_sold_items('${BANNED}')) AS l, public.declutter_seller_sold_count('${BANNED}') AS n`);
check("nothing for a banned seller", r.rows?.[0]?.l === 0 && r.rows?.[0]?.n === 0, JSON.stringify(r.rows ?? r.error));
r = await as(null, `SELECT * FROM public.declutter_seller_sold_items('${SELLER}')`);
check("a guest is refused", !!r.error, r.error ?? "answered");
const prox = (await db.query(`SELECT p.proacl::text AS acl FROM pg_proc p WHERE p.proname = 'declutter_seller_sold_items'`)).rows[0]?.acl ?? "";
check("the list is granted to signed-in members only (not anon, not PUBLIC)", /authenticated=X/.test(prox) && !/(^|[{,])=X/.test(prox) && !/anon=X/.test(prox), prox);
// A sale whose listing was later deleted (item_id SET NULL, 20261021204947): still listed, under the line's own id and saved title.
const gone = await item({ title: "Deleted later", daysAgo: 3 });
await sale(gone, { daysAgo: 3 });
await db.query(`UPDATE public.declutter_cart_items SET item_id = NULL WHERE item_id = $1`, [gone]);
await db.query(`DELETE FROM public.declutter_items WHERE id = $1`, [gone]);
r = await as(VIEWER, `SELECT (SELECT json_agg(t) FROM public.declutter_seller_sold_items('${SELLER}') t) AS l, public.declutter_seller_sold_count('${SELLER}') AS n`);
const l2 = r.rows?.[0]?.l ?? [];
check("a sale whose listing was deleted still shows, with an id and its title, and the count still matches",
  l2.length === 5 && r.rows?.[0]?.n === 5 && l2.some((x) => x.title === "Deleted later" && x.item_id), JSON.stringify(r.rows ?? r.error));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

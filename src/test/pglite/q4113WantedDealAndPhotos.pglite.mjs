#!/usr/bin/env node
/**
 * PGlite proof for 20261211200000 (Q4-113, DEC-416 + DEC-423): declutter_my_wanted
 *   - each reply carries 'deal', the newest cart line's status for that offer and buyer (null with no line),
 *   - the post carries photos_held and photos_cleared.
 *
 *   node src/test/pglite/q4113WantedDealAndPhotos.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/q4113WantedDealAndPhotos.pglite.mjs # RED: the previous body
 *   MUTANT=deal|photos|oldest node ...                                          # each must FAIL
 *
 * World: the PREVIOUS body (20261112052501) with the tables it reads; require_feature, declutter_wanted_pairs and
 * declutter_seller_hidden are stubbed (no-op, no rows, false), declutter_names_hidden is false, are_users_blocked reads
 * user_blocks, member_display_name is first name only. Said so: none of these is under test.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = readdirSync(MIG_DIR).find((f) => f.endsWith("_q4_113_my_wanted_deal_and_photo_state.sql"));
if (!THIS) throw new Error("migration not found");
const prevText = readFileSync(MIG_DIR + "20261112052501_names_hidden_wanted_listed_shop_talk.sql", "utf8");
const ps = prevText.indexOf("CREATE OR REPLACE FUNCTION public.declutter_my_wanted()");
const pe = prevText.indexOf("GRANT EXECUTE ON FUNCTION public.declutter_my_wanted()");
const prev = prevText.slice(ps, prevText.indexOf("\n", pe) + 1);

const MUTANTS = {
  deal: ["'deal', (SELECT c.status", "'deal', (SELECT 'x'::text WHERE false AND c.status IS NULL OR (SELECT c.status"],
  photos: ["           w.photos_held,\n           w.photos_cleared\n", "           ARRAY[]::text[],\n           ARRAY[]::text[]\n"],
  oldest: ["ORDER BY c.created_at DESC LIMIT 1),\n                               'photo_path'", "ORDER BY c.created_at ASC LIMIT 1),\n                               'photo_path'"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
const MUTANT = process.env.MUTANT ?? "";
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || mig.split(m[0]).length !== 2) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}
if (MUTANT === "deal") mig = mig.replace("'deal', (SELECT 'x'::text WHERE false AND c.status IS NULL OR (SELECT c.status", "'deal', (SELECT NULL::text WHERE false) , 'dealx', (SELECT c.status");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const WANDA = U(1), S1 = U(2), S2 = U(3), S3 = U(4), S4 = U(5), S5 = U(6);
const W1 = "33333333-0000-0000-0000-000000000001";
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const O = (n) => `66666666-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, current_price_cents integer, status text);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE TABLE public.declutter_wanted (id uuid PRIMARY KEY, user_id uuid, what text, category text, max_price_cents integer,
    radius_miles numeric, status text, expires_at timestamptz, created_at timestamptz DEFAULT now(), public boolean,
    photo_paths text[], removed_at timestamptz, photos_cleared text[] NOT NULL DEFAULT '{}', photos_held text[] NOT NULL DEFAULT '{}');
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, seller_id uuid, buyer_id uuid, wanted_id uuid,
    amount_cents integer, status text, awaiting text, respond_by timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
  CREATE TABLE public.declutter_cart_items (offer_id uuid, buyer_id uuid, status text, checkout_by timestamptz,
    created_at timestamptz DEFAULT clock_timestamp());
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.declutter_wanted_pairs(a uuid, b uuid, c boolean) RETURNS TABLE(item_id uuid) LANGUAGE sql STABLE AS
    $f$ SELECT NULL::uuid WHERE false $f$;
  CREATE FUNCTION public.declutter_seller_hidden(a uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT split_part(n, ' ', 1) $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.user_blocks x WHERE (x.blocker_id = a AND x.blocked_id = b) OR (x.blocker_id = b AND x.blocked_id = a)) $f$;
  INSERT INTO public.profiles VALUES ('${WANDA}', 'Wanda Wade'), ('${S1}', 'Ann Savoie'), ('${S2}', 'Bea Broussard'),
    ('${S3}', 'Cal Comeaux'), ('${S4}', 'Dee Dupre'), ('${S5}', 'Eve Fontenot');
  INSERT INTO public.declutter_wanted (id, user_id, what, max_price_cents, radius_miles, status, expires_at, public, photo_paths, photos_cleared, photos_held)
    VALUES ('${W1}', '${WANDA}', 'Lamp', 5000, 10, 'open', now() + interval '5 days', true, ARRAY['a.jpg','b.jpg','c.jpg'], ARRAY['a.jpg'], ARRAY['b.jpg']);
  INSERT INTO public.declutter_items (id, seller_id, title, current_price_cents, status) VALUES
    ('${I(1)}', '${S1}', 'Paid lamp', 3000, 'sold'), ('${I(2)}', '${S2}', 'Missed lamp', 3000, 'live'),
    ('${I(3)}', '${S3}', 'Cancelled lamp', 3000, 'live'), ('${I(4)}', '${S4}', 'No line lamp', 3000, 'live'),
    ('${I(5)}', '${S5}', 'Retried lamp', 3000, 'live');
  INSERT INTO public.declutter_offers (id, item_id, seller_id, buyer_id, wanted_id, amount_cents, status, awaiting) VALUES
    ('${O(1)}', '${I(1)}', '${S1}', '${WANDA}', '${W1}', 3000, 'accepted', 'buyer'),
    ('${O(2)}', '${I(2)}', '${S2}', '${WANDA}', '${W1}', 3000, 'accepted', 'buyer'),
    ('${O(3)}', '${I(3)}', '${S3}', '${WANDA}', '${W1}', 3000, 'accepted', 'buyer'),
    ('${O(4)}', '${I(4)}', '${S4}', '${WANDA}', '${W1}', 3000, 'open', 'buyer'),
    ('${O(5)}', '${I(5)}', '${S5}', '${WANDA}', '${W1}', 3000, 'accepted', 'buyer');
  INSERT INTO public.declutter_cart_items (offer_id, buyer_id, status, created_at) VALUES
    ('${O(1)}', '${WANDA}', 'paid', now()), ('${O(2)}', '${WANDA}', 'missed', now()), ('${O(3)}', '${WANDA}', 'cancelled_by_seller', now()),
    ('${O(5)}', '${WANDA}', 'missed', now() - interval '2 days'), ('${O(5)}', '${WANDA}', 'in_cart', now() - interval '1 day');
  ${prev}
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(mig); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${THIS} x${runs} -> ${applyError ?? "ok"}`);

await db.exec(`SELECT set_config('request.jwt.claim.sub', '${WANDA}', false)`);
const rows = (await db.query("SELECT * FROM public.declutter_my_wanted()")).rows;
const post = rows[0];
const deal = (title) => post?.replies?.find((r) => r.item_title === title)?.deal;
check(deal("Paid lamp") === "paid", `DEC-416: a paid line -> paid (${deal("Paid lamp")})`);
check(deal("Missed lamp") === "missed", `DEC-416: a missed line -> missed (${deal("Missed lamp")})`);
check(deal("Cancelled lamp") === "cancelled_by_seller", `DEC-416: cancelled by the seller (${deal("Cancelled lamp")})`);
check(deal("No line lamp") === null, `DEC-416: no cart line -> null (${deal("No line lamp")})`);
check(deal("Retried lamp") === "in_cart", `DEC-416: the NEWEST line wins (missed, then in_cart) -> in_cart (${deal("Retried lamp")})`);
check(JSON.stringify(post?.photos_held) === '["b.jpg"]', `DEC-423: photos_held (${JSON.stringify(post?.photos_held)})`);
check(JSON.stringify(post?.photos_cleared) === '["a.jpg"]', `DEC-423: photos_cleared (${JSON.stringify(post?.photos_cleared)})`);
check(rows.length === 1 && post.replies.length === 5, "one post and all five replies, nothing dropped");
const anon = await db.query("SELECT has_function_privilege('anon', 'public.declutter_my_wanted()', 'EXECUTE') AS a, has_function_privilege('authenticated', 'public.declutter_my_wanted()', 'EXECUTE') AS b").catch(() => ({ rows: [{}] }));
check(anon.rows[0].a === false && anon.rows[0].b === true, "grants: anon none, authenticated yes");

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);

#!/usr/bin/env node
/**
 * PGlite proof for 20261203154627_listed_for_me_shows_the_listing (fix queue 12-03, DEC-522): the seller's
 * "Waiting for your approval" rows carry the description, category, condition, size, town, cover photo, photo
 * count and whether the price drops, so she sees the listing a Helpr wrote before she approves it. Same rows, same
 * name rule, same grants as before.
 *
 *   node src/test/pglite/listedForMeShowsTheListing.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/listedForMeShowsTheListing.pglite.mjs # RED: the body before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203154627_listed_for_me_shows_the_listing.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the body before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `40000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), HELPR = id(2), OTHER = id(3), ITEM = id(10), ITEM2 = id(11), ITEM3 = id(12), ITEM4 = id(13), JOB = id(20);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, price_cents integer, status text,
  description text, category text, condition_stars smallint, delivery_size text, area_label text, drops_stopped boolean DEFAULT false,
  sale_mode text NOT NULL DEFAULT 'offers', drop_pct smallint NOT NULL DEFAULT 5);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer);
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, storage_path text, position integer, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_listed_for_seller (item_id uuid, job_id uuid, seller_id uuid, helpr_id uuid, sent_at timestamptz, created_at timestamptz DEFAULT now());
INSERT INTO public.profiles VALUES ('${HELPR}', 'Dana Rivers');
INSERT INTO public.declutter_items VALUES
  ('${ITEM}', '${SELLER}', 'Oak dresser', 4000, 'pending_seller_approval', 'Solid oak, six drawers.', 'furniture', 4, 'large', 'Mandeville', false),
  ('${ITEM2}', '${SELLER}', 'Lamp', 1500, 'pending_seller_approval', 'Brass lamp.', 'home', 3, 'small', 'Covington', false);
-- DEC-522 review: a lowest price under the price that the sweep never drops to (a 0 step; an auction).
INSERT INTO public.declutter_items (id, seller_id, title, price_cents, status, drop_pct, sale_mode) VALUES
  ('${ITEM3}', '${SELLER}', 'Rug', 3000, 'pending_seller_approval', 0, 'offers'),
  ('${ITEM4}', '${SELLER}', 'Clock', 3000, 'pending_seller_approval', 10, 'auction');
INSERT INTO public.declutter_item_private VALUES ('${ITEM}', 2500), ('${ITEM2}', 1500), ('${ITEM3}', 1000), ('${ITEM4}', 1000);
INSERT INTO public.declutter_item_photos (item_id, storage_path, position) VALUES
  ('${ITEM}', 'h/declutter/i/2.jpg', 2), ('${ITEM}', 'h/declutter/i/1.jpg', 1), ('${ITEM}', 'h/declutter/i/3.jpg', 3);
INSERT INTO public.declutter_listed_for_seller VALUES ('${ITEM}', '${JOB}', '${SELLER}', '${HELPR}', now()), ('${ITEM2}', '${JOB}', '${SELLER}', '${HELPR}', now()),
  ('${ITEM3}', '${JOB}', '${SELLER}', '${HELPR}', now()), ('${ITEM4}', '${JOB}', '${SELLER}', '${HELPR}', now());
GRANT USAGE ON SCHEMA public TO authenticated, anon;
`);
if (MODE) await db.exec(bodyBefore("declutter_listed_for_me"));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`); };
const rows = async () => (await db.query(`SELECT * FROM public.declutter_listed_for_me()`)).rows;

await as(SELLER);
const mine = await rows();
const dresser = mine.find((r) => r.item_id === ITEM) ?? {};
const lamp = mine.find((r) => r.item_id === ITEM2) ?? {};
check("the seller still gets every waiting row, with the Helpr's first name", mine.length === 4 && dresser.helpr_first_name === "Dana");
check("each row carries the description the Helpr wrote", dresser.description === "Solid oak, six drawers.", String(dresser.description));
check("and the category, condition, size and town", dresser.category === "furniture" && dresser.condition_stars === 4 && dresser.delivery_size === "large" && dresser.area_label === "Mandeville");
check("the cover is the first photo by position, with the count", dresser.cover_path === "h/declutter/i/1.jpg" && dresser.photo_count === 3, `${dresser.cover_path} ${dresser.photo_count}`);
check("a row with no photo says 0 and no cover", lamp.photo_count === 0 && lamp.cover_path === null);
check("drops_on: a lowest price under the price drops; equal prices do not", dresser.drops_on === true && lamp.drops_on === false);
const rug = mine.find((r) => r.item_id === ITEM3) ?? {};
const clock = mine.find((r) => r.item_id === ITEM4) ?? {};
check("drops_on follows the sweep: a 0 step or an auction never drops, even with a lowest price", rug.drops_on === false && clock.drops_on === false, `${rug.drops_on} ${clock.drops_on}`);
await as(OTHER);
check("another member sees none of them", (await rows()).length === 0);
let anonRefused = false;
try { await as(null, "anon"); await rows(); } catch (e) { anonRefused = /permission denied/.test(e.message); }
check("anon may not run it", anonRefused);

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * PGlite proof for 20261203175350_helpr_job_listings_hide_taken_over (fix queue 12-03, DEC-522 second review): once
 * the seller takes a listing her Helpr wrote over as her own draft ("Edit before approving"), the Helpr's list shows
 * none of it (not her new title, description, price, town or photos) and reads 'taken_over', not 'approved'. Once she
 * posts it, it is public and reads 'approved' again.
 *
 *   node src/test/pglite/helprJobListingsHideTakenOver.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/helprJobListingsHideTakenOver.pglite.mjs # RED: 20261203171626's body
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const PREV_FILE = "20261203171626_edit_listed_for_me_before_approving.sql";
const NEW_FILE = "20261203175350_helpr_job_listings_hide_taken_over.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the body before it (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `61000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), HELPR = id(2), ITEM = id(10), ITEM2 = id(11), JOB = id(20);

// The newest file before NEW_FILE that defines these functions is PREV_FILE (checked, so a later restatement is seen).
const newest = readdirSync(MIG).filter((f) => f.endsWith(".sql") && f < NEW_FILE
  && /FUNCTION\s+public\.declutter_helpr_job_listings\s*\(/i.test(readFileSync(MIG + f, "utf8"))).sort().at(-1);
check("the body before this file is 20261203171626's", newest === PREV_FILE, newest);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
CREATE FUNCTION public.declutter_list_for_seller_job(j uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT '${SELLER}'::uuid $$;
CREATE FUNCTION public.declutter_notify(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, helper_id uuid, category text, status text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, description text, category text,
  condition_stars smallint, delivery_size text, price_cents integer, area_label text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer);
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid);
CREATE TABLE public.declutter_listed_for_seller (item_id uuid PRIMARY KEY, job_id uuid, seller_id uuid, helpr_id uuid,
  sent_at timestamptz, decided_at timestamptz, created_at timestamptz DEFAULT now());
INSERT INTO public.jobs VALUES ('${JOB}', '${HELPR}', 'declutter_help', 'in_progress');
INSERT INTO public.declutter_items (id, seller_id, title, description, category, condition_stars, delivery_size, price_cents, area_label, status) VALUES
  ('${ITEM}', '${SELLER}', 'Oak dresser', 'Solid oak', 'furniture', 4, 'large', 4000, 'Mandeville', 'pending_seller_approval'),
  ('${ITEM2}', '${SELLER}', 'Lamp', 'Brass lamp', 'home', 3, 'small', 1500, 'Covington', 'pending_seller_approval');
INSERT INTO public.declutter_item_private VALUES ('${ITEM}', 2500), ('${ITEM2}', 1000);
INSERT INTO public.declutter_item_photos (item_id) VALUES ('${ITEM}'), ('${ITEM2}');
INSERT INTO public.declutter_listed_for_seller (item_id, job_id, seller_id, helpr_id, sent_at) VALUES
  ('${ITEM}', '${JOB}', '${SELLER}', '${HELPR}', now()), ('${ITEM2}', '${JOB}', '${SELLER}', '${HELPR}', now());
GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
`);
await db.exec(readFileSync(MIG + PREV_FILE, "utf8"));
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`); };
const helprRow = async (item) => { await as(HELPR); const r = (await db.query(`SELECT * FROM public.declutter_helpr_job_listings($1)`, [JOB])).rows; await db.exec("RESET ROLE"); return r.find((x) => x.item_id === item) ?? {}; };

// The seller takes the dresser over and changes it in her sell form (the form writes the item directly as its owner).
await as(SELLER);
await db.query(`SELECT public.declutter_edit_listed_for_me($1)`, [ITEM]);
await db.exec(`RESET ROLE; UPDATE public.declutter_items SET title = 'Her title', description = 'Moving, must go', price_cents = 9900,
  area_label = 'Her street', category = 'antiques', condition_stars = 5, delivery_size = 'medium' WHERE id = '${ITEM}';
  INSERT INTO public.declutter_item_photos (item_id) VALUES ('${ITEM}');`);

const took = await helprRow(ITEM);
check("the Helpr reads 'taken_over', not 'approved', while it is her draft", took.status === "taken_over", took.status);
check("he cannot read her new description", took.description === null, took.description);
check("he cannot read her new price", took.price_cents === null, String(took.price_cents));
check("he cannot read her title, town, category, condition, size or photo count",
  took.title === null && took.area_label === null && took.category === null && took.condition_stars === null
    && took.delivery_size === null && took.photo_count === null, JSON.stringify(took));
check("nor her lowest price (as before)", took.floor_price_cents === null);
const waiting = await helprRow(ITEM2);
check("a listing still waiting for her reads in full, with its lowest price",
  waiting.status === "pending_seller_approval" && waiting.description === "Brass lamp" && waiting.price_cents === 1500
    && waiting.photo_count === 1 && waiting.floor_price_cents === 1000, JSON.stringify(waiting));
// She posts it: a public listing, so it reads 'approved' as before.
await db.exec(`UPDATE public.declutter_items SET status = 'active' WHERE id = '${ITEM}'`);
const live = await helprRow(ITEM);
check("once she posts it, it reads 'approved' with its public fields", live.status === "approved" && live.title === "Her title" && live.floor_price_cents === null, live.status);
if (!MODE) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_helpr_job_listings'`)).rows[0].a;
  check("declutter_helpr_job_listings: authenticated and service_role, never anon or PUBLIC", /authenticated=X/.test(acl) && /service_role=X/.test(acl) && !/anon=X/.test(acl) && !/[{,]=X/.test(acl), acl);
}
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

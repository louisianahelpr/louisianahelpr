#!/usr/bin/env node
/**
 * PGlite proof for 20261203155011_shops_held_item_rings_admin_bell.sql (fix queue 12-03, Q1-04: SHO-443).
 *
 * A shop item that enters pending_review (inserted held, or changed into it) rings the admin bell once, linking
 * /admin?view=shops; staying held, going live or a draft rings nothing; a test item, an item of a test shop and a test
 * subject's item ring nothing; a broken notice never fails the item's write.
 *
 *   node src/test/pglite/shopsHeldItemRingsAdminBell.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHeldItemRingsAdminBell.pglite.mjs # RED (nothing rings)
 *   MIGRATION_PATH=<planted copy> node ...                                         # RED on a planted defect
 *
 * World: admin_activity_notice is cut VERBATIM from its newest CREATE (20261112061000). Stubs: is_test_subject (the
 * test_subjects table), has_role (user_roles), member_display_name (the first word).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261203155011_shops_held_item_rings_admin_bell.sql`, "utf8");

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ADMIN = U(1), OWNER = U(2), TEST_OWNER = U(3), SEED_OWNER = U(4);
const SHOP = U(10), TEST_SHOP = U(11), SEED_SHOP = U(12);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = u AND x.role = r) $$;
  CREATE TABLE public.test_subjects (user_id uuid PRIMARY KEY);
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT p IS NOT NULL AND EXISTS (SELECT 1 FROM public.test_subjects t WHERE t.user_id = p) $$;
  CREATE FUNCTION public.member_display_name(t text, f text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql IMMUTABLE AS
    $$ SELECT coalesce(nullif(split_part(coalesce(t, ''), ' ', 1), ''), f) $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, title text NOT NULL,
    message text NOT NULL, type text NOT NULL, link text, actor_id uuid, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.admin_activity_last (actor_id uuid NOT NULL, kind text NOT NULL, sent_at timestamptz NOT NULL, n integer NOT NULL DEFAULT 1,
    PRIMARY KEY (actor_id, kind));
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL, owner_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'draft', title text NOT NULL, is_seed boolean NOT NULL DEFAULT false);
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  INSERT INTO public.profiles VALUES ('${ADMIN}', 'Ad Min'), ('${OWNER}', 'Ruth Owner'), ('${TEST_OWNER}', 'Tess Test'), ('${SEED_OWNER}', 'Sid Seed');
  INSERT INTO public.test_subjects VALUES ('${TEST_OWNER}');
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery', false), ('${TEST_SHOP}', '${TEST_OWNER}', 'Tess Shop', false),
    ('${SEED_SHOP}', '${SEED_OWNER}', 'Helpr Test Shop', true);
`);
await db.exec(cutFn("20261112061000_admin_activity_bell.sql", "admin_activity_name"));
await db.exec(cutFn("20261112061000_admin_activity_bell.sql", "admin_activity_notice"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const bell = async () => (await db.query(`SELECT title, message, link, type FROM public.notifications WHERE user_id = $1 ORDER BY created_at`, [ADMIN])).rows;
const reset = () => db.exec(`DELETE FROM public.notifications; DELETE FROM public.admin_activity_last;`);

// A draft is published and the word check holds it.
const item = (await db.query(`INSERT INTO public.shop_items (shop_id, owner_id, title) VALUES ($1, $2, 'King cake') RETURNING id`, [SHOP, OWNER])).rows[0].id;
ok("SHO-443 a draft rings nothing", (await bell()).length === 0);
await db.query(`UPDATE public.shop_items SET status = 'pending_review' WHERE id = $1`, [item]);
let b = await bell();
ok("SHO-443 an item entering pending_review rings the admin bell once", b.length === 1, JSON.stringify(b));
ok("SHO-443 the notice says which shop and item, and links the Shops queue",
  b[0]?.title === "Shops item waiting for a check" && b[0]?.message === `Ruth's Bakery: "King cake" is off the shop until you look.`
    && b[0]?.link === "/admin?view=shops" && b[0]?.type === "admin_activity", JSON.stringify(b[0]));
await db.query(`UPDATE public.shop_items SET status = 'pending_review', title = 'King cake!' WHERE id = $1`, [item]);
ok("SHO-443 staying held rings nothing more", (await bell()).length === 1, JSON.stringify(await bell()));
await db.query(`UPDATE public.shop_items SET status = 'live' WHERE id = $1`, [item]);
ok("SHO-443 going live rings nothing", (await bell()).length === 1);
await reset();
await db.query(`INSERT INTO public.shop_items (shop_id, owner_id, title, status) VALUES ($1, $2, 'Pralines', 'pending_review')`, [SHOP, OWNER]);
ok("SHO-443 an item inserted held rings the bell", (await bell()).length === 1, JSON.stringify(await bell()));
// Test data never rings.
await reset();
await db.query(`INSERT INTO public.shop_items (shop_id, owner_id, title, status, is_seed) VALUES ($1, $2, 'Seed item', 'pending_review', true)`, [SHOP, OWNER]);
ok("SHO-443 an is_seed item rings nothing", (await bell()).length === 0, JSON.stringify(await bell()));
await db.query(`INSERT INTO public.shop_items (shop_id, owner_id, title, status) VALUES ($1, $2, 'In a test shop', 'pending_review')`, [SEED_SHOP, SEED_OWNER]);
ok("SHO-443 an item of an is_seed shop rings nothing", (await bell()).length === 0, JSON.stringify(await bell()));
await db.query(`INSERT INTO public.shop_items (shop_id, owner_id, title, status) VALUES ($1, $2, 'Test subject item', 'pending_review')`, [TEST_SHOP, TEST_OWNER]);
ok("SHO-443 a test subject's item rings nothing", (await bell()).length === 0, JSON.stringify(await bell()));
// A broken notice never fails the item's write.
await db.exec(`ALTER TABLE public.notifications RENAME TO notifications_gone`);
let err = null;
try { await db.query(`INSERT INTO public.shop_items (shop_id, owner_id, title, status) VALUES ($1, $2, 'Still saves', 'pending_review')`, [SHOP, OWNER]); }
catch (e) { err = e.message; }
await db.exec(`ALTER TABLE public.notifications_gone RENAME TO notifications`);
ok("SHO-443 a notice that cannot be written never fails the item's write", err === null, err ?? "");
const t = (await db.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_admin_activity_shop_item_held'`)).rows[0].n;
ok("SHO-443 one trigger after 3 runs", t === 1, String(t));

console.log(failed ? `\n${failed} FAILED` : "\nALL OK");
process.exit(failed ? 1 : 0);

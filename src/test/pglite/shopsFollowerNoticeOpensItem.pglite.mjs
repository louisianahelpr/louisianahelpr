#!/usr/bin/env node
/**
 * PGlite proof for 20261216022817_shops_follower_notice_opens_the_item.sql (Shops audit 12-03, SHO-149, lane
 * ml-sho-04): the "New from <shop>" notice links to /shops/<shop>?item=<item>; a second new item within 24 hours
 * still collapses into "<shop> added new items." (also across a notice written under the old /shops/<shop> link), and
 * the collapsed notice links to the shop.
 *
 *   node src/test/pglite/shopsFollowerNoticeOpensItem.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsFollowerNoticeOpensItem.pglite.mjs # RED: 20261112070000 alone
 *
 * World: 20261112070000 run verbatim on cut-down tables (as shopsFollowAlerts.pglite.mjs), then this migration
 * verbatim. Stubbed, and said so: is_test_subject, are_users_blocked, feature_enabled_for_user (all let through),
 * shop_state_ok (true).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const BASE = readFileSync(MIG_DIR + "20261112070000_shops_follow_alerts.sql", "utf8");
const THIS = readFileSync(process.env.MIGRATION_PATH ?? MIG_DIR + "20261216022817_shops_follower_notice_opens_the_item.sql", "utf8");
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const MAKER = "11111111-0000-0000-0000-000000000001", ANN = "11111111-0000-0000-0000-000000000002";
const SHOP = "22222222-0000-0000-0000-000000000001", OLD = "22222222-0000-0000-0000-000000000002";
let n = 0;
const item = () => `33333333-0000-0000-0000-${String(++n).padStart(12, "0")}`;

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
  CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
  CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, paused boolean NOT NULL DEFAULT false, offers_selling boolean NOT NULL DEFAULT true,
    is_seed boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.shop_state_ok(p uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
  CREATE TABLE public.shop_follows (user_id uuid, shop_id uuid, PRIMARY KEY (user_id, shop_id));
  CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, owner_id uuid, title text, status text NOT NULL DEFAULT 'draft',
    price_cents integer, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY);
  CREATE TABLE public.notification_type_pref_map (type text PRIMARY KEY, pref_column text, description text);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text,
    type text, link text, actor_id uuid, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notifications_type_check CHECK (type IN ('info')));
`);
await db.exec(BASE);
if (process.env.NEW_MIGRATION !== "skip") {
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(THIS); } catch (e) { err = e.message; }
    check(!err, `the migration applies (run ${k})`, err ?? "");
  }
}
await db.exec(`
  INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${MAKER}', 'Mimi''s Kitchen'), ('${OLD}', '${MAKER}', 'Old Link Shop');
  INSERT INTO public.shop_follows VALUES ('${ANN}', '${SHOP}'), ('${ANN}', '${OLD}');
`);
const rows = async (shop) => (await db.query(`SELECT title, message, link FROM public.notifications WHERE user_id = '${ANN}' AND link LIKE '/shops/${shop}%' ORDER BY created_at`)).rows;
const list = async (shop, title) => { const id = item(); await db.exec(`INSERT INTO public.shop_items (id, shop_id, owner_id, title, status) VALUES ('${id}', '${shop}', '${MAKER}', '${title}', 'live')`); return id; };

const first = await list(SHOP, "King Cake");
let r = await rows(SHOP);
check(r.length === 1 && r[0].link === `/shops/${SHOP}?item=${first}`, "the notice opens the new item", JSON.stringify(r));
await list(SHOP, "Pralines");
r = await rows(SHOP);
check(r.length === 1, "a second item within 24 hours still collapses into the one notice", JSON.stringify(r));
check(r[0]?.message === "Mimi's Kitchen added new items." && r[0]?.link === `/shops/${SHOP}`, "the collapsed notice says new items and opens the shop", JSON.stringify(r));

// A notice written before this migration (old link) still collapses the next item.
await db.exec(`INSERT INTO public.notifications (user_id, title, message, type, link, actor_id) VALUES
  ('${ANN}', 'New from Old Link Shop', 'Old Link Shop added Gumbo.', 'shops_following', '/shops/${OLD}', '${MAKER}')`);
await list(OLD, "Boudin");
r = await rows(OLD);
check(r.length === 1 && r[0].message === "Old Link Shop added new items." && r[0].link === `/shops/${OLD}`, "an unread old-link notice collapses the next item", JSON.stringify(r));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

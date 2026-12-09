#!/usr/bin/env node
/**
 * PGlite proof for 20261209083513_free_items_not_sales_ftu1782.sql (FTU-1782): a giver's free item is not worded or
 * counted as a sale. The single "is live" notice for a free item says "Neighbors can see it now." (a priced one keeps
 * "Buyers can see it now."), and declutter_selling_home leaves free handovers out of Sales and free listings out of
 * "N items for sale, worth $X".
 *
 *   node src/test/pglite/freeItemsNotSales.pglite.mjs                     # GREEN (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/freeItemsNotSales.pglite.mjs  # RED: the newest earlier definitions
 *
 * World: both functions from their newest definitions before this migration; trimmed stand-in tables with only the
 * columns they read; declutter_notify stubbed as a plain insert, log_cron_defect stubbed, auth.uid() from a setting.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261209083513_free_items_not_sales_ftu1782.sql";
const NEW = process.env.MIGRATION_PATH ?? `${dir}${MIG}`;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\$[A-Za-z_]*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}

const ME = "11111111-1111-4111-8111-111111111111";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE public.declutter_items (id uuid primary key default gen_random_uuid(), seller_id uuid, title text, status text,
  current_price_cents integer not null default 0, seller_hidden boolean default false, live_at timestamptz,
  created_at timestamptz not null default clock_timestamp(), sale_mode text not null default 'offers', drop_pct smallint not null default 0);
CREATE TABLE public.declutter_item_private (item_id uuid primary key, drops_stopped boolean not null default false);
CREATE TABLE public.declutter_orders (id uuid primary key default gen_random_uuid(), seller_id uuid, status text not null, paid_at timestamptz,
  items_cents integer not null default 0, bundle_discount_cents integer not null default 0);
CREATE TABLE public.declutter_saver_offer_sends (id uuid primary key default gen_random_uuid(), item_id uuid not null, created_at timestamptz not null default now());
CREATE TABLE public.declutter_watchlist (user_id uuid, item_id uuid, created_at timestamptz not null default now());
CREATE TABLE public.declutter_item_views (item_id uuid, viewer_id uuid, device_id uuid, created_at timestamptz not null default now());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, read boolean not null default false, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION public.declutter_notify(u uuid, t text, ti text, m text, l text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, t, ti, m, l) $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
await db.exec(newestBefore("declutter_selling_home", MIG));
await db.exec(newestBefore("declutter_listing_submitted_notice", MIG));
await db.exec(`CREATE TRIGGER trg_declutter_items_submitted_notice AFTER INSERT OR UPDATE OF status ON public.declutter_items
  FOR EACH ROW EXECUTE FUNCTION public.declutter_listing_submitted_notice();`);
if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` - got ${JSON.stringify(got)}`}`); if (!ok) fails++; };

// The notice: a free listing and, for another seller (no roll-up), a priced one.
const OTHER = "22222222-2222-4222-8222-222222222222";
await db.query(`INSERT INTO declutter_items (seller_id, title, status, current_price_cents, live_at) VALUES ($1, 'Kids bike', 'live', 0, now())`, [ME]);
await db.query(`INSERT INTO declutter_items (seller_id, title, status, current_price_cents, live_at) VALUES ($1, 'Lamp', 'live', 2000, now())`, [OTHER]);
const msg = async (u) => (await db.query(`SELECT message FROM notifications WHERE user_id = $1`, [u])).rows.map((r) => r.message);
let m = await msg(ME);
check("FTU-1782: a free listing's live notice says neighbors, not buyers", m.length === 1 && m[0] === '"Kids bike" is live. Neighbors can see it now.', m);
m = await msg(OTHER);
check("a priced listing's live notice is unchanged", m.length === 1 && m[0] === '"Lamp" is live. Buyers can see it now.', m);

// The Selling week: one priced live listing, one free (above); one paid sale and one free handover this week.
await db.query(`DELETE FROM notifications`);
await db.query(`INSERT INTO declutter_items (seller_id, title, status, current_price_cents, live_at) VALUES ($1, 'Rug', 'live', 3000, now() - interval '1 day')`, [ME]);
await db.query(`INSERT INTO declutter_orders (seller_id, status, paid_at, items_cents) VALUES
  ($1, 'handed_over', now() - interval '1 day', 2500), ($1, 'handed_over', now() - interval '2 days', 0), ($1, 'paid', now() - interval '9 days', 0)`, [ME]);
await db.exec(`SELECT set_config('t.uid', '${ME}', false)`);
const h = (await db.query(`SELECT public.declutter_selling_home() r`)).rows[0].r;
check("FTU-1782: Sales this week counts the paid sale, not the free handover", h.week?.sales === 1 && h.week?.earnings_cents === 2500, h.week);
check("FTU-1782: Sales last week leaves out a free claim", h.last_week?.sales === 0, h.last_week);
check("FTU-1782: items for sale counts the priced listing only (never 'worth $0')", h.live_count === 1 && h.live_value_cents === 3000, [h.live_count, h.live_value_cents]);

const fn = (await db.query(`SELECT proacl::text a, prosecdef d FROM pg_proc WHERE proname = 'declutter_selling_home'`)).rows[0];
check("selling home stays SECURITY DEFINER, members only", fn?.d === true && !/anon=X/.test(fn?.a ?? "") && (skip || /authenticated=X/.test(fn?.a ?? "")), fn);

console.log(`\n${fails ? `${fails} FAIL` : "ALL PASS"}`);
process.exit(fails ? 1 : 0);

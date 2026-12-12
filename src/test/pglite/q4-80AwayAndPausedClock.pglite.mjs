#!/usr/bin/env node
/**
 * PGlite proof for 20261211003000_declutter_away_back_notice_and_paused_clock (fix queue 1203 Q4-80).
 *   DEC-348: the cron return tells the seller (what came back, or why nothing did); I'm back with no pickup time or while
 *            the seller is out refuses and KEEPS away mode; I'm back sends no bell notice (the app's toast says it).
 *   DEC-350: days paused (Pause or away) no longer count toward auto-free or the price nudge: they count from
 *            live_at + paused_seconds, and live_at itself is left alone (saved-search "new matches", Browse's newest
 *            first and the owner's new-listing counts read it as "when it was listed").
 *
 *   node src/test/pglite/q4-80AwayAndPausedClock.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q4-80AwayAndPausedClock.pglite.mjs   # RED: the 20261120015456 definitions
 *
 * Applies the away-mode section of 20261120015456 once (its newest prior definitions), then the new migration 3 times
 * (replay safety). pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const OLD = readFileSync(join(REPO, "supabase/migrations/20261120015456_declutter_bulk_and_away.sql"), "utf8");
const MIGRATION = readFileSync(join(REPO, "supabase/migrations/20261211003000_declutter_away_back_notice_and_paused_clock.sql"), "utf8");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const S1 = "aaaaaaaa-0000-0000-0000-000000000001"; // has a pickup time
const S2 = "aaaaaaaa-0000-0000-0000-000000000002"; // no pickup time
const S3 = "aaaaaaaa-0000-0000-0000-000000000003"; // out of Declutter
const S4 = "aaaaaaaa-0000-0000-0000-000000000004"; // a listing never paused (the sweeps still work)
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
  INSERT INTO auth.users VALUES ('${S1}'), ('${S2}'), ('${S3}');
  CREATE TABLE public.declutter_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text DEFAULT 'Lamp', status text,
    live_at timestamptz, submitted_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
    seller_hidden boolean NOT NULL DEFAULT false, price_cents integer DEFAULT 2000, current_price_cents integer DEFAULT 2000,
    handovers text[] DEFAULT ARRAY['porch'], porch_ok boolean DEFAULT true, is_seed boolean DEFAULT false,
    sale_mode text DEFAULT 'offers', drop_pct integer DEFAULT 0);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, seller_id uuid, floor_price_cents integer DEFAULT 1000,
    drop_stop_cents integer, auto_free_days smallint, auto_free_day12 boolean DEFAULT false, drops_stopped boolean DEFAULT false,
    updated_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, status text,
    close_reason text, closed_at timestamptz, updated_at timestamptz);
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  CREATE TABLE public.declutter_price_alerts (item_id uuid, user_id uuid, sent_at timestamptz);
  CREATE TABLE public.declutter_cart_items (item_id uuid, status text);
  CREATE TABLE public.declutter_shop_sale_items (item_id uuid, restored_at timestamptz);
  CREATE TABLE public.declutter_price_nudges (item_id uuid PRIMARY KEY, notified_at timestamptz);
  CREATE TABLE public.test_accounts (user_id uuid);
  CREATE TABLE public.profiles (user_id uuid, is_seed boolean);
  CREATE FUNCTION public.declutter_haul_away_opted_in(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_price_nudge_cents(c integer, f integer) RETURNS integer LANGUAGE sql AS $$ SELECT c - 100 $$;
  CREATE TABLE public.declutter_pickup_windows (seller_id uuid);
  INSERT INTO public.declutter_pickup_windows VALUES ('${S1}'), ('${S3}');
  CREATE TABLE public.out_sellers (id uuid);
  INSERT INTO public.out_sellers VALUES ('${S3}');
  CREATE TABLE public.notices (user_id uuid, kind text, title text, body text, link text);
  CREATE TABLE public.defects (fn text, ref text, msg text);
  CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.out_sellers WHERE id = p) $$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title, p_message, p_link) $$;
  CREATE FUNCTION public.declutter_notify_rollup(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_many_title text, p_many_message text, p_other uuid DEFAULT NULL, p_title_like text DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title, p_message, p_link) $$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (a, b, c) $$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (a, b, c) $$;
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_pause_listing(p uuid) RETURNS text LANGUAGE sql AS $$
    UPDATE public.declutter_items SET status = 'paused' WHERE id = p RETURNING 'paused' $$;
`);
const section = OLD.slice(OLD.indexOf("-- 2. Away mode."), OLD.indexOf("-- 3. The cron"));
await db.exec(section);
// The sweeps' newest prior definitions (the RED run keeps them: they count paused days).
const lastDef = (file, fn) => {
  const sql = readFileSync(join(REPO, "supabase/migrations", file), "utf8");
  const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  const end = sql.indexOf("$fn$;", sql.indexOf("$fn$", sql.indexOf("AS $fn$", at) + 7)) + 5;
  return sql.slice(at, end);
};
await db.exec(lastDef("20261211002000_q4_64_sweeps_send_one_summary_notice.sql", "declutter_auto_free_due"));
await db.exec(lastDef("20261211002000_q4_64_sweeps_send_one_summary_notice.sql", "declutter_price_nudge_sweep"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(MIGRATION);

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const asUser = async (uid, s) => { await db.exec(`SELECT set_config('t.uid', '${uid}', false)`); return q(s); };
const one = async (s) => (await q(s))[0] ?? {};

// --- DEC-350: a listing live 4 days, then paused 10 days, comes back with only 4 days on sale counted, and live_at
// unchanged (a listing back from Pause is not "new": saved searches and the owner's counts read live_at).
const ITEM = "bbbbbbbb-0000-0000-0000-000000000001";
await q(`INSERT INTO public.declutter_items (id, seller_id, status, live_at) VALUES ('${ITEM}', '${S1}', 'live', now() - interval '14 days')`);
await q(`INSERT INTO public.declutter_item_private (item_id, seller_id, auto_free_days) VALUES ('${ITEM}', '${S1}', 7)`);
const liveBefore = (await one(`SELECT live_at::text AS t FROM public.declutter_items WHERE id = '${ITEM}'`)).t;
await q(`UPDATE public.declutter_items SET status = 'paused' WHERE id = '${ITEM}'`);
// Pretend it was paused 10 days ago.
await q(`UPDATE public.declutter_items SET paused_at = now() - interval '10 days' WHERE id = '${ITEM}'`);
await q(`UPDATE public.declutter_items SET status = 'live' WHERE id = '${ITEM}'`);
const age = await one(`SELECT round(extract(epoch FROM now() - (live_at + make_interval(secs => paused_seconds))) / 86400) AS days,
  paused_at, live_at::text AS live FROM public.declutter_items WHERE id = '${ITEM}'`);
ok(Number(age.days) === 4, `DEC-350 paused days do not count: on sale ${age.days} days (want 4, was 14)`);
ok(age.paused_at === null, "DEC-350 paused_at clears on the way back");
ok(age.live === liveBefore, `DEC-350 live_at is left alone, so it is not "new" to saved searches or the owner's counts (${age.live} vs ${liveBefore})`);
// Free after 7 days: on sale 4 days, so the evening sweep leaves it priced.
const freed = await q(`SELECT public.declutter_auto_free_due() AS n`);
const price = await one(`SELECT current_price_cents AS c FROM public.declutter_items WHERE id = '${ITEM}'`);
ok(Array.isArray(freed) && Number(freed[0].n) === 0 && Number(price.c) === 2000, `DEC-350 "free after 7 days" waits: 4 days on sale (got ${JSON.stringify(freed)}, price ${price.c})`);
// The 14-day price nudge waits too (4 days on sale).
const nudged = await one(`SELECT public.declutter_price_nudge_sweep() AS r`);
ok(nudged.r && Number(nudged.r.told) === 0, `DEC-350 the price nudge waits: 4 days on sale (got ${JSON.stringify(nudged)})`);
// A listing never paused, live 14 days, is freed and nudged as before (the sweeps still work).
const OLDI = "bbbbbbbb-0000-0000-0000-000000000002";
await q(`INSERT INTO public.declutter_items (id, seller_id, status, live_at) VALUES ('${OLDI}', '${S4}', 'live', now() - interval '15 days')`);
await q(`INSERT INTO public.declutter_item_private (item_id, seller_id) VALUES ('${OLDI}', '${S4}')`);
const nudged2 = await one(`SELECT public.declutter_price_nudge_sweep() AS r`);
ok(nudged2.r && Number(nudged2.r.told) === 1, `the nudge still tells a listing 15 days on sale (got ${JSON.stringify(nudged2)})`);
await q(`UPDATE public.declutter_item_private SET auto_free_days = 14 WHERE item_id = '${OLDI}'`);
const freed2 = await q(`SELECT public.declutter_auto_free_due() AS n`);
ok(Array.isArray(freed2) && Number(freed2[0].n) === 1, `auto-free still frees a listing 15 days on sale (got ${JSON.stringify(freed2)})`);
// A fresh start (an update that sets live_at itself) zeroes the paused time.
await q(`UPDATE public.declutter_items SET live_at = now() WHERE id = '${ITEM}'`);
const fresh = await one(`SELECT paused_seconds AS s FROM public.declutter_items WHERE id = '${ITEM}'`);
ok(Number(fresh.s) === 0, `DEC-350 a fresh live_at zeroes the paused time (got ${fresh.s})`);
await q(`DELETE FROM public.notices`);

// --- DEC-348 cron path: S1 returns (the DEC-350 listing above and two more), told once with the count.
const I1 = "bbbbbbbb-0000-0000-0000-000000000011";
const I2 = "bbbbbbbb-0000-0000-0000-000000000012";
await q(`INSERT INTO public.declutter_items (id, seller_id, status, live_at) VALUES ('${I1}', '${S1}', 'live', now()), ('${I2}', '${S1}', 'live', now())`);
await asUser(S1, `SELECT public.declutter_go_away(((now() AT TIME ZONE 'America/Chicago')::date + 3))`);
await q(`UPDATE public.declutter_seller_away SET back_on = (now() AT TIME ZONE 'America/Chicago')::date - 1`);
await q(`SELECT public.declutter_away_sweep()`);
const n1 = await q(`SELECT title, body, link FROM public.notices WHERE user_id = '${S1}'`);
ok(n1.length === 1 && /3 listings are for sale again/.test(n1[0].body) && n1[0].link === "/declutter?tab=selling",
  `DEC-348 cron return tells the seller once with the count (got ${JSON.stringify(n1)})`);

// --- DEC-348 cron path: S2 has no pickup time; told why, row removed (no hourly loop).
const I3 = "bbbbbbbb-0000-0000-0000-000000000013";
await q(`INSERT INTO public.declutter_items (id, seller_id, status, live_at) VALUES ('${I3}', '${S2}', 'paused', now())`);
await q(`INSERT INTO public.declutter_seller_away (seller_id, back_on, paused_item_ids) VALUES ('${S2}', (now() AT TIME ZONE 'America/Chicago')::date - 1, ARRAY['${I3}'::uuid])`);
await q(`SELECT public.declutter_away_sweep()`);
const n2 = await q(`SELECT title, body, link FROM public.notices WHERE user_id = '${S2}'`);
ok(n2.length === 1 && /no pickup time/.test(n2[0].body) && n2[0].link === "/declutter/settings",
  `DEC-348 no pickup time: the seller is told why, with the settings link (got ${JSON.stringify(n2)})`);
ok((await q(`SELECT 1 FROM public.declutter_seller_away WHERE seller_id = '${S2}'`)).length === 0, "DEC-348 the cron does not loop on it");

// --- DEC-348 manual path: S2 taps I'm back with no pickup time -> refused, away kept.
await q(`INSERT INTO public.declutter_seller_away (seller_id, back_on, paused_item_ids) VALUES ('${S2}', (now() AT TIME ZONE 'America/Chicago')::date + 5, ARRAY['${I3}'::uuid])`);
const m2 = await asUser(S2, `SELECT public.declutter_come_back()`);
ok(!Array.isArray(m2) && /pickup_windows_required/.test(m2.error), `DEC-348 I'm back with no pickup time says so (got ${JSON.stringify(m2)})`);
ok((await q(`SELECT 1 FROM public.declutter_seller_away WHERE seller_id = '${S2}'`)).length === 1, "DEC-348 ...and keeps away mode on");

// --- DEC-348 manual path: S3 is out of Declutter -> refused with the reason, away kept.
await q(`INSERT INTO public.declutter_seller_away (seller_id, back_on) VALUES ('${S3}', (now() AT TIME ZONE 'America/Chicago')::date + 5)`);
const m3 = await asUser(S3, `SELECT public.declutter_come_back()`);
ok(!Array.isArray(m3) && /away_seller_out/.test(m3.error), `DEC-348 I'm back while out of Declutter says why (got ${JSON.stringify(m3)})`);
ok((await q(`SELECT 1 FROM public.declutter_seller_away WHERE seller_id = '${S3}'`)).length === 1, "DEC-348 ...and keeps away mode on");

// --- DEC-348 manual path that works: no bell notice (the toast says it), count returned.
const I4 = "bbbbbbbb-0000-0000-0000-000000000014";
await q(`INSERT INTO public.declutter_items (id, seller_id, status, live_at) VALUES ('${I4}', '${S1}', 'live', now())`);
await asUser(S1, `SELECT public.declutter_go_away(((now() AT TIME ZONE 'America/Chicago')::date + 3))`);
const before = (await q(`SELECT 1 FROM public.notices WHERE user_id = '${S1}'`)).length;
const m1 = await asUser(S1, `SELECT public.declutter_come_back() AS n`);
ok(Array.isArray(m1) && Number(m1[0].n) === 4, `I'm back returns the count (got ${JSON.stringify(m1)})`);
ok((await q(`SELECT 1 FROM public.notices WHERE user_id = '${S1}'`)).length === before, "DEC-348 I'm back sends no extra bell notice");

// Grants unchanged.
const acl = await one(`SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'declutter_away_return'`);
ok(!/[{,](authenticated|anon)?=X\//.test(acl.acl ?? ""), `authz: away_return stays service-role only (${acl.acl})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);

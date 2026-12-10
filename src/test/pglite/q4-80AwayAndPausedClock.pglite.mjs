#!/usr/bin/env node
/**
 * PGlite proof for 20261211003000_declutter_away_back_notice_and_paused_clock (fix queue 1203 Q4-80).
 *   DEC-348: the cron return tells the seller (what came back, or why nothing did); I'm back with no pickup time or while
 *            the seller is out refuses and KEEPS away mode; I'm back sends no bell notice (the app's toast says it).
 *   DEC-350: days paused (Pause or away) no longer count toward live_at, which auto-free, the price nudge and
 *            selling_home.price_drops count from.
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
    live_at timestamptz, submitted_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_pickup_windows (seller_id uuid);
  INSERT INTO public.declutter_pickup_windows VALUES ('${S1}'), ('${S3}');
  CREATE TABLE public.out_sellers (id uuid);
  INSERT INTO public.out_sellers VALUES ('${S3}');
  CREATE TABLE public.notices (user_id uuid, kind text, title text, body text, link text);
  CREATE TABLE public.defects (fn text, ref text, msg text);
  CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.out_sellers WHERE id = p) $$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_type, p_title, p_message, p_link) $$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (a, b, c) $$;
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_pause_listing(p uuid) RETURNS text LANGUAGE sql AS $$
    UPDATE public.declutter_items SET status = 'paused' WHERE id = p RETURNING 'paused' $$;
`);
const section = OLD.slice(OLD.indexOf("-- 2. Away mode."), OLD.indexOf("-- 3. The cron"));
await db.exec(section);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(MIGRATION);

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const asUser = async (uid, s) => { await db.exec(`SELECT set_config('t.uid', '${uid}', false)`); return q(s); };
const one = async (s) => (await q(s))[0] ?? {};

// --- DEC-350: a listing live 4 days, then paused 10 days, comes back with only 4 days counted.
const ITEM = "bbbbbbbb-0000-0000-0000-000000000001";
await q(`INSERT INTO public.declutter_items (id, seller_id, status, live_at) VALUES ('${ITEM}', '${S1}', 'live', now() - interval '14 days')`);
await q(`UPDATE public.declutter_items SET status = 'paused' WHERE id = '${ITEM}'`);
// Pretend it was paused 10 days ago.
await q(`UPDATE public.declutter_items SET paused_at = now() - interval '10 days' WHERE id = '${ITEM}'`);
await q(`UPDATE public.declutter_items SET status = 'live' WHERE id = '${ITEM}'`);
const age = await one(`SELECT round(extract(epoch FROM now() - live_at) / 86400) AS days, paused_at FROM public.declutter_items WHERE id = '${ITEM}'`);
ok(Number(age.days) === 4, `DEC-350 paused days do not count: live for ${age.days} days (want 4, was 14)`);
ok(age.paused_at === null, "DEC-350 paused_at clears on the way back");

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

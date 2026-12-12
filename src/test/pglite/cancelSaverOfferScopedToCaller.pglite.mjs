#!/usr/bin/env node
/**
 * PGlite proof for 20261212001723_declutter_cancel_saver_offer_scoped_to_caller (PR #5251 DB Smoke, Q1284).
 *   declutter_cancel_saver_offer must read the caller itself (auth.uid()) and act only on the caller's own listing and
 *   offers. Runs the REAL scripts/ci/definer-exec-inventory.sql scoped test (comment-stripped body ~ auth.uid() ...).
 *
 *   node src/test/pglite/cancelSaverOfferScopedToCaller.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/cancelSaverOfferScopedToCaller.pglite.mjs   # RED: the 20261211050000 body
 *
 * Applies 20261211050000 once, then the new migration 3 times (replay safety). pglite loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const MIG = (f) => readFileSync(join(REPO, "supabase/migrations", f), "utf8");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const SELLER = "aaaaaaaa-0000-0000-0000-000000000001";
const OTHER = "aaaaaaaa-0000-0000-0000-000000000002";
const B1 = "bbbbbbbb-0000-0000-0000-000000000001";
const B2 = "bbbbbbbb-0000-0000-0000-000000000002";
const B3 = "bbbbbbbb-0000-0000-0000-000000000003";
const ITEM = "cccccccc-0000-0000-0000-000000000001";
const ITEM2 = "cccccccc-0000-0000-0000-000000000002";
const SEND = "dddddddd-0000-0000-0000-000000000001";

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text DEFAULT 'live',
    current_price_cents integer, accepts_offers boolean DEFAULT true);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, auto_offers boolean, floor_price_cents integer);
  CREATE TABLE public.declutter_buyer_cards (user_id uuid);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    amount_cents integer, awaiting text, status text DEFAULT 'open', respond_by timestamptz DEFAULT now() + interval '48 hours',
    counter_count integer DEFAULT 0, saver_offer_id uuid, wanted_id uuid, closed_at timestamptz, updated_at timestamptz);
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text, amount_cents integer);
  CREATE TABLE public.notices (user_id uuid, title text, body text, link text);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.declutter_seller_out(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_member_out(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.member_under_18(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.member_display_name(a text, b text) RETURNS text LANGUAGE sql AS $$ SELECT a $$;
  CREATE FUNCTION public.declutter_notice_ref(a uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.declutter_take_item(a uuid, b uuid, c integer, d text, e uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.declutter_buyer_fee_cents(c integer) RETURNS integer LANGUAGE sql AS $$ SELECT round(c * 0.05)::integer + 70 $$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title, p_message, p_link) $$;
  CREATE TABLE public.profiles (user_id uuid, full_name text);
  INSERT INTO public.declutter_items VALUES ('${ITEM}', '${SELLER}', 'Oak bookshelf', 'live', 6000, true),
                                           ('${ITEM2}', '${OTHER}', 'Lamp', 'live', 3000, true);
`);
await db.exec(MIG("20261211050000_q4_112_seller_takes_back_a_counter_or_saver_offer.sql"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(MIG("20261212001723_declutter_cancel_saver_offer_scoped_to_caller.sql"));

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const as = async (uid, s) => { await db.exec(`SELECT set_config('t.uid', '${uid}', false)`); return q(s); };

// The CI inventory, verbatim, for this one function.
const inv = readFileSync(join(REPO, "scripts/ci/definer-exec-inventory.sql"), "utf8").replace(/;\s*$/, "");
const rows = await q(`SELECT * FROM (${inv}) x WHERE signature = 'declutter_cancel_saver_offer(uuid, integer)'`);
ok(Array.isArray(rows) && rows.length === 1 && rows[0].role === "authenticated", `inventory sees it as member-callable, not anon (got ${JSON.stringify(rows)})`);
ok(Array.isArray(rows) && rows[0]?.scoped === true, `Q1284 the definer inventory reads it as scoped to the caller (got ${JSON.stringify(rows)})`);

const SEND2 = "dddddddd-0000-0000-0000-000000000002";
await q(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, saver_offer_id) VALUES
  ('${ITEM}', '${B2}', '${SELLER}', 3000, 'buyer', '${SEND}'), ('${ITEM}', '${B3}', '${SELLER}', 3000, 'buyer', '${SEND}'),
  ('${ITEM2}', '${B1}', '${OTHER}', 2000, 'buyer', '${SEND2}')`);
const stranger = await as(OTHER, `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(String(stranger.error ?? "").includes("offer_not_found"), `another member cannot cancel the seller's send (got ${JSON.stringify(stranger)})`);
const nobody = await as("", `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(String(nobody.error ?? "").length > 0, `no caller is refused (got ${JSON.stringify(nobody)})`);
const n = await as(SELLER, `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(Number(n[0]?.n) === 2, `the seller ends their own send's two offers (got ${JSON.stringify(n)})`);
const otherOpen = await q(`SELECT count(*)::int AS c FROM public.declutter_offers WHERE saver_offer_id = '${SEND2}' AND status = 'open'`);
ok(otherOpen[0]?.c === 1, "the other seller's send is untouched");
const told = await q(`SELECT count(*)::int AS c FROM public.notices`);
ok(told[0]?.c === 2, "each of the seller's savers is told once");
const priv = await q(`SELECT has_function_privilege('anon', 'public.declutter_cancel_saver_offer(uuid, integer)', 'EXECUTE') AS a`);
ok(priv[0]?.a === false, "anon may not call it");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

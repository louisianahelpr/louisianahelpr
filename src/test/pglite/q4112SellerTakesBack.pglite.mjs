#!/usr/bin/env node
/**
 * PGlite proof for 20261211050000_q4_112_seller_takes_back_a_counter_or_saver_offer (fix queue 1203 Q4-112).
 *   DEC-089 / DEC-098: the seller can take back a counter (or an offer to savers) while it waits on the buyer; the buyer
 *   is told once with the price they would pay; the seller's own turn still raises invalid_action; another seller's
 *   offers are never touched; declutter_cancel_saver_offer ends one send's open offers and tells each saver.
 *
 *   node src/test/pglite/q4112SellerTakesBack.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q4112SellerTakesBack.pglite.mjs   # RED: the 20261209210000 definition
 *
 * Applies the real declutter_respond_offer (20261209210000) once, then the new migration 3 times (replay safety).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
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
// The newest prior definition (the RED run keeps it: the seller's withdraw is refused).
const lastDef = (file, fn) => {
  const sql = MIG(file);
  const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  const end = sql.indexOf("$fn$;", sql.indexOf("AS $fn$", at) + 7) + 5;
  return sql.slice(at, end);
};
await db.exec(lastDef("20261209210000_q4_53_declutter_offers_bundles_recheck.sql", "declutter_respond_offer"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(MIG("20261211050000_q4_112_seller_takes_back_a_counter_or_saver_offer.sql"));

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const as = async (uid, s) => { await db.exec(`SELECT set_config('t.uid', '${uid}', false)`); return q(s); };
const one = async (s) => (await q(s))[0] ?? {};

// A counter waiting on the buyer (counter_count 1) and a send to three savers (counter_count 0, saver_offer_id).
const COUNTER = "eeeeeeee-0000-0000-0000-000000000001";
await q(`INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, amount_cents, awaiting, counter_count) VALUES ('${COUNTER}', '${ITEM}', '${B1}', '${SELLER}', 4000, 'buyer', 1)`);
await q(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, saver_offer_id) VALUES
  ('${ITEM}', '${B2}', '${SELLER}', 3000, 'buyer', '${SEND}'), ('${ITEM}', '${B3}', '${SELLER}', 3000, 'buyer', '${SEND}')`);
const status = async (id) => (await one(`SELECT status FROM public.declutter_offers WHERE id = '${id}'`)).status;

// DEC-098: the seller takes back a counter that waits on the buyer.
const r = await as(SELLER, `SELECT public.declutter_respond_offer('${COUNTER}', 'withdraw', NULL) AS r`);
ok(r[0]?.r === "withdrawn", `DEC-098 the seller's withdraw on a counter waiting on the buyer works (got ${JSON.stringify(r)})`);
ok((await status(COUNTER)) === "withdrawn", "DEC-098 ...and the offer is closed");
const told = await q(`SELECT user_id, title, body FROM public.notices WHERE user_id = '${B1}'`);
ok(Array.isArray(told) && told.length === 1 && /took back their \$42\.70 price/.test(told[0].body ?? ""), `DEC-098 the buyer is told once, with the price they would pay (40.00 + fee = 42.70) (got ${JSON.stringify(told)})`);
const ev = await one(`SELECT actor_side, action FROM public.declutter_offer_events WHERE offer_id = '${COUNTER}'`);
ok(ev.actor_side === "seller" && ev.action === "withdraw", "DEC-098 the thread's history records the seller's take-back");

// The seller's own turn: Say no is theirs, withdraw is refused.
const MINE = "eeeeeeee-0000-0000-0000-000000000009";
await q(`INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, amount_cents, awaiting) VALUES ('${MINE}', '${ITEM}', '${B1}', '${SELLER}', 2500, 'seller')`);
const refused = await as(SELLER, `SELECT public.declutter_respond_offer('${MINE}', 'withdraw', NULL) AS r`);
ok(String(refused.error ?? "").includes("invalid_action"), `DEC-098 on the seller's own turn withdraw is still refused (got ${JSON.stringify(refused)})`);
// A stranger cannot touch the offer.
const stranger = await as(OTHER, `SELECT public.declutter_respond_offer('${MINE}', 'withdraw', NULL) AS r`);
ok(String(stranger.error ?? "").includes("offer_not_found"), "DEC-098 another member cannot withdraw it");
// The buyer's own withdraw still works.
const buyer = await as(B1, `SELECT public.declutter_respond_offer('${MINE}', 'withdraw', NULL) AS r`);
ok(buyer[0]?.r === "withdrawn", "the buyer's own withdraw still works");

// DEC-089: cancel the send to savers.
const none = await as(OTHER, `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(String(none.error ?? "").includes("offer_not_found"), `DEC-089 another seller cannot cancel it (got ${JSON.stringify(none)})`);
await q(`DELETE FROM public.notices`);
const n = await as(SELLER, `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(Number(n[0]?.n) === 2, `DEC-089 the send's two open offers end (got ${JSON.stringify(n)})`);
const left = await one(`SELECT count(*)::int AS c FROM public.declutter_offers WHERE saver_offer_id = '${SEND}' AND status = 'open'`);
ok(left.c === 0, "DEC-089 none of that send is still open");
const toldSavers = await q(`SELECT user_id, body FROM public.notices ORDER BY user_id`);
ok(Array.isArray(toldSavers) && toldSavers.length === 2 && toldSavers.every((x) => /took back their \$32\.20 price/.test(x.body ?? "")), `DEC-089 each saver is told once with their total (30.00 + fee = 32.20) (got ${JSON.stringify(toldSavers)})`);
const again = await as(SELLER, `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(Number(again[0]?.n) === 0, "DEC-089 cancelling again ends nothing and tells no one again");
// A counter (counter_count >= 1) is not part of a send, and a different price is not this send.
await q(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, counter_count) VALUES ('${ITEM}', '${B2}', '${SELLER}', 3000, 'buyer', 1)`);
const keep = await as(SELLER, `SELECT public.declutter_cancel_saver_offer('${ITEM}', 3000) AS n`);
ok(Number(keep[0]?.n) === 0, "DEC-089 a counter is never cancelled as part of a send");
const anon = await db.query(`SELECT has_function_privilege('anon', 'public.declutter_cancel_saver_offer(uuid, integer)', 'EXECUTE') AS a, has_function_privilege('authenticated', 'public.declutter_cancel_saver_offer(uuid, integer)', 'EXECUTE') AS u`).then((x) => x.rows[0]).catch(() => ({}));
ok(anon.a === false && anon.u === true, "authz: members may call it, anon may not");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

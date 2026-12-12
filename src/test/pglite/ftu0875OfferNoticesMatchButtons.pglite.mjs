#!/usr/bin/env node
/**
 * PGlite proof for 20261212190000 (FTU-0875): the offer and counteroffer notices use the offer card's button words,
 * "Accept, say no or answer with a price within 48 hours." (the card reads Accept / Say no / Answer with a price).
 *
 *   node src/test/pglite/ftu0875OfferNoticesMatchButtons.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/ftu0875OfferNoticesMatchButtons.pglite.mjs # RED: the previous bodies
 *
 * World: the PREVIOUS bodies (declutter_make_offer and declutter_respond_offer from 20261211200400) are created first,
 * then this migration 3x. member_display_name runs VERBATIM from 20261021131322. Stubbed, and said so: the helpers the
 * two bodies call do the minimum, and declutter_notify records (user, title, message). This proves the notice wording
 * of the restated bodies, not the helpers.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = readdirSync(MIG_DIR).find((f) => f.endsWith("_ftu0875_offer_notices_match_the_buttons.sql"));
if (!THIS) throw new Error("migration not found");
function fnFrom(file, head, end = "$fn$;") {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  return t.slice(s, t.indexOf(end, s) + end.length);
}
const PREV = "20261211200400_q5_10_dec099_auto_accept_one_seller_notice.sql";
const memberDisplayName = fnFrom("20261021131322_member_names_first_and_initial.sql", "CREATE OR REPLACE FUNCTION public.member_display_name");
const prevMake = fnFrom(PREV, "CREATE OR REPLACE FUNCTION public.declutter_make_offer(");
const prevRespond = fnFrom(PREV, "CREATE OR REPLACE FUNCTION public.declutter_respond_offer(");
const mig = readFileSync(MIG_DIR + THIS, "utf8");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SELLER = U(1), ANN = U(2);
const ITEM = "22222222-0000-0000-0000-000000000001";

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, phone text);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, title text,
    current_price_cents integer, accepts_offers boolean DEFAULT true, is_free boolean DEFAULT false);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, auto_offers boolean DEFAULT false, floor_price_cents integer);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    amount_cents integer, awaiting text, status text NOT NULL DEFAULT 'open', respond_by timestamptz, counter_count integer NOT NULL DEFAULT 0,
    wanted_id uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz,
    close_reason text);
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text, amount_cents integer, at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_buyer_cards (user_id uuid PRIMARY KEY);
  CREATE TABLE public.notes (user_id uuid, title text, message text, at serial);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
  CREATE FUNCTION public.declutter_lock_buyable_item(p_item_id uuid, p_buyer uuid, OUT o_seller_id uuid, OUT o_price_cents integer, OUT o_title text)
    RETURNS record LANGUAGE sql AS $f$ SELECT seller_id, current_price_cents, title FROM public.declutter_items WHERE id = p_item_id $f$;
  CREATE FUNCTION public.declutter_take_item(p_item_id uuid, p_buyer uuid, p_price integer, p_source text, p_offer_id uuid) RETURNS void
    LANGUAGE sql AS $f$ UPDATE public.declutter_offers SET status = 'accepted' WHERE id = p_offer_id $f$;
  CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_buyer_fee_cents(c integer) RETURNS integer LANGUAGE sql AS $f$ SELECT 0 $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_notice_ref(o uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes (user_id, title, message) VALUES (p_user, p_title, p_message) $f$;
  ${memberDisplayName}
  INSERT INTO public.profiles (user_id, full_name) VALUES ('${SELLER}', 'Sam Seller'), ('${ANN}', 'Ann Savoie');
  INSERT INTO public.declutter_buyer_cards VALUES ('${ANN}');
  INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents) VALUES ('${ITEM}', '${SELLER}', 'live', 'Lamp', 5000);
  INSERT INTO public.declutter_item_private (item_id, auto_offers, floor_price_cents) VALUES ('${ITEM}', false, 3000);
  ${prevMake}
  ${prevRespond}
  GRANT EXECUTE ON FUNCTION public.declutter_make_offer(uuid, integer), public.declutter_respond_offer(uuid, text, integer) TO authenticated;
  GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(mig); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${THIS} x${runs} -> ${applyError ?? "ok"}`);

async function as(uid, sql) {
  await db.exec("BEGIN");
  try {
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', true);`);
    const r = await db.query(sql);
    await db.exec("COMMIT");
    return r.rows;
  } catch (e) {
    await db.exec("ROLLBACK");
    return { error: String(e.message ?? e) };
  }
}
const last = async (uid) => (await db.query(`SELECT title, message FROM public.notes WHERE user_id = '${uid}' ORDER BY at DESC LIMIT 1`)).rows[0] ?? {};
const NOW = "Accept, say no or answer with a price within 48 hours.";

const made = await as(ANN, `SELECT public.declutter_make_offer('${ITEM}', 4000)::text AS id`);
const id = made?.[0]?.id;
check(!!id, `offer made -> ${JSON.stringify(made)}`);
let n = await last(SELLER);
check(n.title === "New offer" && n.message === `Ann S. offered $40.00 on "Lamp". ${NOW}`, `seller's new offer notice -> ${n.message}`);
await as(SELLER, `SELECT public.declutter_respond_offer('${id}', 'counter', 4500) AS r`);
n = await last(ANN);
check(n.message === `You got a $45.00 counteroffer on "Lamp". ${NOW}`, `buyer's counter notice -> ${n.message}`);
await as(ANN, `SELECT public.declutter_respond_offer('${id}', 'counter', 4200) AS r`);
n = await last(SELLER);
check(n.message === `Ann S. sent a $42.00 counteroffer on "Lamp". ${NOW}`, `seller's counter notice -> ${n.message}`);
const old = await db.query(`SELECT count(*)::int AS c FROM public.notes WHERE message LIKE '%decline or send a different price%'`);
check(old.rows[0].c === 0, `no notice says "decline or send a different price" -> ${old.rows[0].c}`);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

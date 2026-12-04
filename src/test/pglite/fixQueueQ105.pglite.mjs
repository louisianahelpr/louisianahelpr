#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q1-05:
 *   20261203173255_declutter_checkout_offer_fixes.sql
 *     DEC-124  declutter_take_item: every BUYER notice says the one price the app shows (item + 5% + 70c,
 *              declutter_buyer_fee_cents); the seller's notices keep the item price.
 *     DEC-078  declutter_set_offer_rules refuses auto answers ('floor_required') unless the lowest price is below the
 *              price; turning auto off, and offers on/off with auto off, still work.
 *   20261203174219_declutter_manager_invite_opens_selling.sql
 *     DEC-517  declutter_manager_offer links the invitee to /declutter?tab=selling; old ?tab=managing notices move too.
 *
 *   node src/test/pglite/fixQueueQ105.pglite.mjs                     # ALL PASS (each migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ105.pglite.mjs  # RED: the previous definitions
 *
 * World: the PREVIOUS definitions created first, VERBATIM from their newest migrations (take_item 20261112023602,
 * set_offer_rules 20261103050349, manager_offer 20261103220428), with member_display_name (20261021131322),
 * declutter_names_hidden (20261112010100) and declutter_buyer_fee_cents (20261015023613) VERBATIM. Stubbed, and said
 * so: require_feature / is_caller_banned / declutter_assert_member / are_users_blocked / declutter_manager_first_name do
 * the minimum; declutter_notify records (user, title, message, link).
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`${suffix} not found`);
  return f;
};
const FIXES = find("_declutter_checkout_offer_fixes.sql");
const MANAGER = find("_declutter_manager_invite_opens_selling.sql");
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const memberDisplayName = fnFrom("20261021131322_member_names_first_and_initial.sql", "CREATE OR REPLACE FUNCTION public.member_display_name");
const namesHidden = fnFrom("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "CREATE OR REPLACE FUNCTION public.declutter_names_hidden(");
const buyerFee = fnFrom("20261015023613_declutter_buyer_fee_f1.sql", "CREATE OR REPLACE FUNCTION public.declutter_buyer_fee_cents(");
const prevTake = fnFrom("20261112023602_declutter_reserved_notice_says_who_accepted.sql", "CREATE OR REPLACE FUNCTION public.declutter_take_item(");
const prevRules = fnFrom("20261103050349_declutter_orders_talk_admin_not_found_is_404.sql", "CREATE OR REPLACE FUNCTION public.declutter_set_offer_rules(");
const prevManager = fnFrom("20261103220428_q2390_publish_manager_takedown_return_problem_free_request_not_found_is_404.sql", "CREATE OR REPLACE FUNCTION public.declutter_manager_offer(");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const O = (n) => `33333333-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), CAL = U(3), EVE = U(4), MAX = U(5);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, title text, current_price_cents integer,
    accepts_offers boolean NOT NULL DEFAULT true, is_seed boolean NOT NULL DEFAULT false, updated_at timestamptz);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer, auto_offers boolean NOT NULL DEFAULT false,
    updated_at timestamptz);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, item_id uuid, buyer_id uuid, seller_id uuid, amount_cents integer,
    awaiting text, status text NOT NULL DEFAULT 'open', respond_by timestamptz, wanted_id uuid, voided_by_line uuid,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
  CREATE TABLE public.declutter_offer_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid, actor_side text,
    action text, amount_cents integer, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    price_cents integer, source text, offer_id uuid, checkout_by timestamptz, status text NOT NULL DEFAULT 'in_cart',
    created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_manager_grants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, manager_id uuid,
    share_type text, share_pct integer, share_cents integer, can_list boolean, can_prices boolean, can_offers boolean,
    can_messages boolean, can_pickups boolean, status text NOT NULL DEFAULT 'offered');
  CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid, link text);
  CREATE TABLE public.notes (user_id uuid, title text, message text, link text, at serial);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_manager_first_name(u uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'Sam' $f$;
  CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_hold_length(p integer, s text) RETURNS interval LANGUAGE sql AS $f$ SELECT interval '24 hours' $f$;
  CREATE FUNCTION public.continue_day_label(d date, t time) RETURNS text LANGUAGE sql AS $f$ SELECT 'Wed, Nov 11 at 2:00 PM' $f$;
  CREATE FUNCTION public.declutter_price_text(p integer) RETURNS text LANGUAGE sql AS $f$ SELECT '$' || to_char(p / 100.0, 'FM999990.00') $f$;
  CREATE FUNCTION public.declutter_free_hold_charge_words(u uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'No charge.' $f$;
  CREATE FUNCTION public.declutter_notice_ref(o uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes (user_id, title, message, link) VALUES (p_user, p_title, p_message, p_link) $f$;
  ${memberDisplayName}
  ${namesHidden}
  ${buyerFee}
  INSERT INTO public.profiles (user_id, full_name) VALUES
    ('${SAM}', 'Sam Seller'), ('${ANN}', 'Ann Savoie'), ('${CAL}', 'Cal Comeaux'), ('${EVE}', 'Eve Evans'), ('${MAX}', 'Max Manager');
  INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents) VALUES
    ('${I(1)}', '${SAM}', 'live', 'Lamp', 2500), ('${I(2)}', '${SAM}', 'live', 'Rug', 4000), ('${I(3)}', '${SAM}', 'live', 'Desk', 4000),
    ('${I(4)}', '${SAM}', 'live', 'Mirror', 4000),
    ('${I(5)}', '${SAM}', 'live', 'Floor equals price', 4000), ('${I(6)}', '${SAM}', 'live', 'No floor', 4000),
    ('${I(7)}', '${SAM}', 'live', 'Real floor', 4000);
  INSERT INTO public.declutter_item_private (item_id, floor_price_cents) VALUES
    ('${I(5)}', 4000), ('${I(6)}', NULL), ('${I(7)}', 3000);
  INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by) VALUES
    ('${O(1)}', '${I(2)}', '${ANN}', '${SAM}', 3500, 'seller', now() + interval '1 day'),
    ('${O(2)}', '${I(3)}', '${CAL}', '${SAM}', 3500, 'buyer', now() + interval '1 day');
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, created_at) VALUES
    ('${O(1)}', 'buyer', 'offer', now() - interval '1 hour'), ('${O(1)}', 'seller', 'accept', now()),
    ('${O(2)}', 'seller', 'counter', now() - interval '1 hour'), ('${O(2)}', 'buyer', 'accept', now());
  INSERT INTO public.notifications (user_id, link) VALUES ('${MAX}', '/declutter?tab=managing'), ('${MAX}', '/declutter?tab=buying');
  ${prevTake}
  ${prevRules}
  ${prevManager}
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
for (const file of [FIXES, MANAGER]) {
  let applyError = null;
  for (let i = 0; i < runs; i++) {
    try { await db.exec(readFileSync(MIG_DIR + file, "utf8")); } catch (e) { applyError = String(e.message ?? e); break; }
  }
  check(applyError === null, `applied ${file} x${runs} -> ${applyError ?? "ok"}`);
}

const q = async (sql) => { try { return (await db.query(sql)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const as = async (uid, sql) => { await db.query(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`); return q(sql); };
const last = async (uid, title) => (await db.query(`SELECT message FROM public.notes WHERE user_id = '${uid}' AND title = '${title.replace(/'/g, "''")}' ORDER BY at DESC LIMIT 1`)).rows[0]?.message ?? null;
const RES30 = "Reserved: check out within 30 minutes", RES = "Reserved for you: check out in 24 hours", BUY = "Someone's buying your item";

// DEC-124. Buy now on a $25.00 item: the app shows $26.95 (2500 + 125 + 70).
await q(`SELECT public.declutter_take_item('${I(1)}', '${EVE}', 2500, 'buy', NULL)`);
check((await last(EVE, RES30))?.startsWith(`"Lamp" is held for you at checkout for $26.95. Pay within 30 minutes`), `DEC-124 Buy now: the buyer -> ${await last(EVE, RES30)}`);
check((await last(SAM, BUY))?.includes(`checking out "Lamp" for $25.00.`), `DEC-124 Buy now: the seller keeps the item price -> ${await last(SAM, BUY)}`);
// The seller accepted Ann's $35.00 offer: she typed $37.45 (3500 + 175 + 70).
await q(`SELECT public.declutter_take_item('${I(2)}', '${ANN}', 3500, 'offer', '${O(1)}')`);
check((await last(ANN, RES))?.startsWith(`Sam S. accepted your $37.45 offer for "Rug".`), `DEC-124 accepted offer: the buyer -> ${await last(ANN, RES)}`);
check((await last(SAM, BUY))?.startsWith(`"Rug" is held for Ann S. at $35.00.`), `DEC-124 accepted offer: the seller -> ${await last(SAM, BUY)}`);
// Cal accepted the seller's counter.
await q(`SELECT public.declutter_take_item('${I(3)}', '${CAL}', 3500, 'offer', '${O(2)}')`);
check((await last(CAL, RES))?.startsWith(`You accepted Sam S.'s $37.45 price for "Desk".`), `DEC-124 counter accepted: the buyer -> ${await last(CAL, RES)}`);
check((await last(SAM, BUY))?.startsWith(`Cal C. accepted your $35.00 price for "Desk".`), `DEC-124 counter accepted: the seller -> ${await last(SAM, BUY)}`);
// An offer-source line with no offer (the default words).
await q(`SELECT public.declutter_take_item('${I(4)}', '${EVE}', 4000, 'offer', NULL)`);
check((await last(EVE, RES))?.startsWith(`"Mirror" is in your cart for $42.70.`), `DEC-124 default: the buyer -> ${await last(EVE, RES)}`);

// DEC-078. Auto answers only with a lowest price below the price.
const rules = (item, accepts, auto) => as(SAM, `SELECT public.declutter_set_offer_rules('${item}', ${accepts}, ${auto})`);
const auto = async (item) => (await q(`SELECT auto_offers FROM public.declutter_item_private WHERE item_id = '${item}'`))[0]?.auto_offers;
const r1 = await rules(I(5), true, true);
check(r1?.error === "floor_required" && (await auto(I(5))) === false, `DEC-078 lowest = price: refused -> ${JSON.stringify(r1)}`);
const r2 = await rules(I(6), true, true);
check(r2?.error === "floor_required" && (await auto(I(6))) === false, `DEC-078 no lowest price: refused -> ${JSON.stringify(r2)}`);
const r3 = await rules(I(7), true, true);
check(!r3?.error && (await auto(I(7))) === true, `DEC-078 lowest below price: saved on -> ${JSON.stringify(r3)}`);
const r4 = await rules(I(5), true, false);
check(!r4?.error && (await auto(I(5))) === false, `DEC-078 auto off on lowest = price still works -> ${JSON.stringify(r4)}`);
const r5 = await rules(I(5), false, true);
check(!r5?.error && (await auto(I(5))) === false, `DEC-078 offers off (auto saved off) still works -> ${JSON.stringify(r5)}`);

// DEC-517. The invite opens Selling, and old notices move to it.
await as(SAM, `SELECT public.declutter_manager_offer('${MAX}', 'percent', 10, true, false, false, false, false)`);
const link = (await q(`SELECT link FROM public.notes WHERE user_id = '${MAX}' ORDER BY at DESC LIMIT 1`))[0]?.link;
check(link === "/declutter?tab=selling", `DEC-517 invite link -> ${link}`);
const old = (await q(`SELECT link FROM public.notifications ORDER BY id`)).map((r) => r.link);
check(JSON.stringify(old) === JSON.stringify(["/declutter?tab=selling", "/declutter?tab=buying"]), `DEC-517 old notices -> ${JSON.stringify(old)}`);

// Grants as restated.
const acl = async (sig) => (await q(`SELECT proacl::text a FROM pg_proc WHERE oid = '${sig}'::regprocedure`))[0]?.a ?? "";
if (runs) {
  check(!/anon=|=X\/postgres,authenticated/.test(await acl("public.declutter_take_item(uuid,uuid,integer,text,uuid)")) || false, `take_item: no anon/authenticated -> ${await acl("public.declutter_take_item(uuid,uuid,integer,text,uuid)")}`);
  check(!/anon=/.test(await acl("public.declutter_set_offer_rules(uuid,boolean,boolean)")), `set_offer_rules: no anon -> ${await acl("public.declutter_set_offer_rules(uuid,boolean,boolean)")}`);
  check(!/anon=/.test(await acl("public.declutter_manager_offer(uuid,text,integer,boolean,boolean,boolean,boolean,boolean)")), "manager_offer: no anon");
}

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);

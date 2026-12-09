#!/usr/bin/env node
/**
 * PGlite proof for <ts>_declutter_test_accounts_off_real_items (fix queue 1203 Q4-10 DEC-127): a test account can no
 * longer hold, be handed or trade for a real seller's item (and a real member a test seller's item). The lock
 * (Buy now, offers, bundle asks), declutter_take_item (accepted offers, free claims) and declutter_offer_swap answer
 * item_not_found (PT404). Test buyer on a test (seed) item and real buyer on a real item still go through.
 *
 *   node src/test/pglite/declutterTestRealSplit.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterTestRealSplit.pglite.mjs  # RED (previous bodies)
 *
 * World: the columns these functions read, cut down. Stubbed, and said so: is_test_subject reads a test_ids table
 * (the real one reads test_accounts / is_seed / fixture emails); blocks, bans, seller-out, seed hiding, the member
 * check and notices are no-ops; swap_items_ok returns the item's seller.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = readdirSync(MIG_DIR).find((f) => f.endsWith("_declutter_test_accounts_off_real_items.sql"));
if (!THIS) throw new Error("migration not found");
const cut = (file, start, tag) => {
  const s = readFileSync(MIG_DIR + file, "utf8");
  const i = s.indexOf(start);
  if (i < 0) throw new Error(`${start} not in ${file}`);
  return s.slice(i, s.indexOf(tag, s.indexOf(`AS ${tag.slice(0, -1)}`, i) + 5) + tag.length);
};
const prev = [
  cut("20261107174801_declutter_buy_now_one_page.sql", "CREATE OR REPLACE FUNCTION public.declutter_lock_buyable_item(p_item_id uuid, p_buyer uuid, OUT", "$function$;"),
  cut("20261107174801_declutter_buy_now_one_page.sql", "CREATE OR REPLACE FUNCTION public.declutter_lock_buyable_item(p_item_id uuid, p_buyer uuid, p_need_card boolean", "$function$;"),
  cut("20261204001900_declutter_free_pick_fallback_notices.sql", "CREATE OR REPLACE FUNCTION public.declutter_take_item(", "$function$;"),
  cut("20261120184430_declutter_no_id_no_setup_fee.sql", "CREATE OR REPLACE FUNCTION public.declutter_offer_swap(", "$fn$;"),
];

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS", m); } else { fail++; console.log("FAIL", m); } };
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE public.test_ids (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT p IS NOT NULL AND EXISTS (SELECT 1 FROM public.test_ids t WHERE t.user_id = p) $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_for(a uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
CREATE FUNCTION public.declutter_price_text(c integer) RETURNS text LANGUAGE sql AS $$ SELECT '$' || c $$;
CREATE FUNCTION public.declutter_buyer_fee_cents(c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, current_price_cents integer, title text,
  status text, sale_mode text, is_seed boolean, updated_at timestamptz);
CREATE TABLE public.declutter_buyer_cards (user_id uuid);
CREATE FUNCTION public.declutter_swap_items_ok(a uuid, b uuid, u uuid, OUT o_seller_id uuid, OUT o_seed boolean,
  OUT o_title text, OUT o_offered_title text) RETURNS record LANGUAGE sql AS
  $$ SELECT i.seller_id, i.is_seed, i.title, 'Mine'::text FROM public.declutter_items i WHERE i.id = a $$;
CREATE TABLE public.declutter_swap_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, offered_item_id uuid,
  buyer_id uuid, seller_id uuid, respond_by timestamptz, is_seed boolean, status text DEFAULT 'open', closed_at timestamptz,
  updated_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(n text, d text) RETURNS text LANGUAGE sql AS $$ SELECT d $$;
CREATE FUNCTION public.declutter_notify(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
for (const b of prev) await db.exec(b);
const migration = readFileSync(MIG_DIR + THIS, "utf8");
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(migration);

const REAL_S = "00000000-0000-0000-0000-0000000000a1", REAL_B = "00000000-0000-0000-0000-0000000000a2";
const TEST_S = "00000000-0000-0000-0000-0000000000b1", TEST_B = "00000000-0000-0000-0000-0000000000b2";
const REAL_ITEM = "10000000-0000-0000-0000-000000000001", TEST_ITEM = "10000000-0000-0000-0000-000000000002";
const MINE = "10000000-0000-0000-0000-000000000003";
const reset = () => db.exec(`
DELETE FROM public.declutter_items; DELETE FROM public.declutter_swap_offers;
INSERT INTO public.declutter_items VALUES
  ('${REAL_ITEM}','${REAL_S}',2000,'Real lamp','live','offers',false,now()),
  ('${TEST_ITEM}','${TEST_S}',2000,'SEED lamp','live','offers',true,now()),
  ('${MINE}','${TEST_B}',1000,'Mine','live','offers',true,now());
`);
await db.exec(`INSERT INTO public.test_ids VALUES ('${TEST_S}'), ('${TEST_B}');`);
const err = async (sql) => { try { await db.query(sql); return null; } catch (e) { return e; } };
const status = async (id) => (await db.query(`SELECT status FROM public.declutter_items WHERE id = '${id}'`)).rows[0].status;

await reset();
let e = await err(`SELECT * FROM public.declutter_lock_buyable_item('${REAL_ITEM}', '${TEST_B}', false)`);
ok(e && e.code === "PT404" && /item_not_found/.test(e.message), `DEC-127: lock refuses a test buyer on a real item (${e?.code} ${e?.message})`);
e = await err(`SELECT * FROM public.declutter_lock_buyable_item('${REAL_ITEM}', '${TEST_B}')`);
ok(e && e.code === "PT404", "DEC-127: the 2-argument lock (offers, bundle asks) refuses it too");
e = await err(`SELECT * FROM public.declutter_lock_buyable_item('${TEST_ITEM}', '${REAL_B}', false)`);
ok(e && e.code === "PT404", "DEC-127: a real buyer on a test seller's item is refused the same way");
e = await err(`SELECT * FROM public.declutter_lock_buyable_item('${TEST_ITEM}', '${TEST_B}', false)`);
ok(e === null, `test buyer on a test item still locks (${e?.message})`);
e = await err(`SELECT * FROM public.declutter_lock_buyable_item('${REAL_ITEM}', '${REAL_B}', false)`);
ok(e === null, `real buyer on a real item still locks (${e?.message})`);

e = await err(`SELECT public.declutter_take_item('${REAL_ITEM}', '${TEST_B}', 2000, 'buy', NULL)`);
ok(e && e.code === "PT404", `DEC-127: take_item refuses a test buyer on a real item (${e?.code} ${e?.message})`);
ok((await status(REAL_ITEM)) === "live", "DEC-127: and the real item stays live (not reserved)");
await db.exec(`UPDATE public.declutter_items SET status = 'sold' WHERE id = '${TEST_ITEM}'`);
e = await err(`SELECT public.declutter_take_item('${TEST_ITEM}', '${TEST_B}', 2000, 'buy', NULL)`);
ok(e && /item_not_available/.test(e.message), `test buyer on a test item gets past the rule (to the next check: ${e?.message})`);

await reset();
await db.exec(`SELECT set_config('t.uid', '${TEST_B}', false)`);
e = await err(`SELECT public.declutter_offer_swap('${REAL_ITEM}', '${MINE}')`);
ok(e && e.code === "PT404", `DEC-127: a test account's trade offer on a real item is refused (${e?.code} ${e?.message})`);
ok(Number((await db.query("SELECT count(*) AS n FROM public.declutter_swap_offers")).rows[0].n) === 0, "DEC-127: no trade offer row was written");
e = await err(`SELECT public.declutter_offer_swap('${TEST_ITEM}', '${MINE}')`);
ok(e === null, `a test account's trade offer on a test item still goes through (${e?.message})`);

const acl = async (sig) => (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE oid = '${sig}'::regprocedure`)).rows[0].a;
const lockAcl = await acl("public.declutter_lock_buyable_item(uuid, uuid, boolean)");
ok(/service_role=X/.test(lockAcl) && !/authenticated=X/.test(lockAcl), `lock: service_role only (${lockAcl})`);
const swapAcl = await acl("public.declutter_offer_swap(uuid, uuid)");
ok(/authenticated=X/.test(swapAcl) && !/anon=/.test(swapAcl), `offer_swap: authenticated + service_role (${swapAcl})`);
console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);

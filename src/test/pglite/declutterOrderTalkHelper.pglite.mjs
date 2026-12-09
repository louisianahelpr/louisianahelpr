#!/usr/bin/env node
/**
 * PGlite proof for 20261207163629_declutter_order_talk_helper.sql (fix queue 12-03 Q3-15 review, FTU-1147).
 *
 *   node src/test/pglite/declutterOrderTalkHelper.pglite.mjs   # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip ...                                     # RED: no such function
 *
 *   - the order's buyer (and seller) get the first name of the seller's ACTIVE manager who has the messages part
 *   - no manager, an offered/ended grant, or a grant without the messages part: NULL
 *   - someone not on the order, signed out, or a NULL order: NULL (says nothing about other people's orders)
 *   - behind 'declutter_manager': while it is off for the caller, require_feature refuses (an ordinary account)
 *   - grants: authenticated + service_role, never anon or PUBLIC
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: no migration (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

const db = new PGlite();
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
await db.exec(`
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE SCHEMA auth;
CREATE TABLE public._who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM public._who LIMIT 1 $$;
-- The switch: on for the callers listed in _testers, as 'testers' would be.
CREATE TABLE public._off (k text);
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public._off WHERE _off.k = require_feature.k) THEN
    RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501';
  END IF;
END $$;
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(n text, x text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
CREATE TABLE public.declutter_manager_grants (id uuid DEFAULT gen_random_uuid(), seller_id uuid, manager_id uuid, status text,
  can_messages boolean DEFAULT false, can_list boolean DEFAULT false, created_at timestamptz DEFAULT now());
`);
// The real name helper, verbatim from its migration.
{
  const s = readFileSync(new URL("../../../supabase/migrations/20261101181005_declutter_manager_mode.sql", import.meta.url).pathname, "utf8");
  const at = s.lastIndexOf("CREATE OR REPLACE FUNCTION public.declutter_manager_first_name(");
  const close = s.indexOf("$fn$", s.indexOf("$fn$", at) + 4) + 4;
  await db.exec(s.slice(at, s.indexOf(";", close) + 1));
}
const FILE = "20261207163629_declutter_order_talk_helper.sql";
const MIGRATION = readFileSync(new URL(`../../../supabase/migrations/${FILE}`, import.meta.url).pathname, "utf8");
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}

const BUYER = "00000000-0000-4000-8000-0000000000b1";
const SELLER = "00000000-0000-4000-8000-0000000000c1";
const DANA = "00000000-0000-4000-8000-0000000000d1";
const OTHER = "00000000-0000-4000-8000-0000000000e1";
const ORDER = "00000000-0000-4000-8000-000000000001";
await q(`INSERT INTO public.profiles VALUES ($1, 'Dana Smith'), ($2, 'Kaci Jones')`, [DANA, SELLER]);
await q(`INSERT INTO public.declutter_orders VALUES ($1, $2, $3)`, [ORDER, BUYER, SELLER]);
const as = async (uid) => { await q(`DELETE FROM public._who`); if (uid) await q(`INSERT INTO public._who VALUES ($1)`, [uid]); };
const ask = async (order = ORDER) => { const r = await q(`SELECT public.declutter_order_talk_helper($1) AS n`, [order]); return Array.isArray(r) ? r[0].n : r; };

await as(BUYER);
ok((await ask()) === null, "no manager: NULL");
await q(`INSERT INTO public.declutter_manager_grants (seller_id, manager_id, status, can_messages) VALUES ($1, $2, 'offered', true)`, [SELLER, DANA]);
ok((await ask()) === null, "an offered grant (not accepted yet): NULL");
await q(`UPDATE public.declutter_manager_grants SET status = 'active', can_messages = false, can_list = true`);
ok((await ask()) === null, "an active grant without the messages part: NULL");
await q(`UPDATE public.declutter_manager_grants SET can_messages = true`);
ok((await ask()) === "Dana", `the buyer of a managed seller's order gets the manager's first name (${JSON.stringify(await ask())})`);
await as(SELLER);
ok((await ask()) === "Dana", "the seller gets it too");
await as(OTHER);
ok((await ask()) === null, "someone not on the order: NULL");
await as(null);
ok((await ask()) === null, "signed out: NULL");
await as(BUYER);
ok((await ask(null)) === null, "a NULL order: NULL");
await q(`UPDATE public.declutter_manager_grants SET status = 'ended'`);
ok((await ask()) === null, "an ended grant: NULL");
await q(`UPDATE public.declutter_manager_grants SET status = 'active'`);
await q(`INSERT INTO public._off VALUES ('declutter_manager')`);
const refused = await ask();
ok(!!refused?.error && /feature_disabled/.test(refused.error), `an ordinary account (switch off for it) is refused (${JSON.stringify(refused)})`);

if (!skip) {
  const acl = (await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_order_talk_helper'`))[0]?.a ?? "";
  ok(/authenticated=X/.test(acl) && /service_role=X/.test(acl) && !/(^|[{,])anon=|(^|[{,])=X/.test(acl), `grants: authenticated + service_role only (${acl})`);
  const vol = (await q(`SELECT provolatile v, prosecdef d FROM pg_proc WHERE proname = 'declutter_order_talk_helper'`))[0];
  ok(vol?.v === "s" && vol?.d === true, "STABLE, SECURITY DEFINER");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

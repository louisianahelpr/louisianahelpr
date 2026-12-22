#!/usr/bin/env node
/**
 * PGlite proof for SHO-414 (20261221210905_shops_talk_in_pages): an open shop chat is read in parts. The newest 100
 * first, the 100 before a message on asking, and only what came after the newest one held on each check. Who may read
 * is still shops_talk_view's answer: a stranger, a signed-out caller and a member without Shops are refused as before.
 *
 *   node src/test/pglite/shopsTalkPages.pglite.mjs                    # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsTalkPages.pglite.mjs # RED
 *   MIGRATION_PATH=<planted copy> node ...                            # RED on a planted defect
 *
 * The newest shops_talk_view and shop_talk_side are lifted from supabase/migrations. Stubs: the Shops switch, blocks,
 * the shop's standing and the open-order exception (off).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261221210905_shops_talk_in_pages.sql`, "utf8");

/** The newest CREATE of a function, as its file writes it. */
function newestFn(name) {
  for (const f of [...FILES].reverse()) {
    const sql = readFileSync(DIR + f, "utf8");
    const at = sql.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));
    if (at < 0) continue;
    const tag = /AS (\$[a-z_]*\$)/i.exec(sql.slice(at))[1];
    const open = sql.indexOf(tag, at);
    return `${sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length)};`;
  }
  throw new Error(`no definition of ${name}`);
}

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const M = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BUYER = U(2), STRANGER = U(3), NOFEAT = U(5), SHOP = U(10), TALK = U(20), OTHER = U(21);

const db = new PGlite();
await db.exec(`
  SET check_function_bodies = off;
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS DISTINCT FROM '${NOFEAT}'::uuid $$;
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE plpgsql AS $$
    BEGIN IF NOT public.feature_enabled_for(p_key) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF; END $$;
  CREATE FUNCTION public.shop_talk_has_open_order(p_talk uuid, p_uid uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_names_hidden(x uuid, y uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.shop_state_ok_for(p uuid, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
  CREATE TABLE public.shop_talks (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid);
  CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY, talk_id uuid, sender_id uuid, sender_side text, body text, created_at timestamptz,
    about_order_id uuid, about_request_id uuid, removed_at timestamptz);
  CREATE FUNCTION public.shop_talk_about(a uuid, b uuid, c uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT CASE WHEN b IS NOT NULL THEN jsonb_build_object('title', 'Pecan pie') END $$;
  INSERT INTO public.profiles VALUES ('${BUYER}', 'Ruth Boudreaux');
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery');
  INSERT INTO public.shop_talks VALUES ('${TALK}', '${SHOP}', '${BUYER}'), ('${OTHER}', '${SHOP}', '${STRANGER}');
  INSERT INTO public.shop_talk_messages
    SELECT ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '${TALK}', '${BUYER}', CASE WHEN n % 2 = 0 THEN 'shop' ELSE 'buyer' END,
           'message ' || n, '2026-12-01 10:00:00+00'::timestamptz + n * interval '10 minutes'
      FROM generate_series(1, 250) n;
  REVOKE ALL ON public.shop_talks, public.shop_talk_messages, public.shops, public.profiles FROM anon, authenticated;
`);
await db.exec(newestFn("shop_talk_side"));
await db.exec(newestFn("shops_talk_view"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const check = (ok, name, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); };
const page = async (uid, args, role = "authenticated") => {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false); SET ROLE ${role}`);
  try { return (await db.query(`SELECT public.shops_talk_page(${args}) AS v`)).rows[0].v; } catch (e) { return { err: e.message, messages: [] }; }
  finally { await db.exec(`RESET ROLE; SELECT set_config('test.uid', '', false)`); }
};
const nums = (v) => v.messages.map((m) => Number(m.body.split(" ")[1]));
const span = (v) => `${nums(v)[0]}-${nums(v).at(-1)} (${v.messages.length}) earlier=${v.has_earlier} ${v.err ?? ""}`;

const first = await page(BUYER, `'${TALK}'`);
check(span(first).startsWith("151-250 (100) earlier=true"), "the first read is the newest 100, and says there are more", span(first));
check(first.other_label === "Ruth's Bakery" && first.side === "buyer" && first.open === true, "the rest of the chat comes with it", JSON.stringify({ ...first, messages: 0 }));
check(first.messages[99]?.mine === false && first.messages[98]?.mine === true, "whose message is whose is kept");
// SHO-390/SHO-391 (20261221210820): what a message is about, and that one was taken down, reach each part.
await db.exec(`UPDATE public.shop_talk_messages SET about_order_id = '${M(1)}', removed_at = now() WHERE id = '${M(250)}'`);
const about = (await page(BUYER, `'${TALK}'`)).messages[99];
check(about?.about === "Pecan pie" && about?.removed === true, "about and removed come with the part", JSON.stringify(about));
const two = await page(BUYER, `'${TALK}', '${M(151)}'`);
check(span(two).startsWith("51-150 (100) earlier=true"), "the 100 before the oldest one held", span(two));
const three = await page(BUYER, `'${TALK}', '${M(51)}'`);
check(span(three).startsWith("1-50 (50) earlier=false"), "the last part says there are no more", span(three));
const none = await page(BUYER, `'${TALK}', '${M(999)}'`);
check(!none.err && none.messages.length === 0 && none.has_earlier === false, "a message from no chat gives nothing", span(none));

const newest = first.messages[99]?.created_at ?? "2026-12-03 03:40:00+00";
const quiet = await page(OWNER, `'${TALK}', NULL, '${newest}'`);
check(!quiet.err && nums(quiet).join() === "250" && quiet.has_earlier === null, "a check with nothing new sends one message, not the chat", span(quiet));
await db.exec(`INSERT INTO public.shop_talk_messages VALUES ('${M(251)}', '${TALK}', '${BUYER}', 'buyer', 'message 251', '${newest}'::timestamptz - interval '20 seconds'),
  ('${M(252)}', '${TALK}', '${BUYER}', 'buyer', 'message 252', '${newest}'::timestamptz + interval '1 hour')`);
const fresh = await page(OWNER, `'${TALK}', NULL, '${newest}'`);
check(nums(fresh).includes(252), "a check brings the new message", span(fresh));
check(nums(fresh).includes(251), "and one that landed late with a slightly earlier time", span(fresh));
check(nums(fresh).length === 3, "and nothing older", span(fresh));

const empty = await page(STRANGER, `'${OTHER}'`);
check(!empty.err && empty.messages.length === 0 && empty.has_earlier === false, "an empty chat", span(empty));
const stranger = await page(STRANGER, `'${TALK}'`);
check(/talk_not_found/.test(stranger.err ?? ""), "a stranger is refused", stranger.err ?? "read it");
const off = await page(NOFEAT, `'${TALK}'`);
check(/feature_disabled/.test(off.err ?? ""), "Shops off is refused", off.err ?? "read it");
const out = await page(null, `'${TALK}'`);
check(/not_authenticated/.test(out.err ?? ""), "signed out is refused", out.err ?? "read it");
const anon = await page(null, `'${TALK}'`, "anon");
check(/permission denied/.test(anon.err ?? ""), "the anon role can't call it", anon.err ?? "called");

console.log(failed ? `${failed} FAIL` : "ALL PASS");
process.exit(failed ? 1 : 0);

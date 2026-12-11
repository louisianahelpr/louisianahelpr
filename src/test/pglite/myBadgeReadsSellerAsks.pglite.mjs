#!/usr/bin/env node
/**
 * PGlite proof for 20261211190000_q4_98_badge_reads_seller_asks.sql (fix queue 12-03, Q4-98, DEC-465): the
 * 'seller_asks' section of my_badge_reads.
 *
 *   1. the seller gets one row per unanswered question on a LIVE or PAUSED listing, one per open trade offer before
 *      respond_by, one per open bundle request before respond_by (with its item count);
 *   2. left out: an answered or removed question, a question on a sold listing, a trade that is not open or past
 *      respond_by, a bundle request not open or past respond_by;
 *   3. another member's asks never show (the seller_id filters), and a member with none gets [];
 *   4. absent when not asked; a source that cannot be read leaves ONLY this key null (the client then falls back);
 *   5. the migration runs 3x (replay-safe), SECURITY INVOKER, anon cannot execute it.
 * Run: node src/test/pglite/myBadgeReadsSellerAsks.pglite.mjs  (NEW_MIGRATION=skip runs without the migration: expect FAILs)
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261211190000_q4_98_badge_reads_seller_asks.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
let pass = 0;
let fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const I = (n) => `11111111-0000-4000-8000-00000000000${n}`;
const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;

CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text);
CREATE TABLE public.declutter_questions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, answer text, removed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_swap_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, seller_id uuid, status text, respond_by timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_bundle_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, status text, respond_by timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_bundle_request_items (request_id uuid, item_id uuid);
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;

INSERT INTO public.declutter_items VALUES
  ('${I(1)}', '${A}', 'Brass lamp', 'live'), ('${I(2)}', '${A}', 'Oak chair', 'paused'),
  ('${I(3)}', '${A}', 'Sold desk', 'sold'), ('${I(4)}', '${B}', 'B rug', 'live');
INSERT INTO public.declutter_questions (item_id, answer, removed_at) VALUES
  ('${I(1)}', NULL, NULL), ('${I(2)}', NULL, NULL),          -- 2 count
  ('${I(1)}', 'Yes', NULL), ('${I(1)}', NULL, now()),         -- answered, removed
  ('${I(3)}', NULL, NULL), ('${I(4)}', NULL, NULL);           -- sold listing, B's listing
INSERT INTO public.declutter_swap_offers (item_id, seller_id, status, respond_by) VALUES
  ('${I(1)}', '${A}', 'open', now() + interval '20 hours'),   -- counts
  ('${I(1)}', '${A}', 'open', now() - interval '1 hour'),     -- past respond_by
  ('${I(2)}', '${A}', 'accepted', now() + interval '20 hours'),
  ('${I(4)}', '${B}', 'open', now() + interval '20 hours');
INSERT INTO public.declutter_bundle_requests (id, seller_id, status, respond_by) VALUES
  ('cccccccc-0000-4000-8000-000000000001', '${A}', 'open', now() + interval '30 hours'),   -- counts
  ('cccccccc-0000-4000-8000-000000000002', '${A}', 'open', now() - interval '1 hour'),
  ('cccccccc-0000-4000-8000-000000000003', '${A}', 'declined', now() + interval '30 hours');
INSERT INTO public.declutter_bundle_request_items VALUES
  ('cccccccc-0000-4000-8000-000000000001', '${I(1)}'), ('cccccccc-0000-4000-8000-000000000001', '${I(2)}'), ('cccccccc-0000-4000-8000-000000000001', '${I(3)}');
`);

const sql = readFileSync(MIG, "utf8");
if (!skip) for (let i = 0; i < 3; i++) await db.exec(sql);
ok(true, "migration applied 3x without error (replay-safe)");

async function as(uid, keys = "ARRAY['seller_asks']") {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${uid ? "authenticated" : "anon"};`);
  try {
    const r = await db.query(`SELECT public.my_badge_reads(${keys}) AS j`);
    return { j: r.rows[0].j };
  } catch (e) {
    return { err: String(e.message ?? e) };
  } finally {
    await db.exec("RESET ROLE;");
  }
}

const a = await as(A);
const rows = a.j?.seller_asks ?? [];
const kinds = (k) => rows.filter((r) => r.kind === k);
ok(!a.err && Array.isArray(a.j?.seller_asks), "A gets a seller_asks array", JSON.stringify(a));
ok(kinds("question").length === 2 && kinds("question").some((r) => r.title === "Brass lamp") && kinds("question").some((r) => r.title === "Oak chair"),
  "two questions: the live and the paused listing, with titles (not answered, removed, sold or B's)", JSON.stringify(kinds("question")));
ok(kinds("trade").length === 1 && kinds("trade")[0].title === "Brass lamp" && !!kinds("trade")[0].due, "one trade: open and before respond_by, with the wanted listing's title and its due", JSON.stringify(kinds("trade")));
ok(kinds("bundle").length === 1 && Number(kinds("bundle")[0].count) === 3 && !!kinds("bundle")[0].due, "one bundle request: open, before respond_by, 3 items", JSON.stringify(kinds("bundle")));
ok(rows.length === 4, "four rows in all (the chip's count for this seller)", String(rows.length));

const b = await as(B);
ok(!b.err && b.j.seller_asks.length === 2 && b.j.seller_asks.every((r) => r.title === "B rug"), "B gets only B's question and trade", JSON.stringify(b));
const none = await as("dddddddd-0000-4000-8000-000000000004");
ok(!none.err && Array.isArray(none.j.seller_asks) && none.j.seller_asks.length === 0, "a member with none gets []", JSON.stringify(none));

const notAsked = await as(A, "ARRAY['backout']");
ok(!notAsked.err && !("seller_asks" in notAsked.j), "absent when not asked");

await db.exec("REVOKE SELECT ON public.declutter_swap_offers FROM authenticated;");
const denied = await as(A, "ARRAY['seller_asks','backout']");
ok(!denied.err && denied.j.seller_asks === null && "seller_asks" in denied.j, "an unreadable source leaves ONLY seller_asks null", JSON.stringify(denied));
await db.exec("GRANT SELECT ON public.declutter_swap_offers TO authenticated;");

const anon = await as(null);
ok(!!anon.err && /permission denied|does not exist/.test(anon.err), "anon cannot execute my_badge_reads", JSON.stringify(anon));
const acl = await db.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE proname = 'my_badge_reads'`);
ok(acl.rows.length === 1 && !/anon=/.test(acl.rows[0].acl) && /authenticated=X/.test(acl.rows[0].acl) && acl.rows[0].prosecdef === false, "proacl: authenticated only, SECURITY INVOKER", JSON.stringify(acl.rows));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

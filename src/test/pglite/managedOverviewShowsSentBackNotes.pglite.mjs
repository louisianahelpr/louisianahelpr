#!/usr/bin/env node
/**
 * PGlite proof for 20261203175352_managed_overview_shows_sent_back_notes (fix queue 12-03, DEC-516 point b): the
 * manager's read of the seller (declutter_managed_overview) now returns 'submissions', so the manager's Drafts list can
 * say a draft is waiting for her OK, or that she sent it back and why. Only this manager's submissions to this seller,
 * only while the 'list' part is on, and everything else in the overview is as before.
 *
 *   node src/test/pglite/managedOverviewShowsSentBackNotes.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/managedOverviewShowsSentBackNotes.pglite.mjs # RED: 20261101181005's body
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203175352_managed_overview_shows_sent_back_notes.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the body before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = { file: f, sql: sql.slice(m.index, sql.indexOf(";", close) + 1) };
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `62000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), MGR = id(2), OTHER_MGR = id(3), OTHER_SELLER = id(4), G1 = id(5), G2 = id(6), G3 = id(7);
const D1 = id(10), D2 = id(11), D3 = id(12), D4 = id(13);

const before = bodyBefore("declutter_managed_overview");
check("the body before this file is 20261101181005's", before?.file === "20261101181005_declutter_manager_mode.sql", before?.file);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_manager_first_name(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Kaci' $$;
CREATE TABLE public.declutter_manager_grants (id uuid PRIMARY KEY, seller_id uuid, manager_id uuid, status text,
  can_list boolean, can_prices boolean, can_offers boolean, can_messages boolean, can_pickups boolean);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text, current_price_cents integer, updated_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
CREATE TABLE public.declutter_offers (id uuid, item_id uuid, seller_id uuid, buyer_id uuid, amount_cents integer, awaiting text, respond_by timestamptz, status text);
CREATE TABLE public.declutter_questions (id uuid, item_id uuid, question text, answer text, answered_at timestamptz, created_at timestamptz, removed_at timestamptz);
CREATE TABLE public.declutter_orders (id uuid, seller_id uuid, buyer_id uuid, status text, handover text, items_cents integer, paid_at timestamptz, closed_at timestamptz);
CREATE TABLE public.declutter_manager_submissions (item_id uuid PRIMARY KEY, grant_id uuid, seller_id uuid, manager_id uuid,
  status text, note text, submitted_at timestamptz DEFAULT now(), decided_at timestamptz);
INSERT INTO public.declutter_manager_grants VALUES
  ('${G1}', '${SELLER}', '${MGR}', 'active', true, false, true, true, false),
  ('${G2}', '${SELLER}', '${OTHER_MGR}', 'ended', true, false, false, false, false),
  ('${G3}', '${OTHER_SELLER}', '${MGR}', 'active', false, false, true, false, false);
INSERT INTO public.declutter_items (id, seller_id, title, status, current_price_cents) VALUES
  ('${D1}', '${SELLER}', 'Oak dresser', 'draft', 4000), ('${D2}', '${SELLER}', 'Lamp', 'draft', 1500),
  ('${D3}', '${SELLER}', 'Rug', 'draft', 2000), ('${D4}', '${OTHER_SELLER}', 'Chair', 'draft', 1000);
INSERT INTO public.declutter_manager_submissions (item_id, grant_id, seller_id, manager_id, status, note, submitted_at, decided_at) VALUES
  ('${D1}', '${G1}', '${SELLER}', '${MGR}', 'sent_back', 'Price is too high, try 30', now() - interval '2 hours', now() - interval '1 hour'),
  ('${D2}', '${G1}', '${SELLER}', '${MGR}', 'waiting', NULL, now() - interval '30 minutes', NULL),
  ('${D3}', '${G2}', '${SELLER}', '${OTHER_MGR}', 'sent_back', 'Note to the other manager', now(), now()),
  ('${D4}', '${G3}', '${OTHER_SELLER}', '${MGR}', 'sent_back', 'Another seller''s note', now(), now());
GRANT USAGE ON SCHEMA public TO authenticated, anon;
`);
if (MODE === "skip") await db.exec(before.sql);
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`); };
const overview = async (uid, seller) => { await as(uid); try { return (await db.query(`SELECT public.declutter_managed_overview($1) AS o`, [seller])).rows[0].o; } catch (e) { return { err: e.message }; } finally { await db.exec("RESET ROLE"); } };

const o = await overview(MGR, SELLER);
const subs = o.submissions ?? [];
const d1 = subs.find((x) => x.item_id === D1);
check("the overview returns submissions", Array.isArray(o.submissions), JSON.stringify(o.submissions));
check("a sent-back draft carries the seller's note and when she decided", d1?.status === "sent_back" && d1?.note === "Price is too high, try 30" && !!d1?.decided_at, JSON.stringify(d1));
check("a draft waiting for her OK reads 'waiting'", subs.find((x) => x.item_id === D2)?.status === "waiting");
check("another manager's submission (and note) to this seller is not returned", !subs.some((x) => x.item_id === D3));
check("this manager's submission to another seller is not returned", !subs.some((x) => x.item_id === D4));
check("everything else in the overview is unchanged", o.items?.length === 3 && Array.isArray(o.offers) && Array.isArray(o.questions) && Array.isArray(o.orders) && o.parts?.list === true);
await db.exec(`UPDATE public.declutter_manager_grants SET can_list = false, can_messages = true WHERE id = '${G1}'`);
const noList = await overview(MGR, SELLER);
check("with the Listing part off, no submissions are returned", Array.isArray(noList.submissions) && noList.submissions.length === 0, JSON.stringify(noList.submissions));
const stranger = await overview(OTHER_MGR, SELLER);
check("a member with no active grant is still refused", /not_your_seller/.test(stranger.err ?? ""), stranger.err);
if (!MODE) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_managed_overview'`)).rows[0].a;
  check("declutter_managed_overview: authenticated and service_role, never anon or PUBLIC", /authenticated=X/.test(acl) && /service_role=X/.test(acl) && !/anon=X/.test(acl) && !/[{,]=X/.test(acl), acl);
}
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

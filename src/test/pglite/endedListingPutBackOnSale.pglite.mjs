#!/usr/bin/env node
/**
 * PGlite proof for 20261203171627_ended_listing_put_back_on_sale (fix queue 12-03, DEC-518 review): an 'ended'
 * listing that no haul-away holds, and that did not come down after its fourth round, can be put back. With 1-12
 * photos it goes live (after the pickup-time check); with none it goes back to the seller's draft. A haul-away's item
 * and a fourth-round item stay ended. declutter_my_ended_put_back lists exactly the ones that would take.
 *
 *   node src/test/pglite/endedListingPutBackOnSale.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/endedListingPutBackOnSale.pglite.mjs # RED: the body before it
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203171627_ended_listing_put_back_on_sale.sql";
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
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), OTHER = id(2), NOTIMES = id(3);
const ONE = id(10), NONE = id(11), HAUL = id(12), ROUNDS = id(13), PAUSED = id(14), LIVE = id(15), OTHERS = id(16), NOTIMES_ITEM = id(17);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, relist_count smallint NOT NULL DEFAULT 0,
  listed_until timestamptz, updated_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid);
CREATE TABLE public.declutter_haul_aways (item_id uuid PRIMARY KEY, prior_status text);
CREATE TABLE public.declutter_pickup_windows (seller_id uuid);
INSERT INTO public.declutter_pickup_windows VALUES ('${SELLER}');
INSERT INTO public.declutter_items (id, seller_id, status, relist_count, listed_until) VALUES
  ('${ONE}', '${SELLER}', 'ended', 1, now() + interval '5 days'),
  ('${NONE}', '${SELLER}', 'ended', 0, now() + interval '5 days'),
  ('${HAUL}', '${SELLER}', 'ended', 0, now() + interval '5 days'),
  ('${ROUNDS}', '${SELLER}', 'ended', 3, now() - interval '1 day'),
  ('${PAUSED}', '${SELLER}', 'paused', 0, now() + interval '5 days'),
  ('${LIVE}', '${SELLER}', 'live', 0, now() + interval '5 days'),
  ('${OTHERS}', '${OTHER}', 'ended', 0, now() + interval '5 days'),
  ('${NOTIMES_ITEM}', '${NOTIMES}', 'ended', 0, now() + interval '5 days');
INSERT INTO public.declutter_item_photos (item_id) VALUES ('${ONE}'), ('${HAUL}'), ('${HAUL}'), ('${HAUL}'), ('${ROUNDS}'), ('${PAUSED}'), ('${OTHERS}'), ('${NOTIMES_ITEM}');
INSERT INTO public.declutter_haul_aways VALUES ('${HAUL}', 'live');
GRANT USAGE ON SCHEMA public TO authenticated, anon;
`);
if (MODE) await db.exec(bodyBefore("declutter_relist_listing"));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const as = async (uid, role = "authenticated") => { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${role};`); };
const relist = async (item) => { try { return (await db.query(`SELECT public.declutter_relist_listing($1) AS s`, [item])).rows[0].s; } catch (e) { return `ERR ${e.message}`; } };
const status = async (item) => { await db.exec("RESET ROLE"); return (await db.query(`SELECT status FROM public.declutter_items WHERE id = $1`, [item])).rows[0].status; };

if (!MODE) {
  await as(SELLER);
  const offered = (await db.query(`SELECT * FROM public.declutter_my_ended_put_back()`)).rows;
  const ids = offered.map((r) => r.item_id).sort();
  check("the put-back list holds only her ended items no haul-away holds and not ended by the fourth round", JSON.stringify(ids) === JSON.stringify([ONE, NONE].sort()), ids.join(","));
  check("with each one's photo count", offered.find((r) => r.item_id === ONE)?.photo_count === 1 && offered.find((r) => r.item_id === NONE)?.photo_count === 0);
}
await as(SELLER);
const sOne = await relist(ONE);
check("an ended 1-photo listing with no haul-away goes back live", sOne === "live" && (await status(ONE)) === "live", sOne);
await as(SELLER);
const sNone = await relist(NONE);
check("an ended listing with no photo goes back to her draft, to add one", sNone === "draft" && (await status(NONE)) === "draft", sNone);
await as(SELLER);
const sHaul = await relist(HAUL);
check("a listing a haul-away holds stays ended", sHaul.startsWith("ERR") && (await status(HAUL)) === "ended", sHaul);
await as(SELLER);
const sRounds = await relist(ROUNDS);
check("a listing that came down after its fourth round stays ended", sRounds.startsWith("ERR") && (await status(ROUNDS)) === "ended", sRounds);
await as(SELLER);
check("a paused listing still relists", (await relist(PAUSED)) === "live");
await as(SELLER);
check("a live listing is still refused", (await relist(LIVE)).startsWith("ERR item_not_editable"));
await as(SELLER);
const sOthers = await relist(OTHERS);
check("another seller's ended listing is not found", sOthers.startsWith("ERR item_not_found") && (await status(OTHERS)) === "ended", sOthers);
await as(NOTIMES);
const sTimes = await relist(NOTIMES_ITEM);
check("going live still needs a pickup time on file", sTimes.startsWith("ERR pickup_windows_required") && (await status(NOTIMES_ITEM)) === "ended", sTimes);
if (!MODE) {
  for (const fn of ["declutter_relist_listing", "declutter_my_ended_put_back"]) {
    const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0].a;
    check(`${fn}: members, never anon`, /authenticated=X/.test(acl) && !/anon=X/.test(acl) && !/[{,]=X/.test(acl), acl);
  }
}
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);

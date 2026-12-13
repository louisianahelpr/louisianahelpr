#!/usr/bin/env node
/**
 * PGlite proof for DEC-014 (20261213073819_declutter_browse_paged.sql): Browse, search, filters and the map no longer
 * stop at the newest 500 listings.
 *
 *   node src/test/pglite/declutterBrowsePaged.pglite.mjs                 # after (migration applied 3x)
 *   DEC014=before node src/test/pglite/declutterBrowsePaged.pglite.mjs   # before: the reads the app made (must FAIL)
 *   MUTANT=<name> node src/test/pglite/declutterBrowsePaged.pglite.mjs   # a planted defect: must FAIL
 *
 * World: declutter_items / declutter_item_photos / feature_switches with RLS on. The guest policies and column grants
 * run VERBATIM from 20261031060656_declutter_guest_read.sql; the member policy is prod's qual (pg_policies, 12-13) over
 * stub helpers. The search, miles and fee helpers run from their newest migrations, verbatim; so does the old
 * declutter_map_pins() (20261102023411). 620 live listings: the nearest one, an old "couch", is NOT among the newest
 * 500.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((n) => n.endsWith(".sql")).sort();
const mig = (suffix) => {
  const f = FILES.find((n) => n.endsWith(suffix));
  if (!f) throw new Error(`migration *${suffix} not found`);
  return readFileSync(MIG_DIR + f, "utf8");
};
/** The NEWEST migration's CREATE OR REPLACE FUNCTION public.<name>(...) statement, any dollar tag. */
const newestFn = (name) => {
  for (const f of [...FILES].reverse()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const at = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
    if (at < 0) continue;
    const rest = sql.slice(at);
    const tag = rest.match(/AS\s+(\$[A-Za-z_]*\$)/)[1];
    const open = rest.indexOf(tag);
    const close = rest.indexOf(tag, open + tag.length);
    return rest.slice(0, close + tag.length) + ";";
  }
  throw new Error(`no migration defines ${name}`);
};

const BEFORE = process.env.DEC014 === "before";
let THIS = mig("_declutter_browse_paged.sql");
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // Runs as the owner: the guest's row policies stop deciding, so hidden and test listings leak.
  definer: ["SECURITY INVOKER", "SECURITY DEFINER"],
  // Paused, draft and sold listings come back.
  status: ["     WHERE i.status IN ('live', 'reserved')\n       AND (NOT COALESCE(p_exclude_own", "     WHERE true\n       AND (NOT COALESCE(p_exclude_own"],
  // A page without the 250 ceiling (one call could ask for everything again).
  ceiling: ["COALESCE(p_limit, 48), 1), 250)", "COALESCE(p_limit, 48), 1), 100000)"],
  // The price filter on the bare price, not the price the buyer sees (DEC-006).
  fee: ["public.declutter_buyer_total_cents(i.current_price_cents) >= v_lo", "i.current_price_cents >= v_lo"],
  // Running bumps no longer first.
  bump: ["             n.bumped DESC,\n", ""],
  // Items on hold no longer last.
  held: ["             (n.status = 'reserved') ASC,\n", ""],
  // Own listings never left out.
  own: ["(NOT COALESCE(p_exclude_own, true) OR", "(true OR"],
  // Distance ignored.
  miles: ["WHERE NOT v_has_origin OR p_max_miles IS NULL OR m.miles <= p_max_miles", "WHERE true"],
  // The map's pins for any listing, not just the ones asked for: back to a capped newest-first read.
  pinIds: ["       WHERE i.id = ANY (p_item_ids)\n", "       WHERE true\n"],
  // Guests may call the pins.
  pinAnon: ["REVOKE ALL ON FUNCTION public.declutter_browse_pins(uuid[]) FROM PUBLIC, anon;", "GRANT EXECUTE ON FUNCTION public.declutter_browse_pins(uuid[]) TO anon;"],
  // The cover photo is not the first one.
  cover: ["ORDER BY ph.item_id, ph.position, ph.id", "ORDER BY ph.item_id, ph.position DESC, ph.id"],
  // The search words are not clamped (a 22 KB query held a backend 3 s per call).
  clamp: ["btrim(left(COALESCE(p_query, ''), 100))", "btrim(COALESCE(p_query, ''))"],
};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !THIS.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  THIS = THIS.replaceAll(m[0], m[1]);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const I = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const S = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ME = S(9001), BLOCKED = S(9002);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  CREATE TABLE public.whoami (uid uuid); GRANT SELECT ON public.whoami TO anon, authenticated;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM public.whoami LIMIT 1 $$;
  CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text NOT NULL);
  CREATE FUNCTION public.feature_enabled_for(k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
    $$ SELECT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = k AND s.audience = 'everyone') $$;
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN
    IF NOT public.feature_enabled_for(k) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF; END $$;
  CREATE TABLE public.seed_setting (hidden boolean); INSERT INTO public.seed_setting VALUES (true);
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT hidden FROM public.seed_setting $$;
  CREATE TABLE public.blocks (uid uuid);
  CREATE FUNCTION public.declutter_my_block_partners() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT array_agg(uid) FROM public.blocks $$;
  GRANT EXECUTE ON FUNCTION public.feature_enabled_for(text), public.seed_hidden_in_discovery(), public.declutter_my_block_partners(), public.require_feature(text) TO anon, authenticated;
  CREATE TABLE public.declutter_pin_secret (id int PRIMARY KEY, salt text); INSERT INTO public.declutter_pin_secret VALUES (1, 'pepper');
  REVOKE ALL ON public.declutter_pin_secret FROM PUBLIC, anon, authenticated;
  CREATE TABLE public.declutter_items (
    id uuid PRIMARY KEY, seller_id uuid, status text NOT NULL, title text, description text, category text,
    condition_stars int DEFAULT 4, delivery_size text DEFAULT 'small', price_cents int DEFAULT 1000, current_price_cents int DEFAULT 1000,
    area_label text, area_lat numeric(5,2), area_lng numeric(6,2), created_at timestamptz DEFAULT now(), live_at timestamptz,
    porch_ok boolean DEFAULT true, accepts_offers boolean DEFAULT true, accepts_trades boolean DEFAULT false, bumped_until timestamptz,
    drops_stopped boolean DEFAULT false, handovers text[], sale_mode text, last_price_drop_on date, drop_pct int,
    seller_hidden boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false, pickup_address text, paused_at timestamptz
  );
  CREATE TABLE public.declutter_item_photos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid REFERENCES public.declutter_items(id),
    storage_path text, position int, created_at timestamptz DEFAULT now()
  );
  ALTER TABLE public.declutter_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.declutter_item_photos ENABLE ROW LEVEL SECURITY;
  -- Prod's later anon grants (trades 20261108195151, bump 20261212044505), as on prod 12-13.
  GRANT SELECT (accepts_trades, bumped_until) ON public.declutter_items TO anon;
  GRANT SELECT ON public.declutter_items, public.declutter_item_photos TO authenticated;
  -- The member policy: prod's qual (pg_policies 12-13), the paid-buyer branch left out (no carts here).
  CREATE POLICY "declutter items: seller or switched-on members read live" ON public.declutter_items FOR SELECT TO authenticated
    USING (seller_id = (SELECT auth.uid()) OR (status IN ('live','reserved') AND (SELECT public.feature_enabled_for('declutter'))
      AND NOT seller_hidden AND (NOT is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
      AND NOT (seller_id = ANY (COALESCE((SELECT public.declutter_my_block_partners()), '{}'::uuid[])))));
  CREATE POLICY "declutter photos: readable with their item" ON public.declutter_item_photos FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = declutter_item_photos.item_id));
  SET check_function_bodies = on;
`);
await db.exec(mig("_declutter_guest_read.sql"));
for (const fn of ["declutter_search_stem", "declutter_search_matches", "declutter_miles", "declutter_buyer_fee_cents", "declutter_buyer_total_cents"]) {
  await db.exec(newestFn(fn));
  await db.exec(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`); // prod's acl before this migration
}
await db.exec(newestFn("declutter_map_pins"));
await db.exec(`REVOKE ALL ON FUNCTION public.declutter_map_pins() FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.declutter_map_pins() TO authenticated;`);
if (!BEFORE) for (let i = 0; i < 3; i++) await db.exec(THIS); // replay-safe
console.log(BEFORE ? "BEFORE: the reads the app made" : "applied 3x");
await db.exec("INSERT INTO public.feature_switches VALUES ('declutter', 'everyone')");

// 620 live listings far away (Shreveport), newest first 1..620 by live_at; then the old couch 2 miles from the buyer
// (Lafayette), listed before all of them; then listings each filter or rule must handle.
const HERE = { lat: 30.22, lng: -92.02 };
const rows = [];
const add = (n, o) => rows.push({ n, status: "live", title: `thing ${n}`, cat: "home", cents: 1000, lat: 32.5, lng: -93.75, live: `2026-12-01T00:00:00Z`, ...o });
for (let n = 1; n <= 620; n++) add(n, { live: new Date(Date.UTC(2026, 11, 1) + n * 60000).toISOString() });
add(1001, { title: "Old leather couch", cat: "furniture", lat: 30.24, lng: -92.03, live: "2026-10-01T00:00:00Z", cents: 5000 });
add(1002, { title: "Hidden seller lamp", hidden: true, lat: 30.22, lng: -92.02 });
add(1003, { title: "Test data lamp", seed: true, lat: 30.22, lng: -92.02 });
add(1004, { title: "Paused lamp", status: "paused", lat: 30.22, lng: -92.02 });
add(1005, { title: "Draft lamp", status: "draft", lat: 30.22, lng: -92.02 });
add(1006, { title: "Sold lamp", status: "sold", lat: 30.22, lng: -92.02 });
add(1007, { title: "My own lamp", seller: ME, lat: 30.22, lng: -92.02 });
add(1008, { title: "Blocked seller lamp", seller: BLOCKED, lat: 30.22, lng: -92.02 });
add(1009, { title: "Free crib", cat: "kids", cents: 0, lat: 30.9, lng: -92.02, stars: 3 });
add(1010, { title: "Trade guitar", cat: "music", trades: true, lat: 30.9, lng: -92.02, cents: 20000, stars: 5 });
add(1011, { title: "On hold chair", status: "reserved", lat: 30.221, lng: -92.021 });
add(1012, { title: "Bumped mirror", bumped: "2099-01-01T00:00:00Z", lat: 32.5, lng: -93.75, live: "2026-09-01T00:00:00Z", cents: 100 });
add(1013, { title: "Expired bump vase", bumped: "2020-01-01T00:00:00Z", lat: 32.5, lng: -93.75, live: "2026-09-02T00:00:00Z" });
add(1014, { title: "Ten dollar rug", cents: 1000 }); // the buyer sees $11.20 (5% + 70c)
for (const r of rows) {
  await db.query(
    `INSERT INTO public.declutter_items (id, seller_id, status, title, description, category, current_price_cents, price_cents, area_lat, area_lng, live_at,
       seller_hidden, is_seed, accepts_trades, bumped_until, condition_stars, pickup_address)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12,$13,$14,$15,'1 Secret St')`,
    [I(r.n), r.seller ?? S(r.n), r.status, r.title, `about ${r.title}`, r.cat, r.cents, r.lat, r.lng, r.live, !!r.hidden, !!r.seed, !!r.trades, r.bumped ?? null, r.stars ?? 4],
  );
}
await db.query(`INSERT INTO public.declutter_item_photos (item_id, storage_path, position) VALUES ($1, 'couch-second.jpg', 1), ($1, 'couch-cover.jpg', 0)`, [I(1001)]);
await db.query(`INSERT INTO public.blocks VALUES ($1)`, [BLOCKED]);

const as = async (role, uid, sql, args = []) => {
  await db.query("UPDATE public.whoami SET uid = NULL"); await db.query("DELETE FROM public.whoami");
  if (uid) await db.query("INSERT INTO public.whoami VALUES ($1)", [uid]);
  await db.exec(`SET ROLE ${role}`);
  try { return (await db.query(sql, args)).rows; } catch (e) { return { error: String(e.message ?? e) }; } finally { await db.exec("RESET ROLE"); }
};
const browse = async (role, uid, args) => {
  const keys = Object.keys(args);
  const sql = `SELECT public.declutter_browse(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) AS a`;
  const r = await as(role, uid, sql, keys.map((k) => args[k]));
  return r.error ? r : r[0].a;
};
const OLD = I(1001);

if (BEFORE) {
  // What the app did: fetchLiveItems (REST, newest 500), then search / nearest-first / map in the browser.
  const list = await as("anon", null, `SELECT id, title FROM public.declutter_items WHERE status IN ('live','reserved') ORDER BY live_at DESC LIMIT 500`);
  check(list.some((r) => r.id === OLD), "guest: the old couch 2 miles away is in Browse's list (search 'couch' can find it)");
  const pins = await as("authenticated", ME, `SELECT item_id FROM public.declutter_map_pins()`);
  check(!pins.error && pins.some((r) => r.item_id === OLD), "member: the old couch has a map pin");
  const all = await as("authenticated", ME, `SELECT count(*)::int n FROM public.declutter_items WHERE status IN ('live','reserved') AND seller_id <> '${ME}'`);
  check(list.length === all[0].n - 1 /* the blocked seller's */, `the list holds every listing (${list.length} of ${all[0].n - 1})`);
  console.log(failures ? `\n${failures} FAILED (expected before the fix)` : "\nall passed");
  process.exit(failures ? 1 : 0);
}

// --- acl
const acl = async (sig) => (await db.query(`SELECT proacl::text a FROM pg_proc WHERE oid = '${sig}'::regprocedure`)).rows[0].a;
const browseAcl = await acl("public.declutter_browse(text,text,integer,integer,integer[],boolean,boolean,double precision,double precision,double precision,text,integer,integer,boolean,boolean)");
check(/anon=X/.test(browseAcl) && /authenticated=X/.test(browseAcl) && !/(^|[{,])=X/.test(browseAcl), `declutter_browse: anon + authenticated, not PUBLIC (${browseAcl})`);
const pinsAcl = await acl("public.declutter_browse_pins(uuid[])");
check(!/anon=/.test(pinsAcl) && /authenticated=X/.test(pinsAcl) && !/(^|[{,])=X/.test(pinsAcl), `declutter_browse_pins(uuid[]): authenticated only (${pinsAcl})`);
const secdef = (await db.query(`SELECT prosecdef FROM pg_proc WHERE proname = 'declutter_browse'`)).rows[0].prosecdef;
check(secdef === false, "declutter_browse is SECURITY INVOKER: the row policies decide");

// --- Guest: every listing reachable, the old couch found by search and nearest-first.
{
  const first = await browse("anon", null, { p_sort: "newest", p_limit: 250, p_with_photos: false });
  check(!first.error, `anon can call it${first.error ? ` (${first.error})` : ""}`);
  const expected = 620 + 1 + 1 /* own lamp: a guest has no "own" */ + 1 /* blocked: guests have no blocks */ + 6; // 1001,1007..1014
  check(first.total === expected, `guest total counts every readable listing, past 500 (${first.total}, expected ${expected})`);
  check(first.items?.length === 250 && first.more === true, "one page is 250 rows, with more to come");
  const seen = new Set();
  let dup = false;
  for (let off = 0; off < first.total; off += 250) {
    const p = await browse("anon", null, { p_sort: "newest", p_limit: 250, p_offset: off, p_with_photos: false });
    for (const it of p.items) { if (seen.has(it.id)) dup = true; seen.add(it.id); }
  }
  check(seen.size === first.total && !dup, `pages are disjoint and together hold every listing (${seen.size})`);
  check(seen.has(OLD), "the old couch (older than the newest 500) is reachable");
  const leaked = JSON.stringify([...seen]);
  check(![1002, 1003, 1004, 1005, 1006].some((n) => leaked.includes(I(n))), "hidden, test, paused, draft and sold listings never come back");
  const keys = new Set(first.items.flatMap((it) => Object.keys(it)));
  check(!["pickup_address", "is_seed", "seller_hidden", "paused_at"].some((k) => keys.has(k)) && !JSON.stringify(first).includes("Secret St"), "no private column in the answer");
  const s = await browse("anon", null, { p_query: "couches", p_with_photos: true });
  check(s.total === 1 && s.items[0].id === OLD, `search 'couches' finds the old couch on the server (${s.total})`);
  check(s.photos?.length === 1 && s.photos[0].storage_path === "couch-cover.jpg", "its cover photo (lowest position) comes with it");
  const near = await browse("anon", null, { p_lat: HERE.lat, p_lng: HERE.lng, p_sort: "closest", p_limit: 5 });
  check((near.items ?? []).slice(0, 5).some((i) => i.id === OLD), "nearest-first puts the old couch in the first 5 (after the bump and the 0-mile lamps)");
  const radius = await browse("anon", null, { p_lat: HERE.lat, p_lng: HERE.lng, p_max_miles: 5 });
  const radiusIds = (radius.items ?? []).map((i) => i.id);
  check(radiusIds.includes(OLD) && !radiusIds.includes(I(1)) && !radiusIds.includes(I(1009)), `within 5 miles: the couch in, Shreveport and 48 mi out (${radius.total})`);
  check(radius.items.every((i) => typeof i.miles === "number" && i.miles <= 5), "each row carries its miles");
  const bumpFirst = await browse("anon", null, { p_lat: HERE.lat, p_lng: HERE.lng, p_sort: "closest", p_limit: 3 });
  check(bumpFirst.items?.[0]?.id === I(1012), "a running bump is first even when far");
  const lastPage = await browse("anon", null, { p_lat: HERE.lat, p_lng: HERE.lng, p_sort: "closest", p_offset: expected - 1, p_limit: 1 });
  check(lastPage.items?.[0]?.id === I(1011), "an item on hold is last, even when nearest");
  const exp = await browse("anon", null, { p_sort: "newest", p_query: "vase" });
  check(exp.items?.[0]?.id === I(1013), "an expired bump is just a listing");
  // Price: what the buyer sees ($10 + 5% + 70c = $11.20), and either box order.
  const p1 = await browse("anon", null, { p_query: "rug", p_min_cents: 1100 });
  const p2 = await browse("anon", null, { p_query: "rug", p_max_cents: 1100 });
  const p3 = await browse("anon", null, { p_query: "rug", p_min_cents: 1300, p_max_cents: 1200 });
  check(p1.total === 1 && p2.total === 0 && p3.total === 0, `price compares the buyer's total ($11.20): min 11 in, max 11 out, 12..13 out (${p1.total}/${p2.total}/${p3.total})`);
  const p4 = await browse("anon", null, { p_query: "rug", p_min_cents: 1150, p_max_cents: 1100 });
  check(p4.total === 1, "a min above the max is read as the range meant");
  const free = await browse("anon", null, { p_free_only: true });
  check(free.total === 1 && free.items[0].id === I(1009), "Free only");
  const trades = await browse("anon", null, { p_trades_only: true });
  check(trades.total === 1 && trades.items[0].id === I(1010), "Open to trades only");
  const cat = await browse("anon", null, { p_category: "furniture" });
  check(cat.total === 1 && cat.items[0].id === OLD, "category");
  const cond = await browse("anon", null, { p_conditions: [3, 5] });
  check(cond.total === 2, `conditions (${cond.total})`);
  const lo = await browse("anon", null, { p_sort: "price_low", p_limit: 2 });
  const hi = await browse("anon", null, { p_sort: "price_high", p_limit: 2 });
  check(lo.items?.[1]?.current_price_cents === 0 && hi.items?.[1]?.current_price_cents === 20000, "price sorts (after the bump)");
  const long = await browse("anon", null, { p_query: `couch${" ".repeat(200)}zzzunmatched` });
  check(long.total === 1 && long.items[0].id === OLD, `search reads at most 100 characters (${long.total})`);
  const big = await browse("anon", null, { p_limit: 100000 });
  check(big.items?.length === 250, `a page is never more than 250 rows (${big.items?.length})`);
  const all = await as("anon", null, "SELECT public.declutter_browse() AS a");
  check(!all.error && all[0].a.items.length === 48, "defaults: 48 rows");
}

// --- Member: own left out (or counted), blocked seller out, seeds per setting.
{
  const m = await browse("authenticated", ME, { p_sort: "newest", p_limit: 250 });
  const ids = new Set();
  for (let off = 0; off < m.total; off += 250) for (const it of (await browse("authenticated", ME, { p_sort: "newest", p_limit: 250, p_offset: off })).items) ids.add(it.id);
  check(!ids.has(I(1007)) && !ids.has(I(1008)) && ids.has(OLD), "member: own and blocked left out, the old couch in");
  const withOwn = await browse("authenticated", ME, { p_query: "own lamp", p_exclude_own: false });
  check(withOwn.total === 1 && withOwn.items[0].id === I(1007), "p_exclude_own false: their own listing comes back (Browse's own-count note)");
  const paused = await browse("authenticated", S(1004), { p_query: "paused", p_exclude_own: false });
  check(paused.total === 0, "a seller's own paused listing never comes back");
  await db.exec("UPDATE public.seed_setting SET hidden = false");
  const seeds = await browse("authenticated", ME, { p_query: "test data" });
  check(seeds.total === 1, "a member who sees seeds (seed setting off) sees test data, as the table read does");
  await db.exec("UPDATE public.seed_setting SET hidden = true");
  const noSeeds = await browse("authenticated", ME, { p_query: "test data" });
  check(noSeeds.total === 0, "seeds hidden: none");
}

// --- The map: pins for exactly the ids asked, any age.
{
  const pins = await as("authenticated", ME, `SELECT item_id, pin_lat, pin_lng FROM public.declutter_browse_pins($1::uuid[])`, [[OLD, I(1), I(1002), I(1003), I(1007), I(1008), I(1004)]]);
  const got = new Set((pins.error ? [] : pins).map((r) => r.item_id));
  check(!pins.error && got.has(OLD) && got.has(I(1)) && got.size === 2, `pins for the asked ids only, the old couch included; hidden, test, own, blocked, paused none (${pins.error ?? [...got].length})`);
  const p = pins.error ? null : pins.find((r) => r.item_id === OLD);
  check(!!p && Math.abs(Number(p.pin_lat) - 30.24) < 0.01 && !(Number(p.pin_lat) === 30.24 && Number(p.pin_lng) === -92.03), "the pin is the area point moved, never the point itself");
  const many = await as("authenticated", ME, `SELECT count(*)::int n FROM public.declutter_browse_pins((SELECT array_agg(id) FROM public.declutter_items))`);
  check(!many.error && many[0].n > 500, `no 500 cap (${many.error ?? many[0].n})`);
  const guest = await as("anon", null, `SELECT * FROM public.declutter_browse_pins($1::uuid[])`, [[OLD]]);
  check(!!guest.error, "a guest cannot read pins");
  const empty = await as("authenticated", ME, `SELECT * FROM public.declutter_browse_pins('{}'::uuid[])`);
  check(!empty.error && empty.length === 0, "no ids, no pins");
}

// --- Declutter not open to guests: a guest reads nothing (the row policy decides).
await db.exec("UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'declutter'");
{
  const g = await browse("anon", null, {});
  check(!g.error && g.total === 0 && g.items.length === 0, "switch not open to everyone: a guest gets nothing");
  const m = await browse("authenticated", ME, {});
  check(!m.error && m.total === 0, "and an ordinary member with the switch off gets nothing");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);

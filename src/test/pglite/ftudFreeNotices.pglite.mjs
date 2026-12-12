#!/usr/bin/env node
/**
 * PGlite proof for 20261212100000_ftud_free_notices_no_strike_cap_porch.sql (FTUD-180, FTUD-183, FTUD-184):
 *  - 180: an ask that ends because the giver picked nobody tells the asker "Nobody was picked in time" and "No strike".
 *  - 183: "now free" alerts sent earlier in the day don't use up a watcher's 5 price notices; 5 real drops still do.
 *  - 184: the auto-free seller notice says people can ask and she picks, and names porch pickup only when it was
 *         turned on by this run.
 *
 *   node src/test/pglite/ftudFreeNotices.pglite.mjs                     # GREEN (new migration, applied 3 times)
 *   NEW_MIGRATION=skip node src/test/pglite/ftudFreeNotices.pglite.mjs  # RED: the previous definitions
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const MIG = "20261212100000_ftud_free_notices_no_strike_cap_porch.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the PREVIOUS definitions (expect FAILs)");

/** One function's CREATE ... $fn$; from a migration file. */
function fnFrom(file, fn) {
  const s = readFileSync(dir + file, "utf8");
  const i = s.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}`);
  const j = s.indexOf("$fn$;", i) + 5;
  if (i < 0 || j < 5) throw new Error(`${fn} not in ${file}`);
  return s.slice(i, j);
}

const S = "11111111-1111-1111-1111-111111111111"; // seller / giver
const A = "22222222-2222-2222-2222-222222222222"; // asker
const W = "33333333-3333-3333-3333-333333333333"; // watcher
const W2 = "44444444-4444-4444-4444-444444444444"; // watcher at the real cap
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.declutter_items (id uuid primary key, title text, seller_id uuid, is_seed boolean default false,
  status text default 'live', price_cents int default 1000, current_price_cents int default 1000, seller_hidden boolean default false,
  handovers text[], porch_ok boolean default false, live_at timestamptz, submitted_at timestamptz, created_at timestamptz default now(),
  paused_seconds int default 0, updated_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid primary key, auto_free_days int, floor_price_cents int, drop_stop_cents int,
  auto_free_day12 boolean default false, updated_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, status text,
  close_reason text, closed_at timestamptz, updated_at timestamptz);
CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
CREATE TABLE public.declutter_free_requests (id uuid primary key default gen_random_uuid(), requester_id uuid, seller_id uuid,
  item_id uuid, status text default 'open', pickup_at timestamptz, created_at timestamptz default now(), closed_at timestamptz,
  giver_reminded_at timestamptz);
CREATE TABLE public.declutter_watchlist (user_id uuid, item_id uuid);
CREATE TABLE public.profiles (user_id uuid, is_seed boolean default false);
CREATE TABLE public.declutter_price_alerts (item_id uuid, user_id uuid, price_cents int, sent_at timestamptz default now());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
CREATE TABLE public.told (user_id uuid, title text, message text);
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, o uuid) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.told VALUES (u, ti, m) $$;
CREATE FUNCTION public.declutter_notify_strict(u uuid, ty text, ti text, m text, l text, o uuid) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.told VALUES (u, ti, m) $$;
CREATE FUNCTION public.declutter_notify_rollup(u uuid, ty text, ti text, m text, l text, rt text, rf text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.told VALUES (u, ti, m) $$;
CREATE FUNCTION public.needs_you_reminder_quiet(t timestamptz) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE 'defect %', c; END $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_price_text(c int) RETURNS text LANGUAGE sql AS $$ SELECT '$' || (c / 100)::text $$;
CREATE FUNCTION public.declutter_buyer_fee_cents(c int) RETURNS int LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_haul_away_opted_in(i uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
if (skip) {
  await db.exec(fnFrom("20261108202546_declutter_notices_email_and_honest_sold.sql", "sweep_declutter_free_asks"));
  await db.exec(fnFrom("20261211210250_q5_32_free_alert_and_reopen.sql", "declutter_price_drop_alert"));
  await db.exec(fnFrom("20261211003000_declutter_away_back_notice_and_paused_clock.sql", "declutter_auto_free_due"));
} else {
  const sql = readFileSync(dir + MIG, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}
await db.exec(`CREATE TRIGGER trg_declutter_items_price_drop_alert AFTER UPDATE OF current_price_cents ON public.declutter_items
  FOR EACH ROW EXECUTE FUNCTION public.declutter_price_drop_alert();`);

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
let n = 0;
const id = () => `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
const told = async (u) => (await db.query(`SELECT title, message FROM told WHERE user_id = $1 ORDER BY title`, [u])).rows;

// 180
const lamp = id();
await db.query(`INSERT INTO declutter_items (id, title, seller_id, price_cents, current_price_cents, handovers) VALUES ($1, 'Lamp', $2, 0, 0, '{porch}')`, [lamp, S]);
await db.query(`INSERT INTO declutter_free_requests (requester_id, seller_id, item_id, pickup_at) VALUES ($1, $2, $3, now() - interval '5 minutes')`, [A, S, lamp]);
await db.query(`SELECT public.sweep_declutter_free_asks(now())`);
const asker = await told(A);
check("180: the asker hears 'Nobody was picked in time'", asker.length === 1 && asker[0].title === "Nobody was picked in time", asker);
check("180: and that it is no strike", asker.length === 1 && /No strike\./.test(asker[0].message) && asker[0].message.includes('"Lamp"'), asker);

// 183
const chair = id();
await db.query(`INSERT INTO declutter_items (id, title, seller_id, handovers) VALUES ($1, 'Chair', $2, '{porch}')`, [chair, S]);
await db.query(`INSERT INTO declutter_watchlist VALUES ($1, $2), ($3, $2)`, [W, chair, W2]);
for (let k = 0; k < 5; k++) {
  await db.query(`INSERT INTO declutter_price_alerts (item_id, user_id, price_cents) VALUES ($1, $2, 0)`, [id(), W]); // five "now free" today
  await db.query(`INSERT INTO declutter_price_alerts (item_id, user_id, price_cents) VALUES ($1, $2, 500)`, [id(), W2]); // five real drops today
}
await db.query(`UPDATE declutter_items SET current_price_cents = 800 WHERE id = $1`, [chair]);
const wN = (await db.query(`SELECT count(*)::int AS c FROM notifications WHERE user_id = $1 AND title = 'Price dropped'`, [W])).rows[0].c;
const w2N = (await db.query(`SELECT count(*)::int AS c FROM notifications WHERE user_id = $1 AND title = 'Price dropped'`, [W2])).rows[0].c;
check("183: five 'now free' alerts don't use up the watcher's 5 a day", wN === 1, wN);
check("183: five real price drops still do (the cap holds)", w2N === 0, w2N);

// 184
const desk = id(); const rug = id();
const S2 = "55555555-5555-5555-5555-555555555555";
await db.query(`INSERT INTO declutter_items (id, title, seller_id, handovers, live_at) VALUES ($1, 'Desk', $2, '{meetup}', now() - interval '3 days'),
  ($3, 'Rug', $4, '{porch,meetup}', now() - interval '3 days')`, [desk, S, rug, S2]);
await db.query(`INSERT INTO declutter_item_private (item_id, auto_free_days) VALUES ($1, 1), ($2, 1)`, [desk, rug]);
await db.query(`DELETE FROM told`);
await db.query(`SELECT public.declutter_auto_free_due()`);
const deskN = (await told(S)).find((r) => r.title === "Your item is now free");
const rugN = (await told(S2)).find((r) => r.title === "Your item is now free");
check("184: the notice says people can ask and she picks", !!deskN && /People can ask for it now, and you pick who gets it\./.test(deskN.message), deskN);
check("184: porch pickup turned on is said", !!deskN && /We turned on porch pickup for it/.test(deskN.message), deskN);
check("184: no porch line when porch was already on", !!rugN && !/porch/i.test(rugN.message) && /People can ask/.test(rugN.message), rugN);
const deskRow = (await db.query(`SELECT handovers, current_price_cents FROM declutter_items WHERE id = $1`, [desk])).rows[0];
check("184: the item is free with porch added (unchanged behaviour)", deskRow.current_price_cents === 0 && deskRow.handovers.includes("porch"), deskRow);

console.log(fails ? `${fails} FAIL` : "ALL PASS");
process.exit(fails ? 1 : 0);

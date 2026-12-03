#!/usr/bin/env node
/**
 * PGlite proof for 20261203231450_declutter_price_drop_buyer_price (DEC-043, Declutter deep audit 12-03): a saver's
 * "Price dropped" notice and email name the buyer's one price, fee included (owner 11-27, BuyerPrice.tsx), the figure
 * the item page shows them, never the bare item price.
 *
 *   node src/test/pglite/declutterPriceDropBuyerPrice.pglite.mjs                  # after (3x replay)
 *   MUTANT=bare node src/test/pglite/declutterPriceDropBuyerPrice.pglite.mjs      # the old bare-price line: must FAIL
 *   BEFORE=1 node src/test/pglite/declutterPriceDropBuyerPrice.pglite.mjs         # without this migration: must FAIL
 *
 * World: the tables the trigger reads (as in declutterPriceDropAlerts.pglite.mjs), then the real migrations in order:
 * declutter_buyer_fee_cents (20261015023613, its CREATE statement only), the trigger and ledger (20261027204745),
 * declutter_price_text and the restated alert (20261028171944, its two statements), then this file 3x.
 * Stubbed, and said so: are_users_blocked (a table), net.http_post (records the email), vault.decrypted_secrets.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261203231450_declutter_price_drop_buyer_price.sql";
const MUTANT = process.env.MUTANT ?? "";
const BEFORE = process.env.BEFORE === "1";

/** One CREATE [OR REPLACE] FUNCTION statement (any dollar tag) through its first REVOKE line. */
function stmt(file, name) {
  const src = readFileSync(MIG_DIR + file, "utf8");
  const at = src.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const end = src.indexOf("\nREVOKE", at);
  return src.slice(at, end) + "\n";
}

const MUTANTS = {
  bare: ["public.declutter_buyer_price_text(NEW.current_price_cents)) END;", "public.declutter_price_text(NEW.current_price_cents)) END;"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const I = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), W1 = U(2);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  grant usage on schema public to anon, authenticated, service_role;
  create table public.profiles (user_id uuid primary key, is_seed boolean default false);
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, status text not null default 'live', title text not null,
    price_cents integer not null, current_price_cents integer not null, is_seed boolean not null default false, sale_mode text not null default 'offers',
    live_at timestamptz default now() - interval '2 days', last_price_drop_on date, price_dropped_at timestamptz, updated_at timestamptz default now(),
    seller_hidden boolean not null default false);
  create table public.defects (fn text, ref text, err text, ctx jsonb);
  create function public.log_cron_defect(p_fn text, p_ref text, p_err text, p_context jsonb default '{}'::jsonb) returns void language sql as
    $f$ insert into public.defects values (p_fn, p_ref, p_err, p_context) $f$;
  create table public.declutter_item_private (item_id uuid primary key, floor_price_cents integer not null, drop_stop_cents integer);
  create table public.declutter_watchlist (user_id uuid, item_id uuid, created_at timestamptz default now(), primary key (user_id, item_id));
  create table public.notifications (id uuid primary key default gen_random_uuid(), n bigint generated always as identity, user_id uuid, type text, title text, message text, link text);
  create table public.blocks (a uuid, b uuid);
  create function public.are_users_blocked(p1 uuid, p2 uuid) returns boolean language sql stable as
    $f$ select exists (select 1 from public.blocks where (a = p1 and b = p2) or (a = p2 and b = p1)) $f$;
  create schema net; create table net.calls (body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $f$ insert into net.calls values (body) returning 1::bigint $f$;
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  insert into vault.decrypted_secrets values ('supabase_url', 'https://x.test'), ('service_role_key', 'k');
`);
await db.exec(stmt("20261015023613_declutter_buyer_fee_f1.sql", "declutter_buyer_fee_cents"));
await db.exec(readFileSync(MIG_DIR + "20261027204745_declutter_price_drop_alerts.sql", "utf8"));
await db.exec(stmt("20261028171944_declutter_notice_copy.sql", "declutter_price_text"));
await db.exec(stmt("20261028171944_declutter_notice_copy.sql", "declutter_price_drop_alert"));
if (!BEFORE) for (let i = 0; i < 3; i++) await db.exec(mig); // replay-safe: applied three times

await db.exec(`insert into auth.users values ('${SELLER}'), ('${W1}');
  insert into public.profiles values ('${SELLER}', false), ('${W1}', false);`);

// The app's rule (src/lib/declutter/money.ts buyNowTotalCents = checkoutAmounts: price + round(5%) + 70c, pinned to
// buyNowTotalCents by src/test/declutterBuyNowShowsTotal.test.ts) and BuyerPrice.tsx's format (always two decimals).
const appLabel = (p) => `$${((p + Math.round(p * 0.05) + 70) / 100).toFixed(2)}`;
if (!BEFORE) {
  const rows = (await db.query(`select p, public.declutter_buyer_price_text(p) as t from generate_series(1, 200000) p`)).rows;
  const off = rows.filter((r) => r.t !== appLabel(r.p));
  check(rows.length === 200000 && off.length === 0, `[parity] every price from 1c to $2,000 reads as the app's buyer price (${off.length} differ${off[0] ? `, e.g. ${off[0].p}: ${off[0].t} vs ${appLabel(off[0].p)}` : ""})`);
} else {
  check(false, "[parity] declutter_buyer_price_text exists (BEFORE: it does not)");
}

async function item(n, title, price) {
  await db.query(`insert into public.declutter_items (id, seller_id, title, price_cents, current_price_cents) values ($1, $2, $3, $4, $4)`, [I(n), SELLER, title, price]);
  await db.query(`insert into public.declutter_item_private values ($1, 100, null)`, [I(n)]);
  await db.query(`insert into public.declutter_watchlist (user_id, item_id) values ($1, $2)`, [W1, I(n)]);
}
const notes = async () => (await db.query(`select title, message, link from public.notifications where user_id = $1 order by n`, [W1])).rows;

// The audit's example: a $25 lamp drops to $23; the item page then shows buyers $24.85.
await item(1, "Lamp", 2500);
await db.query(`update public.declutter_items set current_price_cents = 2300 where id = $1`, [I(1)]);
const n1 = await notes();
check(n1.length === 1 && n1[0].message === '"Lamp" dropped to $24.85.' && n1[0].title === "Price dropped",
  `[notice] the saver reads the buyer's price, $23 -> $24.85 (${JSON.stringify(n1[0] ?? null)})`);
const mails = (await db.query(`select body from net.calls`)).rows.map((r) => r.body);
check(mails.length === 1 && mails[0].message === '"Lamp" dropped to $24.85.', `[email] the email says the same ($24.85) (${JSON.stringify(mails[0]?.message ?? null)})`);

// A whole-dollar buyer total keeps its cents, as BuyerPrice.tsx shows it ($26 -> $28.00).
await item(2, "Chair", 3000);
await db.query(`update public.declutter_items set current_price_cents = 2600 where id = $1`, [I(2)]);
check((await notes()).at(-1)?.message === '"Chair" dropped to $28.00.', `[notice] a whole-dollar total reads like the page ($28.00): ${JSON.stringify((await notes()).at(-1)?.message)}`);

// Free still says free (no fee on a $0 line).
await item(3, "Rug", 1000);
await db.query(`update public.declutter_items set current_price_cents = 0 where id = $1`, [I(3)]);
check((await notes()).at(-1)?.message === '"Rug" is now free.', "[free] becoming Free still says it is now free");

if (!BEFORE) {
  const acl = (await db.query(`select coalesce(proacl::text, '') as a from pg_proc where proname = 'declutter_buyer_price_text'`)).rows[0].a;
  check(!/(^|[{,])=|anon=|authenticated=/.test(acl), `[grants] the helper is internal (${acl})`);
}

console.log(failures === 0 ? `\nALL PASS${MUTANT ? ` (MUTANT=${MUTANT}: expected FAIL)` : " (3x replay)"}` : `\n${failures} FAIL${MUTANT ? ` (MUTANT=${MUTANT})` : ""}${BEFORE ? " (BEFORE: expected FAIL)" : ""}`);
process.exit(failures === 0 ? 0 : 1);

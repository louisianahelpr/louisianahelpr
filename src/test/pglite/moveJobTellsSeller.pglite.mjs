#!/usr/bin/env node
/**
 * PGlite proof for 20261215092000_dec520_move_job_tells_seller (DEC-520): linking a "Move it to my place" job (category
 * 'moving') to a Declutter order tells the seller once, naming the item and never an address or code; other Add a
 * Helpr jobs tell nobody; a failing notice never stops the link.
 *
 *   node src/test/pglite/moveJobTellsSeller.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/moveJobTellsSeller.pglite.mjs    # before: must FAIL
 *   MUTANT=<name> node src/test/pglite/moveJobTellsSeller.pglite.mjs         # a planted defect: must FAIL
 *
 * World: the tables declutter_link_setup_job reads, with the columns it uses; the REAL declutter_link_setup_job
 * (newest before, then this migration's), declutter_order_items_named and declutter_notice_ref. Stubbed, and said
 * so: require_feature (yes), is_caller_banned (no), declutter_seller_out (no), declutter_notify (an insert).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261215092000_dec520_move_job_tells_seller.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";

function newest(name, before) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  throw new Error(`${name}: no definition before ${before}`);
}

const MUTANTS = {
  // Every Add a Helpr job tells the seller.
  category: ["  IF v_new = 1 AND v_category = 'moving' THEN", "  IF v_new = 1 THEN"],
  // A re-link (retry) tells the seller again.
  once: ["  IF v_new = 1 AND v_category = 'moving' THEN", "  IF v_category = 'moving' THEN"],
  // A failing notice stops the link.
  swallow: ["    EXCEPTION WHEN OTHERS THEN\n      RAISE WARNING 'declutter_link_setup_job: seller notice for order % not sent: %', p_order_id, SQLERRM;\n    END;", "    END;"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const BUYER = "11111111-0000-0000-0000-000000000001", SELLER = "11111111-0000-0000-0000-000000000002";
const ORDER = "bbbbbbbb-0000-0000-0000-000000000001", ORDER2 = "bbbbbbbb-0000-0000-0000-000000000002";
const MOVE = "dddddddd-0000-0000-0000-000000000001", ASSEMBLE = "dddddddd-0000-0000-0000-000000000002", MOVE2 = "dddddddd-0000-0000-0000-000000000003";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.jobs (id uuid primary key, customer_id uuid, status text, payment_status text, category text, created_at timestamptz default now());
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text, paid_at timestamptz, handed_over_at timestamptz);
  create table public.declutter_items (id uuid primary key, title text);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), order_id uuid, item_id uuid, created_at timestamptz default now());
  create table public.declutter_order_jobs (job_id uuid primary key, order_id uuid, purpose text, created_at timestamptz default now());
  create table public.notifications (id bigint generated always as identity, user_id uuid, type text, title text, message text, link text, declutter_ref uuid);
  create function public.require_feature(k text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.declutter_seller_out(u uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language plpgsql as $f$
  begin
    insert into public.notifications (user_id, type, title, message, link, declutter_ref)
    values (p_user, p_type, p_title, p_message, p_link, nullif(current_setting('declutter.notice_ref', true), '')::uuid);
    perform set_config('declutter.notice_ref', '', true);
  end $f$;
`);
for (const fn of ["declutter_order_items_named", "declutter_notice_ref"]) await db.exec(newest(fn, THIS));
await db.exec(newest("declutter_link_setup_job", THIS));
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(mig);

await db.exec(`
  insert into auth.users values ('${BUYER}'), ('${SELLER}');
  insert into public.declutter_orders values ('${ORDER}', '${BUYER}', '${SELLER}', 'paid', now(), null), ('${ORDER2}', '${BUYER}', '${SELLER}', 'paid', now(), null);
  insert into public.declutter_items values ('eeeeeeee-0000-0000-0000-000000000001', 'Oak dresser');
  insert into public.declutter_cart_items (order_id, item_id) values ('${ORDER}', 'eeeeeeee-0000-0000-0000-000000000001'), ('${ORDER2}', 'eeeeeeee-0000-0000-0000-000000000001');
  insert into public.jobs (id, customer_id, status, payment_status, category) values
    ('${MOVE}', '${BUYER}', 'open', 'unpaid', 'moving'), ('${ASSEMBLE}', '${BUYER}', 'open', 'unpaid', 'assembly'), ('${MOVE2}', '${BUYER}', 'open', 'unpaid', 'moving');
  set request.jwt.claim.sub = '${BUYER}';
`);
const link = async (order, job) => (await db.query(`select public.declutter_link_setup_job($1, $2) as ok`, [order, job])).rows[0].ok;
const sellerNotes = async () => (await db.query(`select title, message, link, type, declutter_ref::text as ref from public.notifications where user_id = $1`, [SELLER])).rows;

check(await link(ORDER, ASSEMBLE) === true && (await sellerNotes()).length === 0, "[other] a Put it together job links and tells the seller nothing");
check(await link(ORDER, MOVE) === true, "[move] the moving job links");
let n = await sellerNotes();
check(n.length === 1 && n[0].title === "A Helpr may pick up for the buyer" && n[0].type === "declutter_pickups" && n[0].link === "/declutter?view=selling" && n[0].ref === ORDER,
  `[move] the seller is told once, about this order (${n.length}: ${n[0]?.title})`);
check(n[0]?.message === `The buyer posted a job for a Helpr to pick up "Oak dresser" and move it for them. If a Helpr comes, hand it over as usual: they'll have the buyer's pickup code.`,
  `[move] the notice names the item (${n[0]?.message})`);
check(await link(ORDER, MOVE) === true && (await sellerNotes()).length === 1, "[move] a re-link (Post a Job's retry) does not tell the seller again");
// The same job offered to another order is not moved (ON CONFLICT) and tells nobody.
check(await link(ORDER2, MOVE) === false && (await sellerNotes()).length === 1, "[move] a job already linked elsewhere is not re-linked and tells nobody");
// A failing notice never stops the link.
await db.exec(`alter table public.notifications add constraint no_more check (false) not valid`);
let ok;
try { ok = await link(ORDER2, MOVE2); } catch (e) { ok = String(e.message); }
check(ok === true, `[safety] the link is made even when the seller notice cannot be sent (${ok})`);

const tag = SKIP ? " (NEW_MIGRATION=skip: expected FAIL)" : MUTANT ? ` (MUTANT=${MUTANT}: expected FAIL)` : " (3x replay)";
console.log(failures === 0 ? `\nALL PASS${tag}` : `\n${failures} FAIL${tag}`);
process.exit(failures === 0 ? 0 : 1);

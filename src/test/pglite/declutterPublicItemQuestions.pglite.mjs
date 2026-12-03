#!/usr/bin/env node
/**
 * PGlite proof for 20261203231451_declutter_public_item_questions (DEC-044, Declutter deep audit 12-03): a guest from a
 * shared link reads an item's public questions and answers, only for an item a guest may read, never who asked.
 *
 *   node src/test/pglite/declutterPublicItemQuestions.pglite.mjs                    # after (3x replay)
 *   BEFORE=1 node src/test/pglite/declutterPublicItemQuestions.pglite.mjs           # without this migration: must FAIL
 *   MUTANT=<name> node src/test/pglite/declutterPublicItemQuestions.pglite.mjs      # a planted defect: must FAIL
 *
 * World: declutter_items / declutter_questions / feature_switches with the columns the read uses, and the two real
 * visibility helpers from their migrations (declutter_open_to_guests 20261031060656, declutter_item_link_visible
 * 20261027194426). Stubbed, and said so: seed_hidden_in_discovery() answers true (prod's setting while seeds are hidden).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261203231451_declutter_public_item_questions.sql";
const MUTANT = process.env.MUTANT ?? "";
const BEFORE = process.env.BEFORE === "1";

function stmt(file, name) {
  const src = readFileSync(MIG_DIR + file, "utf8");
  const at = src.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  if (at < 0) throw new Error(`${name} not in ${file}`);
  return src.slice(at, src.indexOf("\nREVOKE", at)) + "\n";
}

const MUTANTS = {
  visible: ["     AND public.declutter_item_link_visible(p_item_id)\n", "\n"],
  guests: ["     AND public.declutter_open_to_guests()\n", "\n"],
  removed: ["     AND q.removed_at IS NULL\n", "\n"],
  seed: ["     AND NOT i.is_seed\n", "\n"],
  grant: ["TO anon, service_role;", "TO service_role;"],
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
const SELLER = U(1), ASKER = U(2);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create table public.feature_switches (key text primary key, audience text not null);
  insert into public.feature_switches values ('declutter', 'everyone');
  create function public.seed_hidden_in_discovery() returns boolean language sql stable as $f$ select true $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, status text not null, title text not null,
    is_seed boolean not null default false, seller_hidden boolean not null default false);
  create table public.declutter_questions (id uuid primary key default gen_random_uuid(), item_id uuid not null, asker_id uuid not null,
    question text not null, answer text, answered_at timestamptz, removed_at timestamptz, created_at timestamptz not null default now());
`);
await db.exec(stmt("20261031060656_declutter_guest_read.sql", "declutter_open_to_guests"));
await db.exec(stmt("20261027194426_declutter_share_card.sql", "declutter_item_link_visible"));
if (!BEFORE) for (let i = 0; i < 3; i++) await db.exec(mig); // replay-safe: applied three times

const items = [[1, "live"], [2, "reserved"], [3, "sold"], [4, "withdrawn"], [5, "live", { hidden: true }], [6, "live", { seed: true }], [7, "live"]];
for (const [n, status, o = {}] of items) {
  await db.query(`insert into public.declutter_items (id, seller_id, status, title, is_seed, seller_hidden) values ($1, $2, $3, $4, $5, $6)`,
    [I(n), SELLER, status, `Item ${n}`, !!o.seed, !!o.hidden]);
  await db.query(`insert into public.declutter_questions (item_id, asker_id, question, answer, answered_at, created_at) values ($1, $2, 'Does it come with cushions?', 'Yes.', now(), now() - interval '2 hours')`, [I(n), ASKER]);
}
await db.query(`insert into public.declutter_questions (item_id, asker_id, question, created_at) values ($1, $2, 'Will it fit in an SUV?', now() - interval '1 hour')`, [I(1), ASKER]);
await db.query(`insert into public.declutter_questions (item_id, asker_id, question, removed_at) values ($1, $2, 'Call me at 555', now())`, [I(1), ASKER]);

async function asAnon(itemId) {
  try {
    await db.exec("set role anon");
    return (await db.query(`select * from public.declutter_public_item_questions($1)`, [itemId])).rows;
  } catch (e) {
    return { error: String(e.message ?? e) };
  } finally {
    await db.exec("reset role");
  }
}

const live = await asAnon(I(1));
check(Array.isArray(live) && live.length === 2 && live[0].answer === "Yes." && live[1].question === "Will it fit in an SUV?" && live[1].answer === null,
  `[read] a guest reads a live item's questions and answers, oldest first (${JSON.stringify(live).slice(0, 160)})`);
check(Array.isArray(live) && live.every((r) => !("asker_id" in r) && !("seller_id" in r) && !("item_id" in r)) && live.length > 0
  && Object.keys(live[0]).sort().join(",") === "answer,answered_at,created_at,id,question", "[privacy] never who asked, never the seller: only id, question, answer and times");
check(Array.isArray(live) && !live.some((r) => /555/.test(r.question)), "[removed] a removed question never shows");
const reserved = await asAnon(I(2));
check(Array.isArray(reserved) && reserved.length === 1, "[read] a reserved item's answers show too (it is still on its link)");
for (const [n, why] of [[3, "sold"], [4, "withdrawn"], [5, "hidden seller"], [6, "test item"]]) {
  const r = await asAnon(I(n));
  check(Array.isArray(r) && r.length === 0, `[refuse] a ${why} item answers nothing (${JSON.stringify(r)})`);
}
// The guests' item policy never shows a test item, even while seeds are shown in discovery (members' setting).
await db.exec(`create or replace function public.seed_hidden_in_discovery() returns boolean language sql stable as $f$ select false $f$`);
const seedShown = await asAnon(I(6));
check(Array.isArray(seedShown) && seedShown.length === 0, `[refuse] a test item answers nothing even while seeds show in discovery (${JSON.stringify(seedShown)})`);
await db.exec(`create or replace function public.seed_hidden_in_discovery() returns boolean language sql stable as $f$ select true $f$`);
await db.exec(`update public.feature_switches set audience = 'testers' where key = 'declutter'`);
const closed = await asAnon(I(7));
check(Array.isArray(closed) && closed.length === 0, "[refuse] nothing while Declutter is not open to everyone");
await db.exec(`update public.feature_switches set audience = 'everyone' where key = 'declutter'`);

const acl = BEFORE ? "" : (await db.query(`select coalesce(proacl::text, '') as a from pg_proc where proname = 'declutter_public_item_questions'`)).rows[0]?.a ?? "";
check(/anon=X/.test(acl) && !/authenticated=X/.test(acl) && !/(^|[{,])=X/.test(acl), `[grants] anon and service_role only, never PUBLIC (${acl})`);

console.log(failures === 0 ? `\nALL PASS${MUTANT ? ` (MUTANT=${MUTANT}: expected FAIL)` : " (3x replay)"}` : `\n${failures} FAIL${MUTANT ? ` (MUTANT=${MUTANT})` : ""}${BEFORE ? " (BEFORE: expected FAIL)" : ""}`);
process.exit(failures === 0 ? 0 : 1);

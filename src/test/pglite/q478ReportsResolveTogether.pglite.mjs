#!/usr/bin/env node
/**
 * PGlite proof for 20261211004101_q4_78_reports_resolve_together.sql (DEC-574, fix queue 1203 Q4-78): taking down a
 * listing or Wanted post, or removing a question, answer or review, resolves EVERY open report on the same target,
 * not only the one the admin acted from. Reports on other targets, already-closed reports and (for an answer-only
 * removal) reports on the question itself are left alone.
 *
 *   node src/test/pglite/q478ReportsResolveTogether.pglite.mjs                  # BEFORE (old bodies) then AFTER (3x)
 *   NEW_MIGRATION=skip node src/test/pglite/q478ReportsResolveTogether.pglite.mjs # RED: the old bodies
 *   MIGRATION_PATH=<planted copy> node ...                                      # RED on a planted defect
 *
 * World: a stub world. auth.uid() reads a session setting; has_role/require_feature/is_caller_banned and the notify
 * helpers are stubs; the reporter-outcome trigger is a stub that records each report's status change (so a second
 * "took action" to the same reporter would show). BEFORE is each function's newest body before this migration.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261211004101_q4_78_reports_resolve_together.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const mig = readFileSync(process.env.MIGRATION_PATH ?? MIG_DIR + THIS, "utf8");
const FNS = ["declutter_admin_take_down_item", "declutter_admin_take_down_wanted", "declutter_admin_remove_question", "declutter_admin_remove_review"];

/** The newest CREATE FUNCTION text for `name` in migrations strictly before `before` (any dollar tag). */
function newestBefore(name, before) {
  let found = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
    let m;
    while ((m = re.exec(sql))) {
      const as = /\bAS\s+(\$\w*\$)/g;
      as.lastIndex = m.index;
      const t = as.exec(sql);
      const end = sql.indexOf(t[1], t.index + t[0].length);
      found = `${sql.slice(m.index, end + t[1].length)};`;
    }
  }
  if (!found) throw new Error(`no definition of ${name}`);
  return found;
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), SELLER = U(2), BUYER = U(3);
const T = (n) => `33333333-0000-0000-0000-${String(n).padStart(12, "0")}`;
const R = (n) => `55555555-0000-0000-0000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
  create type public.app_role as enum ('admin', 'user');
  create function public.has_role(u uuid, r public.app_role) returns boolean language sql as $f$ select u = '${ADMIN}'::uuid and r = 'admin' $f$;
  create function public.require_feature(f text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create table public.notes (user_id uuid, title text);
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid default null)
    returns void language sql as $f$ insert into public.notes values (p_user, p_title) $f$;
  create function public.declutter_wanted_notify(p_user uuid, p_title text, p_message text, p_link text)
    returns void language sql as $f$ insert into public.notes values (p_user, p_title) $f$;
  create function public.declutter_order_items_named(p uuid) returns text language sql as $f$ select '"Lamp"' $f$;
  create table public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  create table public.reports (id uuid primary key, reported_type text, reported_id uuid, status text);
  create table public.outcomes (report_id uuid, was text, now text);
  create function public.rec_outcome() returns trigger language plpgsql as $f$
    begin if new.status is distinct from old.status then insert into public.outcomes values (new.id, old.status, new.status); end if; return new; end $f$;
  create trigger trg_reports_zz_reporter_outcome after update on public.reports for each row execute function public.rec_outcome();
  create table public.declutter_items (id uuid primary key, seller_id uuid, status text, title text, updated_at timestamptz, is_seed boolean default false);
  create table public.declutter_item_private (item_id uuid primary key, review_note text, updated_at timestamptz);
  create table public.declutter_offers (id uuid primary key, item_id uuid, buyer_id uuid, status text, close_reason text, closed_at timestamptz, updated_at timestamptz);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create table public.declutter_wanted (id uuid primary key, user_id uuid, what text, status text, closed_at timestamptz, removed_at timestamptz, photos_cleared text[]);
  create table public.declutter_questions (id uuid primary key, item_id uuid, asker_id uuid, answer text, answered_at timestamptz, removed_at timestamptz);
  create table public.declutter_reviews (id uuid primary key, reviewer_id uuid, reviewee_id uuid, order_id uuid, stars int, comment text,
    removed_at timestamptz, is_seed boolean default false, reviewer_side text);
`);
for (const fn of FNS) await db.exec(newestBefore(fn, THIS));

// Targets: T1 listing, T2 another listing, T3 Wanted post, T4 question (with answer), T5 question for answer-only, T6 review.
async function reset() {
  await db.exec(`
    truncate public.notes, public.admin_audit_log, public.reports, public.outcomes, public.declutter_items, public.declutter_item_private,
      public.declutter_offers, public.declutter_offer_events, public.declutter_wanted, public.declutter_questions, public.declutter_reviews;
    insert into public.declutter_items (id, seller_id, status, title) values ('${T(1)}', '${SELLER}', 'live', 'Lamp'), ('${T(2)}', '${SELLER}', 'live', 'Chair');
    insert into public.declutter_item_private (item_id) values ('${T(1)}'), ('${T(2)}');
    insert into public.declutter_wanted (id, user_id, what, status) values ('${T(3)}', '${BUYER}', 'a crib', 'open');
    insert into public.declutter_questions (id, item_id, asker_id, answer, answered_at) values
      ('${T(4)}', '${T(2)}', '${BUYER}', 'Yes', now()), ('${T(5)}', '${T(2)}', '${BUYER}', 'No', now());
    insert into public.declutter_reviews (id, reviewer_id, reviewee_id, order_id, stars, comment, reviewer_side) values
      ('${T(6)}', '${BUYER}', '${SELLER}', '${T(9)}', 1, 'bad', 'buyer');
    insert into public.reports (id, reported_type, reported_id, status) values
      ('${R(1)}', 'declutter_item', '${T(1)}', 'new'), ('${R(2)}', 'declutter_item', '${T(1)}', 'pending'),
      ('${R(3)}', 'declutter_item', '${T(1)}', 'investigating'), ('${R(4)}', 'declutter_item', '${T(1)}', 'dismissed'),
      ('${R(5)}', 'declutter_item', '${T(2)}', 'new'),
      ('${R(10)}', 'declutter_wanted', '${T(3)}', 'new'), ('${R(11)}', 'declutter_wanted', '${T(3)}', 'new'),
      ('${R(20)}', 'declutter_question', '${T(4)}', 'new'), ('${R(21)}', 'declutter_answer', '${T(4)}', 'new'),
      ('${R(30)}', 'declutter_answer', '${T(5)}', 'new'), ('${R(31)}', 'declutter_answer', '${T(5)}', 'new'), ('${R(32)}', 'declutter_question', '${T(5)}', 'new'),
      ('${R(40)}', 'declutter_review', '${T(6)}', 'new'), ('${R(41)}', 'declutter_review', '${T(6)}', 'investigating');`);
}
async function asAdmin(sql) {
  await db.exec(`set test.uid = '${ADMIN}'`);
  try { return (await db.query(sql)).rows[0]; } catch (e) { return { error: e.message }; } finally { await db.exec(`set test.uid = ''`); }
}
const st = async (n) => (await db.query(`select status from public.reports where id = $1`, [R(n)])).rows[0]?.status;

async function scenarios() {
  await reset();
  const r = {};
  r.item = await asAdmin(`select public.declutter_admin_take_down_item('${T(1)}', 'Not allowed here', '${R(1)}') r`);
  r.wanted = await asAdmin(`select public.declutter_admin_take_down_wanted('${T(3)}', 'Not allowed', '${R(10)}') r`);
  r.question = await asAdmin(`select public.declutter_admin_remove_question('${T(4)}', 'question', 'rude', '${R(20)}') r`);
  r.answer = await asAdmin(`select public.declutter_admin_remove_question('${T(5)}', 'answer', 'rude', '${R(30)}') r`);
  r.review = await asAdmin(`select public.declutter_admin_remove_review('${T(6)}', 'fake', '${R(40)}') r`);
  r.status = {};
  for (const n of [1, 2, 3, 4, 5, 10, 11, 20, 21, 30, 31, 32, 40, 41]) r.status[n] = await st(n);
  r.outcomes = (await db.query(`select report_id, count(*)::int c from public.outcomes group by report_id`)).rows;
  return r;
}

const before = await scenarios();
check(before.status[2] === "pending" && before.status[3] === "investigating" && before.status[11] === "new" && before.status[41] === "investigating",
  `[before] the old bodies resolve only the report acted from: ${JSON.stringify(before.status)}`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
const a = await scenarios();
check(["item", "wanted", "question", "answer", "review"].every((k) => a[k]?.r === "removed"), `every action succeeds: ${JSON.stringify([a.item, a.wanted, a.question, a.answer, a.review])}`);
check(a.status[1] === "resolved" && a.status[2] === "resolved" && a.status[3] === "resolved", `[DEC-574] listing: new, pending and investigating reports all resolved: ${a.status[1]} ${a.status[2]} ${a.status[3]}`);
check(a.status[4] === "dismissed", `[DEC-574] an already-closed report on the listing is left alone: ${a.status[4]}`);
check(a.status[5] === "new", `[DEC-574] a report on another listing is left alone: ${a.status[5]}`);
check(a.status[10] === "resolved" && a.status[11] === "resolved", `[DEC-574] Wanted post: both reports resolved: ${a.status[10]} ${a.status[11]}`);
check(a.status[20] === "resolved" && a.status[21] === "resolved", `[DEC-574] question removed: the question's and the answer's reports resolved: ${a.status[20]} ${a.status[21]}`);
check(a.status[30] === "resolved" && a.status[31] === "resolved" && a.status[32] === "new",
  `[DEC-574] answer only: the answer's reports resolved, the question's own report left open: ${a.status[30]} ${a.status[31]} ${a.status[32]}`);
check(a.status[40] === "resolved" && a.status[41] === "resolved", `[DEC-574] review: both reports resolved: ${a.status[40]} ${a.status[41]}`);
check(a.outcomes.every((o) => o.c === 1) && a.outcomes.length === 11, `[DEC-574] each resolved report changed once (one "took action" each): ${a.outcomes.length} reports`);
const bad = await asAdmin(`select public.declutter_admin_take_down_item('${T(2)}', 'x', '${R(1)}') r`);
check(/report_not_for_item/.test(bad?.error ?? ""), `[same] a report about another listing is still refused: ${JSON.stringify(bad)}`);
const acl = (await db.query(`select proname, proacl::text a from pg_proc where proname = any($1)`, [FNS])).rows;
check(skip || (acl.length === 4 && acl.every((x) => !/(^|[{,])(anon)?=X/.test(x.a) && /authenticated=X/.test(x.a) && /service_role=X/.test(x.a))),
  `[grants] members and service_role, never anon/PUBLIC: ${JSON.stringify(acl)}`);
console.log(failures ? `\n${failures} FAILED` : `\nALL PASS`);
process.exit(failures ? 1 : 0);

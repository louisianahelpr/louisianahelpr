#!/usr/bin/env node
/**
 * PGlite proof for 20261213071330_dec440_wanted_pending_answer.sql (Declutter deep audit 12-03, DEC-440).
 *
 *   node src/test/pglite/dec440WantedPendingAnswer.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/dec440WantedPendingAnswer.pglite.mjs  # RED: nothing holds the answer
 *
 * A seller's Send on a quick-listed answer while the listing is in review is held, and sent by the cron once the
 * listing is live, acting as the seller (declutter_wanted_reply sees the seller as auth.uid()), and the seller is told.
 * A refusal from declutter_wanted_reply, a listing that will never go live and a held answer older than 14 days are
 * dropped and the seller is told why; a listing still in review waits. Only the seller's own listing in review can
 * hold an answer, at most its price; an unknown post id is held like any other (no oracle); with Wanted switched off
 * nothing is sent or dropped. Real bodies: the migration's table and two functions. declutter_wanted_reply,
 * declutter_notify and the member checks are stubbed. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261213071330_dec440_wanted_pending_answer.sql", "utf8") + "\n" + readFileSync(MIGDIR + "20261221204004_ftu1309_wanted_offer_notices.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: no pending-answer table, queue RPC or cron (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const tryq = async (sql, params) => {
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};

const db = new PGlite();
const S = "22222222-2222-4222-8222-222222222222"; // seller
const X = "44444444-4444-4444-8444-444444444444"; // someone else
const W = "33333333-3333-4333-8333-333333333333"; // an open post
const WC = "77777777-7777-4777-8777-777777777777"; // a post that closed meanwhile
const item = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table declutter_wanted(id uuid primary key);
insert into declutter_wanted values ('${W}'), ('${WC}');
create table declutter_items(id uuid primary key, seller_id uuid, title text, status text, current_price_cents int);
create table offers(wanted_id uuid, item_id uuid, amount_cents int, as_uid uuid);
create table notes(user_id uuid, type text, title text, message text, link text);
create table defects(fn text, ref text, msg text);
create function require_feature(k text) returns void language sql as $$ select $$;
create function is_caller_banned() returns boolean language sql as $$ select false $$;
create function declutter_assert_member(b boolean) returns uuid language plpgsql as $$
begin if auth.uid() is null then raise exception 'not_authenticated'; end if; return auth.uid(); end $$;
create function declutter_money_words(c int) returns text language sql as $$ select '$' || (c/100)::text $$;
create function declutter_notify(u uuid, ty text, t text, m text, l text, o uuid default null) returns void language sql as $$ insert into notes values (u, ty, t, m, l) $$;
create function log_cron_defect(f text, r text, m text) returns void language sql as $$ insert into defects values (f, r, m) $$;
-- The real declutter_wanted_reply re-checks every rule; this stub refuses a closed post and records who it ran as.
create function declutter_wanted_reply(p_wanted_id uuid, p_item_id uuid, p_amount_cents int) returns uuid language plpgsql as $$
begin
  if p_wanted_id = '${WC}' then raise exception 'wanted_not_found'; end if;
  insert into offers values (p_wanted_id, p_item_id, p_amount_cents, auth.uid());
  return gen_random_uuid();
end $$;
create function cron_record_work(n text, j jsonb) returns void language sql as $$ select $$;
create table feature_switches(key text primary key, audience text);
insert into feature_switches values ('declutter', 'everyone'), ('declutter_wanted', 'everyone');
`);
for (let n = 1; n <= 7; n++) {
  await db.query("insert into declutter_items values ($1, $2, $3, 'pending_review', 5000)", [item(n), n === 6 ? X : S, `Crib ${n}`]);
}

if (!skip) for (let k = 0; k < 3; k++) await db.exec(NEW);

const asSeller = (uid) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
await asSeller(S);
const queue = (w, i, c) => tryq("select public.declutter_wanted_queue_answer($1, $2, $3)", [w, i, c]);

check("the seller's Send on a listing in review is held", !(await queue(W, item(1), 4000)).error);
await queue(W, item(2), 4000);
await queue(WC, item(3), 4000);
await queue(W, item(4), 4000);
await queue(W, item(5), 4000);
const over = await queue(W, item(1), 6000);
check("an answer over the listing's price is refused", /invalid_reply_amount/.test(over.error ?? ""), over.error);
const unknown = await queue("99999999-9999-4999-8999-999999999999", item(7), 4000);
check("an unknown post is accepted like any other (no oracle; the send says why)", !unknown.error, unknown.error);
const notMine = await queue(W, item(6), 4000);
check("another seller's listing cannot hold an answer", /item_not_found/.test(notMine.error ?? ""), notMine.error);

if (!skip) {
  await db.query("update declutter_items set status = 'live' where id = any($1)", [[item(1), item(3)]]);
  await db.query("update declutter_items set status = 'rejected' where id = $1", [item(4)]);
  await db.query("update declutter_wanted_pending_answers set created_at = now() - interval '15 days' where item_id = $1", [item(5)]);
  const live = await tryq("select 1 from declutter_items where id = $1 and status = 'live'", [item(1)]);
  check("a held answer cannot be queued for a live listing", /item_not_available/.test((await queue(W, item(1), 4000)).error ?? "") && live.rows.length === 1);
}
await asSeller("");

await db.exec("update feature_switches set audience = 'off' where key = 'declutter_wanted'");
const off = await tryq("select public.declutter_wanted_send_pending_answers() as r");
const heldOff = skip ? 0 : (await db.query("select count(*)::int as n from declutter_wanted_pending_answers")).rows[0].n;
check("with Wanted switched off, held answers wait (none sent, none dropped)", !off.error && heldOff === 6 && (await db.query("select count(*)::int as n from offers")).rows[0].n === 0, `${off.error ?? ""} held=${heldOff}`);
await db.exec("update feature_switches set audience = 'everyone' where key = 'declutter_wanted'");

const run = await tryq("select public.declutter_wanted_send_pending_answers() as r");
check("the cron runs", !run.error, run.error);
const offers = (await db.query("select * from offers")).rows;
check("a listing that went live sends the held answer, once", offers.length === 1 && offers[0].item_id === item(1) && offers[0].amount_cents === 4000, JSON.stringify(offers));
check("it is sent AS the seller (declutter_wanted_reply's auth.uid())", offers[0]?.as_uid === S);
check("the cron's own identity is restored afterwards", (await db.query("select auth.uid() as u")).rows[0].u === null);
const notes = (await db.query("select * from notes where user_id = $1 order by message", [S])).rows;
const sent = notes.filter((n) => n.title === "Your Wanted offer was sent");
const notSent = notes.filter((n) => n.title === "Your Wanted offer was not sent");
check("the seller is told it was sent, with the price", sent.length === 1 && /Crib 1/.test(sent[0].message) && /\$40/.test(sent[0].message), JSON.stringify(sent));
check("a refused answer (the post closed) is told with the reason", notSent.some((n) => /Crib 3/.test(n.message) && /Wanted post is closed/.test(n.message)), JSON.stringify(notSent));
check("a listing that will never go live is told", notSent.some((n) => /Crib 4/.test(n.message) && /not for sale now/.test(n.message)));
check("a held answer older than 14 days is dropped and told", notSent.some((n) => /Crib 5/.test(n.message) && /still being checked/.test(n.message)));
const left = skip ? [] : (await db.query("select item_id from declutter_wanted_pending_answers")).rows.map((r) => r.item_id);
check("a listing still in review keeps waiting; everything handled is gone", left.length === 2 && left.includes(item(2)) && left.includes(item(7)), JSON.stringify(left));
check("no notice to anyone else", (await db.query("select count(*)::int as n from notes where user_id <> $1", [S])).rows[0].n === 0);

if (failures) { console.log(`${failures} FAIL`); process.exit(1); }
console.log("all PASS");

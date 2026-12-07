#!/usr/bin/env node
/**
 * PGlite proof for 20261206151858_helpr_delivery_handover_reminders_end_reason (fix queue 1203, Q1-18):
 *   DEC-196  helpr_task_sweep never strikes or re-posts a delivery the seller handed over to its Helpr (it tells the
 *            Helpr and our team once), and helpr_task_picked_up takes the photo at any distance once handed over;
 *   DEC-203  helpr_task_sweep sends a 24-hour and a 1-hour pickup reminder to the Helpr and the seller, once each, for
 *            one Helpr and one pickup time;
 *   DEC-201  helpr_my_tasks() names how a finished task ended (end_reason).
 * The sweep and Picked up run on a fixed clock (./lib/fixedClock.mjs); every helper they call is stubbed to record it.
 *
 *   node src/test/pglite/helprDeliveryHandoverRemindersEndReason.pglite.mjs                  # the migration, 3x
 *   NEW_MIGRATION=skip node src/test/pglite/helprDeliveryHandoverRemindersEndReason.pglite.mjs # RED: the bodies before it
 *   MUTANT=<name> node src/test/pglite/helprDeliveryHandoverRemindersEndReason.pglite.mjs    # a planted defect: must FAIL
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { installClock, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261206151858_helpr_delivery_handover_reminders_end_reason.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The handed-over branch never taken: the old strike and re-post.
  nohandover: ["         AND t.handed_over_to IS NOT NULL AND t.handed_over_to = t.helpr_id THEN", "         AND false THEN"],
  // The pickup-distance rule kept for a handed-over task.
  anydistance: ["  IF t.handed_over_to IS NOT DISTINCT FROM v_uid THEN\n    IF p_lat", "  IF false THEN\n    IF p_lat"],
  // The marks are not tied to the Helpr and the pickup time: a moved pickup is never reminded.
  nokey: ["      CONTINUE WHEN t.pickup_reminded_for IS NOT DISTINCT FROM v_key AND v_h = ANY (t.pickup_reminded_hours);",
    "      CONTINUE WHEN v_h = ANY (t.pickup_reminded_hours);"],
  // A booking made inside the window is reminded of the time just picked.
  nobookedinside: ["      IF t.accepted_at IS NULL OR t.accepted_at <= t.pickup_slot_start - make_interval(hours => v_h) THEN", "      IF true THEN"],
  // Every failed task reads as damaged again.
  enddamaged: ["WHEN t.status = 'failed' AND t.close_note = 'The buyer collected it from the Helpr' THEN 'buyer_collected'",
    "WHEN t.status = 'failed' AND t.close_note = 'The buyer collected it from the Helpr' THEN 'damaged'"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replaceAll(m[0], m[1]);
  console.log(`MUTANT=${MUTANT} (expect FAILs)`);
}

/** The CREATE FUNCTION statement for `name` in `sql` (the last one), through its closing tag and `;`. */
function stmtIn(sql, name) {
  const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
  const starts = [...sql.matchAll(re)];
  if (!starts.length) return null;
  const at = starts[starts.length - 1].index;
  const tag = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(at));
  const open = at + tag.index + tag[0].length;
  const close = sql.indexOf(tag[1], open);
  return sql.slice(at, sql.indexOf(";", close + tag[1].length) + 1);
}
/** The newest CREATE of `name` in migrations strictly before this one. */
function newestBefore(name) {
  let found = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < THIS).sort()) {
    const s = stmtIn(readFileSync(MIG_DIR + f, "utf8"), name);
    if (s) found = { file: f, stmt: s };
  }
  return found;
}

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const T = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const HELPR = U(1), SELLER = U(2), BUYER = U(3), OLD_HELPR = U(4), ADMIN = U(9);

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await installClock(db);
await db.exec(`
  SET TIME ZONE 'UTC';
  create role anon; create role authenticated; create role service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.helpr_tasks (id uuid primary key, status text not null, source_kind text not null default 'declutter_delivery',
    source_id uuid default gen_random_uuid(), helpr_id uuid, customer_id uuid default '${BUYER}', pickup_contact_id uuid default '${SELLER}',
    size text not null default 'small', title text not null default 'Oak chair', pickup_area text default 'Broussard', dropoff_area text default 'Youngsville',
    trip_miles integer default 5, pay_cents integer not null default 1500, fee_cents integer not null default 195, is_seed boolean not null default false,
    seller_no_show_answer_by timestamptz, seller_no_show_answered_at timestamptz, seller_no_show_settled_at timestamptz,
    open_until timestamptz, accepted_at timestamptz, pickup_slot_start timestamptz, picked_up_at timestamptz, pickup_photo_path text,
    pickup_lat numeric default 30.15, pickup_lng numeric default -91.95, delivered_at timestamptz, confirmed_at timestamptz,
    closed_at timestamptz, close_note text, returned_at timestamptz, in_hand_nudged_at timestamptz, stuck_stage text,
    stuck_fix_by timestamptz, return_answer_by timestamptz, stuck_return_by timestamptz, stuck_choice_by timestamptz,
    handed_over_at timestamptz, handed_over_to uuid, updated_at timestamptz not null default now());
  create table public.helpr_task_payouts (task_id uuid primary key, status text not null, amount_cents integer not null);
  create table public.declutter_problems (order_id uuid, status text, reporter_id uuid, reporter_side text, reason text, note text, photo_paths text[]);
  create table public.declutter_orders (id uuid primary key);
  create table public.shop_handovers (order_id uuid, problem_at timestamptz);
  create table public.test_accounts (user_id uuid);
  create table public.profiles (user_id uuid, is_seed boolean);
  create table public.user_roles (user_id uuid, role text);
  create table public.calls (what text);
  create table public.held (source_id uuid);
  insert into public.user_roles values ('${ADMIN}', 'admin');
  create function public.helpr_payout_round_down_cents(p integer) returns integer language sql immutable as $f$ select (p / 100) * 100 $f$;
  create function public.helpr_task_lock(p uuid) returns public.helpr_tasks language sql as $f$ select * from public.helpr_tasks where id = p $f$;
  create function public.helpr_task_source_held(k text, s uuid) returns boolean language sql as $f$ select exists (select 1 from public.held h where h.source_id = s) $f$;
  create function public.helpr_task_give_job_strike(u uuid, why text, t uuid, words text) returns void language sql as $f$ insert into public.calls values ('strike:' || why) $f$;
  create function public.helpr_task_reopen(t uuid, why text, u uuid, words text) returns void language sql as $f$ insert into public.calls values ('reopen:' || why) $f$;
  create function public.helpr_task_close(t uuid, why text, words text) returns void language sql as $f$ insert into public.calls values ('close:' || why) $f$;
  create function public.helpr_task_source_event(t uuid, ev text, how text) returns jsonb language sql as $f$ insert into public.calls values ('event:' || ev) returning '{}'::jsonb $f$;
  create function public.helpr_task_log(t uuid, ev text, u uuid, note text) returns void language sql as $f$ insert into public.calls values ('log:' || ev || ':' || coalesce(note, '')) $f$;
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid default null) returns void
    language sql as $f$ insert into public.calls values ('notify:' || p_user || ':' || p_title || ':' || p_link) $f$;
  create function public.declutter_notify_strict(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid default null) returns void
    language sql as $f$ insert into public.calls values ('strict:' || p_user || ':' || p_type || ':' || p_title || ':' || p_link || ':' || p_body) $f$;
  create function public.declutter_delivery_when(p timestamptz) returns text language sql as $f$ select to_char(p at time zone 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM') $f$;
  create function public.declutter_delivery_return_finish(t uuid) returns void language sql as $f$ insert into public.calls values ('return_finish') $f$;
  create function public.is_test_subject(u uuid) returns boolean language sql as $f$ select exists (select 1 from public.test_accounts a where a.user_id = u) $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.helpr_task_photo_ok(t uuid, u uuid, p text) returns boolean language sql as $f$ select p is not null $f$;
  -- About 111 m per 0.001 degree of latitude (enough for 200 m either side).
  create function public.helpr_task_distance_m(a numeric, b numeric, c numeric, d numeric) returns integer language sql as $f$
    select (sqrt(power((a - c) * 111000, 2) + power((b - d) * 96000, 2)))::integer $f$;
  create function public.log_cron_defect(a text, b text, c text) returns void language sql as $f$ insert into public.calls values ('defect:' || c) $f$;
`);

// The bodies before this migration (the base), with their grants.
const BASE = { helpr_my_tasks: newestBefore("helpr_my_tasks"), helpr_task_picked_up: newestBefore("helpr_task_picked_up"), helpr_task_sweep: newestBefore("helpr_task_sweep") };
check(BASE.helpr_my_tasks.file === "20261203200820_helpr_my_tasks_payout_amount.sql", `[world] base helpr_my_tasks (${BASE.helpr_my_tasks.file})`);
check(BASE.helpr_task_picked_up.file === "20261104175521_q2390_last_member_not_found_is_404.sql", `[world] base helpr_task_picked_up (${BASE.helpr_task_picked_up.file})`);
check(BASE.helpr_task_sweep.file === "20261110205345_push_titles_fit_lock_screen.sql", `[world] base helpr_task_sweep (${BASE.helpr_task_sweep.file})`);
for (const b of Object.values(BASE)) await db.exec(b.stmt);
await db.exec(`
  REVOKE ALL ON FUNCTION public.helpr_my_tasks() FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.helpr_my_tasks() TO authenticated, service_role;
  REVOKE ALL ON FUNCTION public.helpr_task_picked_up(uuid, text, numeric, numeric) FROM PUBLIC, anon;
  REVOKE ALL ON FUNCTION public.helpr_task_sweep() FROM PUBLIC, anon, authenticated;`);

let sweepStmt = BASE.helpr_task_sweep.stmt;
let pickedStmt = BASE.helpr_task_picked_up.stmt;
if (skip) {
  console.log("NEW_MIGRATION=skip: the checks run on the bodies before it (expect FAILs)");
  await db.exec(`alter table public.helpr_tasks add column pickup_reminded_hours integer[] not null default '{}', add column pickup_reminded_for text, add column handover_nudged_for uuid;`);
} else {
  for (let run = 1; run <= 3; run++) {
    try { await db.exec(mig); check(true, `the migration applies (run ${run} of 3)`); } catch (e) { check(false, `the migration applies (run ${run} of 3)`, e.message); }
  }
  sweepStmt = stmtIn(mig, "helpr_task_sweep");
  pickedStmt = stmtIn(mig, "helpr_task_picked_up");
}
// On the fixed clock (CREATE OR REPLACE keeps the grants).
await db.exec(onFixedClock(sweepStmt));
await db.exec(onFixedClock(pickedStmt));

const iso = (ms) => new Date(ms).toISOString();
const H = 3_600_000;
const N = Date.UTC(2026, 11, 7, 16, 0, 0); // Mon Dec 7 2026, 10:00 AM in Louisiana
const reset = async () => db.exec(`delete from public.calls; delete from public.helpr_tasks; delete from public.held; delete from public.test_accounts;`);
const task = async (id, cols) => {
  const keys = Object.keys(cols);
  await q(`insert into public.helpr_tasks (id, ${keys.join(", ")}) values ('${id}', ${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
    keys.map((k) => (typeof cols[k] === "number" ? iso(cols[k]) : cols[k])));
};
const sweep = async (nowMs) => {
  await db.exec(`delete from public.calls;`);
  await setClock(db, iso(nowMs));
  const r = (await q(`select public.helpr_task_sweep() as r`))[0].r;
  return { r, calls: (await q(`select what from public.calls`)).map((c) => c.what) };
};

// ---------------------------------------------------------------- DEC-196: the sweep
await reset();
await task(T(1), { status: "accepted", helpr_id: HELPR, accepted_at: N - 30 * H, pickup_slot_start: N - 2 * H, handed_over_at: N - 2.5 * H, handed_over_to: HELPR });
let s = await sweep(N);
check(!s.calls.some((c) => c.startsWith("strike:")), "DEC-196: handed over, not marked picked up, 2 h on: no strike", JSON.stringify(s.calls));
check(!s.calls.some((c) => c.startsWith("reopen:")), "DEC-196: ... and it is not re-posted to another Helpr", JSON.stringify(s.calls));
check(s.calls.includes(`notify:${HELPR}:Tap Picked up on this delivery:/declutter?tab=deliver`), "DEC-196: the Helpr is told to tap Picked up", JSON.stringify(s.calls));
check(s.calls.includes(`notify:${ADMIN}:Handed over, not marked picked up:/admin`), "DEC-196: our team is told", JSON.stringify(s.calls));
check((await q(`select status, handover_nudged_for from public.helpr_tasks where id = '${T(1)}'`))[0]?.status === "accepted", "DEC-196: the task is still booked to the Helpr");
s = await sweep(N + H);
check(s.calls.length === 0, "DEC-196: the next run says nothing again", JSON.stringify(s.calls));

await reset();
await task(T(2), { status: "accepted", helpr_id: HELPR, accepted_at: N - 30 * H, pickup_slot_start: N - 2 * H });
s = await sweep(N);
check(s.calls.includes("strike:delivery_no_show") && s.calls.includes("reopen:helpr_no_show"), "DEC-196: never handed over: the 2-hour no-show is a strike and a re-post, as before", JSON.stringify(s.calls));

await reset();
await task(T(3), { status: "accepted", helpr_id: HELPR, accepted_at: N - 30 * H, pickup_slot_start: N - 2 * H, handed_over_to: OLD_HELPR });
s = await sweep(N);
check(s.calls.includes("strike:delivery_no_show") && s.calls.includes("reopen:helpr_no_show"), "DEC-196: handed over to an earlier Helpr, not this one: a no-show as before", JSON.stringify(s.calls));

await reset();
await q(`insert into public.test_accounts values ($1)`, [SELLER]);
await task(T(4), { status: "accepted", helpr_id: HELPR, accepted_at: N - 30 * H, pickup_slot_start: N - 2 * H, handed_over_to: HELPR });
s = await sweep(N);
check(!s.calls.some((c) => c.startsWith(`notify:${ADMIN}`)) && !s.calls.some((c) => c.startsWith("strike:")), "DEC-196: test data reaches no admin, and still no strike", JSON.stringify(s.calls));

// ---------------------------------------------------------------- DEC-196: Picked up
async function pickedUp(id, lat, lng, nowMs = N) {
  await db.exec(`delete from public.calls;`);
  await setClock(db, iso(nowMs));
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${HELPR}', false);`);
  try {
    return { ok: (await q(`select public.helpr_task_picked_up($1, 'p/photo.jpg', $2, $3) as r`, [id, lat, lng]))[0].r };
  } catch (e) {
    return { err: e.message };
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
await reset();
await task(T(5), { status: "accepted", helpr_id: HELPR, pickup_slot_start: N - H, handed_over_to: HELPR });
let p = await pickedUp(T(5), 30.25, -91.95); // about 11 km from the pin
check(p.ok?.result === "picked_up", "DEC-196: handed over: the photo is taken 11 km from the pin", JSON.stringify(p));
const log5 = (await q(`select what from public.calls where what like 'log:picked_up:%'`))[0]?.what ?? "";
check(/^log:picked_up:\d+ m; the seller handed it over$/.test(log5), "DEC-196: ... and the distance is logged", log5);
await reset();
await task(T(6), { status: "accepted", helpr_id: HELPR, pickup_slot_start: N - H, handed_over_to: HELPR });
p = await pickedUp(T(6), null, null);
check(p.ok?.result === "picked_up", "DEC-196: handed over: no location at all is taken too (logged)", JSON.stringify(p));
await reset();
await task(T(7), { status: "accepted", helpr_id: HELPR, pickup_slot_start: N - H });
p = await pickedUp(T(7), 30.25, -91.95);
check(p.err === "not_at_pickup", "DEC-196: not handed over: 11 km away is still not_at_pickup", JSON.stringify(p));
p = await pickedUp(T(7), null, null);
check(p.err === "location_required", "DEC-196: not handed over: no location is still location_required", JSON.stringify(p));
p = await pickedUp(T(7), 30.1505, -91.95);
check(p.ok?.result === "picked_up", "DEC-196: not handed over: at the pin it is picked up, as before", JSON.stringify(p));
await reset();
await task(T(8), { status: "accepted", helpr_id: OLD_HELPR, pickup_slot_start: N - H, handed_over_to: OLD_HELPR });
p = await pickedUp(T(8), 30.25, -91.95);
check(p.err === "task_not_found", "DEC-196: another Helpr's task is still refused", JSON.stringify(p));

// ---------------------------------------------------------------- DEC-203: reminders
const strict = (calls) => calls.filter((c) => c.startsWith("strict:"));
await reset();
const SLOT = N + 24 * H;
await task(T(10), { status: "accepted", helpr_id: HELPR, accepted_at: N - 72 * H, pickup_slot_start: SLOT });
s = await sweep(SLOT - 24 * H - 1);
check(strict(s.calls).length === 0, "DEC-203: 1 ms before 24 hours ahead: no reminder", JSON.stringify(s.calls));
s = await sweep(SLOT - 24 * H);
const day = strict(s.calls);
check(day.some((c) => c.startsWith(`strict:${HELPR}:declutter_pickups:Pickup coming up:/declutter?tab=deliver:Pick up "Oak chair" in Broussard on Tue Dec 8 at 10:00 AM.`)),
  "DEC-203: 24 hours ahead the Helpr is reminded, with the item, the place and the time", JSON.stringify(day));
check(day.some((c) => c.startsWith(`strict:${SELLER}:declutter_pickups:Helpr pickup coming up:/declutter?tab=selling:A Helpr picks up "Oak chair" on Tue Dec 8 at 10:00 AM. Have it ready.`)),
  "DEC-203: ... and so is the seller", JSON.stringify(day));
check(s.r?.pickup_reminders === 1, "DEC-203: the run counts it", JSON.stringify(s.r));
s = await sweep(SLOT - 20 * H);
check(strict(s.calls).length === 0, "DEC-203: the 24-hour reminder is sent once", JSON.stringify(s.calls));
s = await sweep(SLOT - H);
check(strict(s.calls).length === 2, "DEC-203: 1 hour ahead, both are reminded again", JSON.stringify(s.calls));
s = await sweep(SLOT - 30 * 60_000);
check(strict(s.calls).length === 0, "DEC-203: the 1-hour reminder is sent once", JSON.stringify(s.calls));
s = await sweep(SLOT + 60_000);
check(strict(s.calls).length === 0, "DEC-203: nothing once the pickup time has come", JSON.stringify(s.calls));

await reset();
await task(T(11), { status: "accepted", helpr_id: HELPR, accepted_at: N - 3 * H, pickup_slot_start: N + 3 * H });
s = await sweep(N);
check(strict(s.calls).length === 0, "DEC-203: booked 6 hours ahead: no 'coming up' for a time just picked", JSON.stringify(s.calls));
s = await sweep(N + 2 * H);
check(strict(s.calls).length === 2, "DEC-203: ... but the 1-hour reminder still comes", JSON.stringify(s.calls));

await reset();
await task(T(12), { status: "accepted", helpr_id: HELPR, accepted_at: N - 72 * H, pickup_slot_start: N + 20 * H });
await sweep(N);
await db.exec(`update public.helpr_tasks set pickup_slot_start = '${iso(N + 30 * 60_000)}' where id = '${T(12)}'`);
s = await sweep(N + 60_000);
check(strict(s.calls).length === 2, "DEC-203: the seller moved the pickup to 30 minutes away: reminded for the new time", JSON.stringify(s.calls));

await reset();
await task(T(13), { status: "accepted", helpr_id: HELPR, accepted_at: N - 72 * H, pickup_slot_start: N + 20 * H, pickup_reminded_hours: "{1,24}",
  pickup_reminded_for: `${OLD_HELPR}@${Math.round((N + 20 * H) / 1000)}` });
s = await sweep(N);
check(strict(s.calls).length === 2, "DEC-203: re-posted and taken by a new Helpr: the earlier Helpr's marks don't count", JSON.stringify(s.calls));

await reset();
await task(T(14), { status: "accepted", helpr_id: HELPR, accepted_at: N - 72 * H, pickup_slot_start: N + 20 * H, source_kind: "shop_delivery" });
s = await sweep(N);
check(strict(s.calls).some((c) => c.startsWith(`strict:${SELLER}:declutter_pickups:Helpr pickup coming up:/shops/dashboard:A Helpr picks up the order on`)),
  "DEC-203: a shop's reminder opens the shop dashboard", JSON.stringify(s.calls));

await reset();
await task(T(15), { status: "accepted", helpr_id: HELPR, accepted_at: N - 72 * H, pickup_slot_start: N + 20 * H, is_seed: true });
const held = (await q(`select gen_random_uuid() as id`))[0].id;
await task(T(16), { status: "accepted", helpr_id: HELPR, accepted_at: N - 72 * H, pickup_slot_start: N + 20 * H, source_id: held });
await q(`insert into public.held values ($1)`, [held]);
s = await sweep(N);
check(strict(s.calls).length === 0, "DEC-203: a test task and a task held by a problem get no reminder", JSON.stringify(s.calls));

// ---------------------------------------------------------------- DEC-201: helpr_my_tasks end_reason
await reset();
await db.exec(`
  insert into public.helpr_tasks (id, status, helpr_id, close_note, delivered_at, returned_at, confirmed_at, closed_at) values
    ('${T(20)}', 'failed', '${HELPR}', 'Damaged in delivery', now(), null, null, now()),
    ('${T(21)}', 'failed', '${HELPR}', 'Decided as the Helpr''s fault', null, null, null, now()),
    ('${T(22)}', 'failed', '${HELPR}', 'The buyer collected it from the Helpr', null, null, null, now()),
    ('${T(23)}', 'failed', '${HELPR}', 'The Helpr could not finish', null, now(), null, now()),
    ('${T(24)}', 'confirmed', '${HELPR}', null, null, now(), now(), null),
    ('${T(25)}', 'confirmed', '${HELPR}', null, now(), null, now(), null),
    ('${T(26)}', 'cancelled', '${HELPR}', 'The sale was decided without a delivery', null, null, null, now()),
    ('${T(27)}', 'accepted', '${HELPR}', null, null, null, null, null);`);
let rows = [];
try {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${HELPR}', false);`);
  rows = await q(`select task_id, end_reason from public.helpr_my_tasks()`);
  check(true, "DEC-201: helpr_my_tasks() returns end_reason");
} catch (e) {
  check(false, "DEC-201: helpr_my_tasks() returns end_reason", e.message);
} finally {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
}
const reason = (id) => rows.find((r) => r.task_id === id)?.end_reason;
check(reason(T(20)) === "damaged", "DEC-201: decided as damaged -> damaged");
check(reason(T(21)) === "helpr_fault", "DEC-201: decided as the Helpr's fault -> helpr_fault");
check(reason(T(22)) === "buyer_collected", "DEC-201: the buyer collected it from the Helpr -> buyer_collected");
check(reason(T(23)) === "back_with_seller", "DEC-201: the Helpr could not finish (refund) -> back_with_seller");
check(reason(T(24)) === "returned_paid", "DEC-201: confirmed with no drop-off, returned to the seller -> returned_paid");
check(rows.length === 8 && reason(T(25)) === null && reason(T(26)) === null && reason(T(27)) === null, "DEC-201: a delivered, a cancelled and an active task have none");

// ---------------------------------------------------------------- grants
const acl = (await q(`select has_function_privilege('anon', 'public.helpr_my_tasks()', 'execute') a1,
  has_function_privilege('authenticated', 'public.helpr_my_tasks()', 'execute') a2,
  has_function_privilege('anon', 'public.helpr_task_picked_up(uuid, text, numeric, numeric)', 'execute') a3,
  has_function_privilege('authenticated', 'public.helpr_task_picked_up(uuid, text, numeric, numeric)', 'execute') a4,
  has_function_privilege('authenticated', 'public.helpr_task_sweep()', 'execute') a5,
  has_function_privilege('anon', 'public.helpr_task_sweep()', 'execute') a6`))[0];
check(!acl.a1 && acl.a2, "grants: helpr_my_tasks is for members, never anon");
check(!acl.a3 && acl.a4, "grants: helpr_task_picked_up is for members, never anon");
check(!acl.a5 && !acl.a6, "grants: helpr_task_sweep is for the server only");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);

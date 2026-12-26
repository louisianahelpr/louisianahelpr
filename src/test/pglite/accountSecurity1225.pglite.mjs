#!/usr/bin/env node
/**
 * PGlite proof for the 12-25 security audit's database fixes (SEC-05, 07, 08, 09, 10, 11, 12, 13), on every migration
 * replayed in order. Each rule is asked as a guest, as the member it is about, and as somebody else.
 *
 *   node src/test/pglite/accountSecurity1225.pglite.mjs                     # GREEN (the four migrations applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/accountSecurity1225.pglite.mjs  # RED: the original holes
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIGS = [
  "20261226052632_two_step_code_required_by_server.sql",
  "20261226052633_blocks_views_pets_fees_private.sql",
  "20261226052634_analytics_events_write_limit.sql",
  "20261226052635_export_my_data_visits_returns_funnel.sql",
];
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: "20261226052632" });
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migrations (expect FAILs)");
else for (let i = 1; i <= 3; i++) { for (const m of MIGS) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); console.log("apply", i, "ok"); }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANN, BEN, CAT, DOT, ADA] = [1, 2, 3, 4, 5].map(uid);

/** Run as a role with a signed-in member (or none). Returns { rows } or { err }. */
async function as(role, sub, sql, { aal = "aal1", params = [], preRequest = false } = {}) {
  await db.exec("BEGIN");
  try {
    const claims = sub ? { sub, role, aal } : { role };
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)", [sub ?? "", role, JSON.stringify(claims)]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    // What the API does first once the switch is on (docs/runbooks/two-step-switch.md), as the request's role.
    if (preRequest && PRE) await db.query(`SELECT ${PRE}()`);
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message, code: e.code };
  }
}
const member = (sub, sql, opts) => as("authenticated", sub, sql, opts);
const guest = (sql, opts) => as("anon", null, sql, opts);
const setting = (await db.query(`SELECT split_part(c, '=', 2) AS fn FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole, unnest(s.setconfig) c
  WHERE r.rolname = 'authenticator' AND c LIKE 'pgrst.db_pre_request=%'`)).rows[0]?.fn ?? null;
const PRE = (await db.query("SELECT to_regprocedure('public.api_pre_request()') IS NOT NULL AS ok")).rows[0].ok ? "public.api_pre_request" : null;

// World. Triggers off while seeding: only the reads and the new trigger are under test.
await db.exec("SET session_replication_role = replica");
for (const [id, name, i] of [[ANN, "Ann Arceneaux", 1], [BEN, "Ben Breaux", 2], [CAT, "Cat Comeaux", 3], [DOT, "Dot Dupre", 4], [ADA, "Ada Admin", 5]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified, parish) VALUES ($1, $2, $3, true, 'Lafayette') ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true, parish = 'Lafayette'", [id, name, `u${i}@example.test`]);
}
await db.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADA]);
const job = async (n, over = {}) => {
  const row = { id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`, title: "Sit my dog", description: "x", category: "pet_care", budget: 50, location: "1 Oak St, Lafayette, LA", parish: "Lafayette",
    customer_id: ANN, helper_id: BEN, status: "accepted", platform_fee_amount: 7, customer_fee_amount: 3, date_needed: "2027-01-02", start_time: "09:00", ...over };
  const keys = Object.keys(row);
  await db.query(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
  return row.id;
};
const block = (a, b) => db.query("INSERT INTO public.user_blocks(blocker_id, blocked_id, reason) VALUES ($1, $2, 'he scares me')", [a, b]);
const msg = (j, a, b) => db.query("INSERT INTO public.messages(job_id, sender_id, receiver_id, content) VALUES ($1, $2, $3, 'hi')", [j, a, b]);

// SEC-07 -----------------------------------------------------------------------------------------------------------------
const chatJob = await job(1);
await msg(chatJob, ANN, BEN);
await block(ANN, BEN); // Ann and Ben have a chat
await block(CAT, BEN); // Cat and Ben never talked
const q7 = "SELECT blocker_id, blocked_id, reason FROM public.user_blocks ORDER BY created_at";
let r = await member(BEN, q7);
check("SEC-07 the blocked member reads no block row about them", r.rows?.length === 0, r);
r = await member(ANN, q7);
check("SEC-07 the member who blocked reads their own row", r.rows?.length === 1 && r.rows[0].blocked_id === BEN, r);
r = await member(DOT, q7);
check("SEC-07 somebody else reads none", r.rows?.length === 0, r);
r = await member(ADA, q7);
check("SEC-07 an admin still reads every block", r.rows?.length === 2, r);
r = await guest(q7);
check("SEC-07 a guest reads none", (r.rows?.length ?? 0) === 0, r);
// The older app's own query (blocker OR blocked) still answers, with the member's own blocks.
r = await member(ANN, `SELECT blocker_id, blocked_id FROM public.user_blocks WHERE blocker_id = '${ANN}' OR blocked_id = '${ANN}'`);
check("SEC-07 the older app's block query still works", r.rows?.length === 1, r);
r = await member(ANN, `DELETE FROM public.user_blocks WHERE blocker_id = '${ANN}' AND blocked_id = '${DOT}' RETURNING id`);
check("SEC-07 unblock still runs", !r.err, r);
r = await member(BEN, "SELECT public.declutter_my_block_partners() AS ids");
check("SEC-07 a member can no longer list everyone in a block with them", /permission denied/.test(r.err ?? ""), r);
const closed = async (who) => (await member(who, "SELECT public.my_closed_chat_partners() AS ids")).rows?.[0]?.ids;
let ids = await closed(BEN);
check("SEC-07 the closed chat is named, the stranger who blocked him is not", JSON.stringify(ids) === JSON.stringify([ANN]), ids);
ids = await closed(ANN);
check("SEC-07 the blocker's own chat is closed too", JSON.stringify(ids) === JSON.stringify([BEN]), ids);
ids = await closed(DOT);
check("SEC-07 somebody else has no closed chats", Array.isArray(ids) && ids.length === 0, ids);
r = await guest("SELECT public.my_closed_chat_partners()");
check("SEC-07 a guest cannot ask", /permission denied/.test(r.err ?? ""), r);

// The Declutter items policy still hides a blocked pair, both ways, and shows everyone else.
await db.query("UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter'");
await db.query("INSERT INTO public.declutter_items(id, seller_id, title, category, condition_stars, delivery_size, status, price_cents, current_price_cents, area_label, area_lat, area_lng) VALUES ('bbbbbbbb-0000-4000-8000-000000000001', $1, 'Lamp', 'furniture', 4, 'small', 'live', 500, 500, 'Lafayette', 30.22, -92.02)", [ANN]);
const item = "SELECT id FROM public.declutter_items";
r = await member(BEN, item); check("SEC-07 a blocked member still sees none of that seller's items", r.rows?.length === 0, r);
r = await member(DOT, item); check("SEC-07 somebody else still sees them", r.rows?.length === 1, r);
r = await member(ANN, item); check("SEC-07 the seller still sees her own", r.rows?.length === 1, r);

// SEC-08 -----------------------------------------------------------------------------------------------------------------
await db.query("INSERT INTO public.profile_views(viewed_user_id, viewer_user_id, viewed_at, hour_bucket) VALUES ($1, $2, now(), date_trunc('hour', now()))", [ANN, DOT]);
const q8 = "SELECT viewer_user_id FROM public.profile_views";
for (const [who, id] of [["the viewed member", ANN], ["the viewer", DOT], ["somebody else", CAT]]) {
  r = await member(id, q8); check(`SEC-08 ${who} reads no profile views`, r.rows?.length === 0, r);
}
r = await guest(q8); check("SEC-08 a guest reads none", (r.rows?.length ?? 0) === 0, r);

// SEC-09 -----------------------------------------------------------------------------------------------------------------
const find = async (who, q) => (await member(who, "SELECT user_id FROM public.search_profiles_by_name($1)", { params: [q] })).rows?.map((x) => x.user_id);
let hit = await find(BEN, "Ann"); check("SEC-09 the blocked member does not find who blocked him", hit?.length === 0, hit);
hit = await find(ANN, "Ben"); check("SEC-09 the blocker does not find who she blocked", hit?.length === 0, hit);
hit = await find(DOT, "Ann"); check("SEC-09 somebody else still finds her", hit?.length === 1 && hit[0] === ANN, hit);

// SEC-10 -----------------------------------------------------------------------------------------------------------------
await db.query("INSERT INTO public.pet_profiles(id, owner_id, name, species, vet_phone, emergency_contact) VALUES ('cccccccc-0000-4000-8000-000000000001', $1, 'Rex', 'dog', '337-555-0100', 'Mom 337-555-0101')", [ANN]);
const pets = async (id, who) => { const x = await member(who, "SELECT emergency_contact FROM public.get_job_pets($1)", { params: [id] }); return x.err ?? x.rows.length; };
const petRows = async (id, who) => (await member(who, "SELECT pet_id FROM public.job_pets WHERE job_id = $1", { params: [id] })).rows?.length;
const yes = "2026-12-20T12:00:00Z";
let n = 10;
for (const [name, over, want] of [
  ["offered, not accepted", { status: "accepted", helper_confirmed_at: null }, 0],
  ["accepted", { status: "accepted", helper_confirmed_at: yes }, 1],
  ["in progress", { status: "in_progress", helper_confirmed_at: yes }, 1],
  ["a fix asked for", { status: "revision_requested", helper_confirmed_at: yes }, 1],
  ["completed", { status: "completed", helper_confirmed_at: yes }, 0],
  ["cancelled", { status: "cancelled", helper_confirmed_at: yes }, 0],
]) {
  const id = await job(n++, over);
  await db.query("INSERT INTO public.job_pets(job_id, pet_id) VALUES ($1, 'cccccccc-0000-4000-8000-000000000001')", [id]);
  let got = await pets(id, BEN); check(`SEC-10 ${name}: the hired Helpr gets ${want ? "the sheet" : "an empty sheet"}`, got === want, got);
  got = await petRows(id, BEN); check(`SEC-10 ${name}: and ${want ? "reads" : "does not read"} the job's pet list`, got === want, got);
  got = await pets(id, ANN); check(`SEC-10 ${name}: the poster keeps it`, got === 1, got);
  got = await pets(id, DOT); check(`SEC-10 ${name}: somebody else is refused`, got === "not_authorized", got);
}
const crew = await job(n++, { helper_id: null, is_group_job: true, helpers_needed: 2 });
await db.query("INSERT INTO public.job_pets(job_id, pet_id) VALUES ($1, 'cccccccc-0000-4000-8000-000000000001')", [crew]);
await db.query("INSERT INTO public.group_job_helpers(job_id, helper_id, helper_confirmed_at) VALUES ($1, $2, now()), ($1, $3, null)", [crew, BEN, CAT]);
let got = await pets(crew, BEN); check("SEC-10 a crew member who accepted gets the sheet", got === 1, got);
await db.query("UPDATE public.jobs SET status = 'open' WHERE id = $1", [crew]);
got = await pets(crew, BEN); check("SEC-10 and has it while the crew still has open spots", got === 1, got);
got = await pets(crew, CAT); check("SEC-10 a crew member who has not accepted gets an empty one", got === 0, got);
r = await guest("SELECT * FROM public.get_job_pets($1)", { params: [crew] }); check("SEC-10 a guest is refused", /permission denied/.test(r.err ?? ""), r);

// SEC-11 -----------------------------------------------------------------------------------------------------------------
const act = "SELECT parish, helper_count, revenue_30d FROM public.get_parish_activity(64)";
r = await member(DOT, act);
check("SEC-11 a member reads the Helpr count, not our income", r.rows?.length === 1 && r.rows[0].helper_count === 1 && r.rows[0].revenue_30d === null, r);
r = await member(ADA, act); check("SEC-11 an admin still reads the income", Number(r.rows?.[0]?.revenue_30d) > 0, r);
r = await guest(act); check("SEC-11 a guest is refused", /permission denied/.test(r.err ?? ""), r);

// SEC-13 -----------------------------------------------------------------------------------------------------------------
await db.query("INSERT INTO public.job_visits(job_id, helper_id, slots, status) VALUES ($1, $2, ARRAY[now()]::timestamptz[], 'requested')", [chatJob, DOT]);
await db.query("INSERT INTO public.job_missed_returns(job_id, reported_by, reporter_side, note, photos, resolved_at, resolved_by) VALUES ($1, $2, 'poster', 'never came', '{}', now(), $3)", [chatJob, ANN, ADA]);
await db.query("INSERT INTO public.declutter_funnel_events(step, member_id) VALUES ('item_view', $1), ('item_view', $2)", [ANN, CAT]);
const exported = async (who) => (await db.query("SELECT public.export_my_data($1) AS d", [who])).rows[0].d;
const [xa, xb, xd, xc] = [await exported(ANN), await exported(BEN), await exported(DOT), await exported(CAT)];
const sizes = (x) => [x.job_visits?.length, x.job_missed_returns?.length, x.declutter_funnel_events?.length].join(",");
check("SEC-13 the poster's file has the visit, the missed return and her own buying step", sizes(xa) === "1,1,1", sizes(xa));
check("SEC-13 the job's Helpr's file has the missed return, not another Helpr's visit", sizes(xb) === "0,1,0", sizes(xb));
check("SEC-13 the Helpr who asked for the visit has it", sizes(xd) === "1,0,0", sizes(xd));
check("SEC-13 somebody else gets only her own buying step", sizes(xc) === "0,0,1", sizes(xc));
check("SEC-13 the staff member who closed a report is not named", !!xa.job_missed_returns?.[0] && !("resolved_by" in xa.job_missed_returns[0]), xa.job_missed_returns);
await db.exec("SET session_replication_role = DEFAULT");

// SEC-12 -----------------------------------------------------------------------------------------------------------------
const add = (user, count, props = "{}") => `INSERT INTO public.analytics_events(user_id, event, properties, platform) SELECT ${user ? `'${user}'` : "NULL"}, 'x', '${props}', 'web' FROM generate_series(1, ${count})`;
const total = async (user) => (await db.query(`SELECT count(*)::int c FROM public.analytics_events WHERE user_id IS NOT DISTINCT FROM $1`, [user])).rows[0].c;
r = await member(ANN, add(ANN, 5)); check("SEC-12 a member's ordinary events are kept", !r.err && (await total(ANN)) === 5, r);
r = await guest(add(null, 25)); check("SEC-12 a guest's ordinary events are kept", !r.err && (await total(null)) === 25, r);
r = await member(ANN, add(ANN, 500)); check("SEC-12 a member's flood stops at 120 a minute, without an error", !r.err && (await total(ANN)) === 120, [r.err, await total(ANN)]);
r = await guest(add(null, 2000)); check("SEC-12 the guests' flood stops at 600 a minute", !r.err && (await total(null)) === 600, [r.err, await total(null)]);
r = await member(BEN, add(BEN, 1)); check("SEC-12 another member is untouched by it", !r.err && (await total(BEN)) === 1, r);
r = await member(BEN, add(BEN, 1, JSON.stringify({ a: "z".repeat(20000) }))); check("SEC-12 an oversized row is dropped", !r.err && (await total(BEN)) === 1, [r.err, await total(BEN)]);
r = await member(BEN, add(BEN, 1, JSON.stringify({ a: "z".repeat(4200) }))); check("SEC-12 a row just over 4 KB is dropped", !r.err && (await total(BEN)) === 1, [r.err, await total(BEN)]);
r = await member(BEN, add(BEN, 1, JSON.stringify({ a: "z".repeat(3900) }))); check("SEC-12 a row just under 4 KB is kept", !r.err && (await total(BEN)) === 2, [r.err, await total(BEN)]);
r = await member(BEN, add(CAT, 1)); check("SEC-12 a member still cannot write as somebody else", !!r.err && (await total(CAT)) === 0, r);
r = await as("service_role", null, add(DOT, 300)); check("SEC-12 our own servers are never limited", !r.err && (await total(DOT)) === 300, [r.err, await total(DOT)]);
// Each flood above left one record for its minute (two if the clock turned over during it), never one for each row.
const dropped = async (kind) => (await db.query("SELECT count(*)::int n, coalesce(sum(dropped), 0)::int d, count(DISTINCT minute)::int m FROM public.error_log_throttle_drops WHERE drop_kind = $1", [kind])).rows[0];
for (const kind of ["analytics_guest", "analytics_member", "analytics_size"]) { const x = await dropped(kind); check(`SEC-12 dropped rows are recorded, once a minute at most (${kind})`, x.n >= 1 && x.d === x.m, x); }
// The 24-hour limit: the rows are older than the minute, so only the day's count can stop the next one.
const fillDay = async (user, rows, age) => { await db.query("DELETE FROM public.analytics_events WHERE user_id IS NOT DISTINCT FROM $1", [user]); await db.query("INSERT INTO public.analytics_events(user_id, event, created_at) SELECT $1::uuid, 'x', now() - $3::interval FROM generate_series(1, $2::int)", [user, rows, age]); };
await fillDay(null, 19999, "3 hours"); r = await guest(add(null, 10)); check("SEC-12 all guests together stop at 20,000 in 24 hours", !r.err && (await total(null)) === 20000, [r.err, await total(null)]);
await fillDay(CAT, 4999, "3 hours"); r = await member(CAT, add(CAT, 10)); check("SEC-12 one member stops at 5,000 in 24 hours", !r.err && (await total(CAT)) === 5000, [r.err, await total(CAT)]);
r = await member(BEN, add(BEN, 1)); check("SEC-12 another member still writes that day", !r.err && (await total(BEN)) === 3, [r.err, await total(BEN)]);
await fillDay(null, 20000, "25 hours"); r = await guest(add(null, 5)); check("SEC-12 yesterday's rows do not count", !r.err && (await total(null)) === 20005, [r.err, await total(null)]);
// The record becomes the alert error_logs has: drops in two of the last ten complete minutes.
await db.exec("DELETE FROM public.error_log_throttle_drops; DELETE FROM public.error_logs");
const inserted = await as("postgres", null, "INSERT INTO public.error_log_throttle_drops(minute, backend_pid, drop_kind) SELECT date_trunc('minute', now()) - make_interval(mins => m), 1, 'analytics_guest' FROM generate_series(2, 3) m");
const raised = (await db.query("SELECT public.check_error_log_throttle() r")).rows[0].r;
const alert = (await db.query("SELECT message FROM public.error_logs WHERE tags ->> 'source' = 'error-log-throttled'")).rows;
check("SEC-12 a flood raises an alert that names analytics_events", !inserted.err && raised.raised === true && raised.by_kind.analytics_guest === 2 && alert.length === 1 && /analytics_events/.test(alert[0].message), { inserted, raised, alert });

// SEC-05 -----------------------------------------------------------------------------------------------------------------
check("SEC-05 the API's check is made, and not switched on by these migrations", PRE !== null && setting === null, { PRE, setting });
const wait = (await db.query("SHOW lock_timeout")).rows[0].lock_timeout; check("the migrations put lock_timeout back", wait === "0", wait);
// The runbook's check before the switch: the three callers each get an empty answer (204 over the API).
for (const [who, role, sub] of [["a guest", "anon", null], ["a member", "authenticated", BEN], ["the service role", "service_role", null]]) {
  r = await as(role, sub, "SELECT public.api_pre_request()"); check(`SEC-05 ${who} may call the check, and it passes`, r.rows?.length === 1, r);
}
const pub = (await db.query("SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY 1")).rows.map((x) => x.tablename);
const gated = (await db.query("SELECT tablename FROM pg_policies WHERE policyname = 'Two-step code owed: no live rows' AND permissive = 'RESTRICTIVE' ORDER BY 1")).rows.map((x) => x.tablename);
check("SEC-05 every live-update table asks for the code", pub.length > 5 && JSON.stringify(pub) === JSON.stringify(gated), { pub, gated });
await db.query("INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES ('avatars', $1, $2), ('avatars', $3, $4)", [`${ANN}/a.jpg`, ANN, `${DOT}/a.jpg`, DOT]);
await db.query("INSERT INTO auth.mfa_factors(user_id, status, factor_type) VALUES ($1, 'verified', 'totp'), ($2, 'unverified', 'totp')", [ANN, DOT]);
const own = (id) => `SELECT user_id FROM public.profiles WHERE user_id = '${id}'`;
r = await member(ANN, own(ANN), { preRequest: true }); check("SEC-05 password only, code owed: a table read is refused", r.err === "two_step_required" && r.code === "PT403", r);
r = await member(ANN, "SELECT public.my_closed_chat_partners()", { preRequest: true }); check("SEC-05 code owed: an RPC is refused", r.err === "two_step_required", r);
r = await member(ANN, own(ANN), { preRequest: true, aal: "aal2" }); check("SEC-05 after the code: the same read works", r.rows?.length === 1, r);
r = await member(BEN, own(BEN), { preRequest: true }); check("SEC-05 a member without two-step is not asked", r.rows?.length === 1, r);
r = await member(DOT, own(DOT), { preRequest: true }); check("SEC-05 nor one who started setting it up and stopped", r.rows?.length === 1, r);
r = await guest("SELECT 1 AS ok", { preRequest: true }); check("SEC-05 a guest passes", r.rows?.length === 1, r);
r = await as("service_role", null, "SELECT 1 AS ok", { preRequest: true }); check("SEC-05 our own servers pass", r.rows?.length === 1, r);
r = await member(ANN, "SELECT id FROM public.messages"); check("SEC-05 code owed: no live messages (realtime reads the policies)", r.rows?.length === 0, r);
r = await member(ANN, "SELECT id FROM public.messages", { aal: "aal2" }); check("SEC-05 after the code: messages arrive", r.rows?.length === 1, r);
r = await member(BEN, "SELECT id FROM public.messages"); check("SEC-05 a member without two-step reads theirs", r.rows?.length === 1, r);
const files = "SELECT id FROM storage.objects";
r = await member(ANN, files); check("SEC-05 code owed: no files", r.rows?.length === 0, r);
r = await member(ANN, files, { aal: "aal2" }); check("SEC-05 after the code: her files", r.rows?.length >= 1, r);
r = await member(DOT, files); check("SEC-05 a member without two-step keeps their files", r.rows?.length >= 1, r);

console.log(`\n${checks} checks, ${fails} FAIL`);
if (checks < 70) { console.log("FAIL: the proof ran fewer checks than it has"); process.exit(1); }
process.exit(fails ? 1 : 0);

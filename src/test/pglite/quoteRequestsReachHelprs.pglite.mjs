#!/usr/bin/env node
/**
 * PGlite proof for 20261226064903_quote_requests_reach_helprs_and_keep_their_terms (jobs audit 12-25: JOBS-17, 18, 19).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/quoteRequestsReachHelprs.pglite.mjs [--old]
 *
 * The real job_quote_requests / job_quotes / job_quote_offers tables and the real functions, from the newest migrations
 * before this one, then the migration 3x. Stubbed: the feature switch (on), auth.uid(), the email post (recorded),
 * license tiers (a table), and jobs, cut down to what quote_insert_job writes. The other two loops of the sweep run on
 * empty queues.
 *
 * get_quotes_for_request, get_my_quote_requests and sweep_quote_alerts are real too (the day a quote books, and "too soon").
 *
 * --old leaves the migration out: nobody is told, the photos and license are lost, and the booking keeps the poster's day.
 */
import { PGlite, newestFunctionSql, readMigration, as, checker, USERS } from "./seriesWorld.mjs";

const VERSION = "20261226064903";
const MIG = readMigration(`${VERSION}_quote_requests_reach_helprs_and_keep_their_terms.sql`);
const OLD = process.argv.includes("--old");
const { P, A, B, C, X } = USERS;
const { check, failures } = checker();
const same = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) ?? "undefined");
const table = (name) => {
  const sql = readMigration("20261015091114_job_quotes.sql");
  const start = sql.indexOf(`CREATE TABLE IF NOT EXISTS public.${name} (`);
  return sql.slice(start, sql.indexOf("\n);", start) + 3);
};

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema net; create schema vault;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${P}'),('${A}'),('${B}'),('${C}'),('${X}');
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create view vault.decrypted_secrets as select unnest(array['supabase_url','service_role_key']) name, 'x'::text decrypted_secret;
  create table public.emails (body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $f$ insert into public.emails values (body); select 1::bigint $f$;
  create type public.job_category as enum ('other','handyman','yard','electrical');
  create table public.profiles (user_id uuid primary key, full_name text, avatar_url text, is_seed boolean default false, email_verified boolean default true, ban_status text);
  insert into public.profiles (user_id, full_name) values ('${P}','Sam Smith'),('${A}','Eli Adams'),('${B}','Bea Brown'),('${C}','Cal Cole'),('${X}','Xavier Roe');
  create table public.notification_preferences (user_id uuid primary key, job_matches boolean);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid, read boolean default false, created_at timestamptz default now());
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  create table public.ban_settlement_queue (user_id uuid, review_state text);
  create table public.tiers (user_id uuid, tier int);
  create table public.error_logs (severity text, message text, tags jsonb, context jsonb);
  create table public.jobs (stripe_session_id text, helper_id uuid, id uuid primary key default gen_random_uuid(), customer_id uuid, title text, description text, category public.job_category,
    date_needed date, start_time time, estimated_hours numeric, location text, latitude numeric, longitude numeric, parish text, budget numeric,
    offered_to_helper_id uuid, direct_offer_expires_at timestamptz, zip_code text, tax_kind text, photos text[] default '{}', credential_tier int not null default 0,
    require_photo_proof boolean not null default true, is_seed boolean default false, created_at timestamptz default now(), payment_status text, stripe_payment_intent_id text, status text default 'open');
  create table public.parish_match_alert_queue (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
    job_id uuid not null references public.jobs(id) on delete cascade, notify_at timestamptz not null, created_at timestamptz not null default now(), attempts int not null default 0,
    retry_after timestamptz, constraint parish_match_alert_queue_user_job_unique unique (user_id, job_id));
  create table public.saved_search_alert_queue (id uuid, user_id uuid, job_id uuid, search_name text, matched_search_ids uuid[]);
  create table public.saved_search_item_queue (item_id uuid, attempts int, retry_after timestamptz, queued_at timestamptz);
  create table public.declutter_items (id uuid, is_seed boolean);
  create function public.require_feature(text) returns void language sql as $f$ select $f$;
  create function public.feature_enabled_for_user(text, uuid) returns boolean language sql as $f$ select true $f$;
  create function public.quote_require_member() returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.get_user_credential_tier(uuid) returns integer language sql stable as $f$ select coalesce((select tier from public.tiers where user_id=$1), 0) $f$;
  create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql stable as
    $f$ select exists (select 1 from public.user_blocks where (blocker_id=a and blocked_id=b) or (blocker_id=b and blocked_id=a)) $f$;
  create function public.early_access_visible_at(uuid, timestamptz) returns timestamptz language sql as $f$ select $2 $f$;
  create function public.saved_search_alert_on_hold(uuid, uuid[]) returns boolean language sql as $f$ select false $f$;
  create function public.seed_hidden_in_discovery() returns boolean language sql as $f$ select true $f$;
  create function public.mask_job_location(text) returns text language sql as $f$ select 'Houma, LA' $f$;
  create function public.is_job_labor_taxable(public.job_category, text) returns boolean language sql as $f$ select false $f$;
  create function public.is_safe_media_url(text) returns boolean language sql immutable as $f$ select $1 ~ '^https://' $f$;
  create function public.display_name_for_viewer(text, uuid) returns text language sql as $f$ select $1 $f$;
  create table public.cron_defects (fn text, item text, err text);
  create function public.log_cron_defect(text, text, text, jsonb) returns void language sql as $f$ insert into public.cron_defects values ($1, $2, $3) $f$;
  create function public.job_payment_is_funded(text) returns boolean language sql as $f$ select $1 = 'escrow' $f$;
  ${newestFunctionSql("are_safe_media_urls").sql}
  ${table("job_quote_requests")}
  ${table("job_quotes")}
  ${table("job_quote_offers")}
  alter table public.job_quote_requests add column close_notice_sent_at timestamptz, add column zip_code text, add column tax_kind text;
  alter table public.job_quotes add column reminder_sent_for timestamptz;
`);
await db.exec("set check_function_bodies = off");
for (const f of ["quote_display_status", "quote_notify_to", "quote_insert_job", "quote_request_follows_poster_deletion", "list_open_quote_requests",
  "submit_job_quote", "respond_to_job_quote", "book_accepted_quote", "create_quote_request", "sweep_saved_search_alert_queue",
  "get_quotes_for_request", "get_my_quote_requests", "sweep_quote_alerts", "cancel_quote_request"])
  await db.exec(newestFunctionSql(f, VERSION).sql);
await db.exec(`create trigger trg_quote_request_poster_deleted before update of poster_id on public.job_quote_requests for each row execute function public.quote_request_follows_poster_deletion();`);
if (!OLD) for (let i = 0; i < 3; i++) await db.exec(MIG);

const one = async (sql) => (await db.query(sql)).rows[0];
const call = (uid, sql) => as(db, "authenticated", uid, sql);
const day = (await one(`select ((now() at time zone 'America/Chicago')::date + 5)::text d, ((now() at time zone 'America/Chicago')::date + 7)::text e, ((now() at time zone 'America/Chicago')::date - 1)::text y`));
const photo = (u) => `https://abc.supabase.co/storage/v1/object/public/job-photos/${u}/quotes/p1.jpg`;
const ask = async (title, extra = "") => call(P, `select public.create_quote_request(p_title=>'${title}', p_description=>'Ten chars or more here', p_category=>'yard', p_date_needed=>'${day.d}', p_start_time=>'09:00',
  p_location=>'12 Oak St, Houma, LA 70360', p_zip_code=>'70360'${extra}) as id`);
const sweep = () => db.query(`select public.sweep_saved_search_alert_queue()`);
const told = async (who, id) => (await one(`select count(*)::int n from notifications where user_id='${who}' and type='job_match' and link='/quotes/send/${id}'`)).n;

// ── JOBS-17 ──────────────────────────────────────────────────────────────────
await db.exec(`insert into notification_preferences values ('${B}', false); insert into user_blocks values ('${C}', '${P}')`);
const first = (await ask("Rake the yard")).rows?.[0]?.id;
same("asking tells nobody inside the write", (await one(`select count(*)::int n from notifications`)).n, 0);
await sweep();
same("JOBS-17 a Helpr hears about the request", await told(A, first), 1);
same("one with Job Matches off does not", await told(B, first), 0);
same("nor one the poster is blocked with", await told(C, first), 0);
same("nor the poster", await told(P, first), 0);
same("in the new-job words", await one(`select title t, message m from notifications where user_id='${A}' and type='job_match'`), { t: "New job posted", m: '"Rake the yard" was just posted in Houma. Send your price.' });
same("with the new-job email", (await one(`select count(*)::int n from emails where body->>'type'='job_match' and body->>'user_id'='${A}'`)).n, 1);
await sweep();
same("once", await told(A, first), 1);
await db.exec(`insert into notifications (user_id, title, type, link) select '${A}', 'x', 'job_match', '/home?job=' || g from generate_series(1, 9) g`);
const second = (await ask("Paint the fence")).rows?.[0]?.id;
await sweep();
same("the 11th new-job notice in an hour waits", [await told(A, second), await told(X, second)], [0, 1]);
if (!OLD) {
  same("still queued, for when a slot opens", (await one(`select count(*)::int n from parish_match_alert_queue where user_id='${A}' and retry_after > now()`)).n, 1);
  await db.exec(`update notifications set created_at = now() - interval '61 minutes' where user_id='${A}'; update parish_match_alert_queue set retry_after = now()`);
  await sweep();
  same("and then sent", await told(A, second), 1);
  await db.exec(`update job_quote_requests set status='cancelled' where id='${second}'; insert into parish_match_alert_queue (user_id, quote_request_id, notify_at) values ('${B}', '${second}', now())`);
  await sweep();
  same("a cancelled request is dropped unsent", [await told(B, second), (await one(`select count(*)::int n from parish_match_alert_queue`)).n], [0, 0]);
}
if (!OLD) {
  // Asking is free: cancelling and asking again must not alert everybody all day.
  await db.exec(`update notifications set created_at = now() - interval '61 minutes'; delete from job_quote_requests where title not in ('Rake the yard','Paint the fence')`);
  const reached = async (id) => (await one(`select count(*)::int n from notifications where type='job_match' and link='/quotes/send/${id}'`)).n;
  const thirdAsk = (await ask("Third one today")).rows?.[0]?.id;
  await sweep();
  same("the third request in a day is announced", (await reached(thirdAsk)) > 0, true);
  for (const id of [first, second, thirdAsk]) await call(P, `select public.cancel_quote_request('${id}')`);
  const again = (await ask("Rake the yard")).rows?.[0]?.id;
  same("cancelling them all and asking again queues nothing", [!!again, (await one(`select count(*)::int n from parish_match_alert_queue where quote_request_id='${again}'`)).n], [true, 0]);
  await sweep();
  same("so nobody is told about it", await reached(again), 0);
  same("and Helprs still see it in Jobs", ((await call(A, `select id from public.list_open_quote_requests()`)).rows ?? []).some((r) => r.id === again), true);
  await db.exec(`update job_quote_requests set created_at = now() - interval '25 hours' where poster_id='${P}'`);
  const tomorrow = (await ask("Rake the yard")).rows?.[0]?.id;
  await sweep();
  same("a day later a new one is announced again", (await reached(tomorrow)) > 0, true);
  await db.exec(`update job_quote_requests set status='cancelled', created_at = now() - interval '25 hours'`);
}
// ── JOBS-18 ──────────────────────────────────────────────────────────────────
await db.exec(`insert into tiers values ('${X}', 2); delete from notification_preferences`);
const lic = await ask("Wire a light", OLD ? "" : `, p_photos=>array['${photo(P)}'], p_credential_tier=>2, p_require_photo_proof=>false`);
const licId = lic.rows?.[0]?.id;
await sweep();
same("JOBS-18 only a licensed Helpr is told", [await told(X, licId), await told(B, licId)], [1, 0]);
const list = async (who) => ((await call(who, `select * from public.list_open_quote_requests()`)).rows ?? []).find((r) => r.id === licId);
same("JOBS-18 the licensed Helpr sees the photo", (await list(X))?.photos, [photo(P)]);
same("JOBS-18 an unlicensed one does not see the request", await list(B), undefined);
const send = (who, id, extra = "") => call(who, `select public.submit_job_quote('${id}', 12000, 'I will do it', 'Works for me'${extra}) as id`);
same("JOBS-18 an unlicensed quote is refused", (await send(B, licId)).err, "license_required");
if (!OLD) same("somebody else's photo is refused", (await ask("Stolen photo", `, p_photos=>array['${photo(A)}']`)).err, "invalid_photo");
if (!OLD) same("and so is one from another site", (await ask("Far photo", `, p_photos=>array['https://evil.example/storage/v1/object/public/job-photos/${P}/quotes/p1.jpg']`)).err, "invalid_photo");
const q1 = (await send(X, licId)).rows?.[0]?.id;
await call(P, `select public.respond_to_job_quote(nullif('${q1 ?? ""}','')::uuid, 'accept')`);
const j1 = (await call(P, `select public.book_accepted_quote('${licId}') as id`)).rows?.[0]?.id;
same("JOBS-18 the booked job keeps the photo, the license and the photo choice", await one(`select photos p, credential_tier c, require_photo_proof r from jobs where id=nullif('${j1 ?? ""}','')::uuid`), { p: [photo(P)], c: 2, r: false });
same("a plain yes books the poster's own day", await one(`select date_needed::text d, start_time::text t from jobs where id=nullif('${j1 ?? ""}','')::uuid`), { d: day.d, t: "09:00:00" });
// ── JOBS-19 ──────────────────────────────────────────────────────────────────
const third = (await ask("Haul the brush")).rows?.[0]?.id;
const q2r = await send(A, third, OLD ? "" : `, '{}', '${day.e}', '13:00'`);
const q2 = q2r.rows?.[0]?.id;
if (!OLD) same("the poster reads the Helpr's day", /at 1:00 PM$/.test((await one(`select available_note n from job_quotes where id='${q2}'`)).n), true);
await call(P, `select public.respond_to_job_quote(nullif('${q2 ?? ""}','')::uuid, 'accept')`);
const j2 = (await call(P, `select public.book_accepted_quote('${third}') as id`)).rows?.[0]?.id;
same("JOBS-19 the booking is for the agreed day and time", await one(`select date_needed::text d, start_time::text t from jobs where id=nullif('${j2 ?? ""}','')::uuid`), { d: day.e, t: "13:00:00" });
// The poster is told the exact day a quote books, and a quote is only "too soon" on its own day.
{
  await db.exec(`update job_quote_requests set created_at = now() - interval '25 hours'`);
  const req = (await ask("Trim the hedge")).rows?.[0]?.id;
  await send(A, req, OLD ? "" : `, '{}', '${day.e}', '13:00'`);
  await send(X, req);
  const cards = (await call(P, `select quoter_id q, available_date::text d, available_start_time::text t, available_note n from public.get_quotes_for_request('${req}')`)).rows ?? [];
  same("the poster's page gets the day a quote offers", cards.find((c) => c.q === A) && [cards.find((c) => c.q === A).d, cards.find((c) => c.q === A).t], [day.e, "13:00:00"]);
  same("and that a words-only quote names none", cards.find((c) => c.q === X) && [cards.find((c) => c.q === X).d, cards.find((c) => c.q === X).n], [null, "Works for me"]);
  same("the request says its time", (await call(P, `select start_time::text t from public.get_my_quote_requests() where id='${req}'`)).rows?.[0]?.t, "09:00:00");
  // The request's own start is an hour away; Eli's day is next week.
  const soon = async (id) => db.exec(`update job_quote_requests set quotes_close_at = now() - interval '1 minute', close_notice_sent_at = null,
    date_needed = ((now() + interval '1 hour') at time zone 'America/Chicago')::date, start_time = ((now() + interval '1 hour') at time zone 'America/Chicago')::time where id='${id}'`);
  const alerts = () => db.query(`select public.sweep_quote_alerts()`);
  const closed = async (id) => (await one(`select message m from notifications where title='Quotes are closed' and link like '%${id}%' order by created_at desc limit 1`))?.m;
  const remindedAbout = async (who) => (await one(`select count(*)::int n from notifications where title='A quote is waiting on you' and link like '%request=${req}%user=${who}%'`)).n;
  await db.exec(`update job_quotes set respond_until = now() + interval '3 hours' where request_id='${req}'`);
  await soon(req);
  await alerts();
  same("JOBS-19 the reminder for a quote on a later day is sent", await remindedAbout(A), 1);
  same("and not for one on the day that is too soon", await remindedAbout(X), 0);
  same("JOBS-19 the closing notice says the later one can still be booked", await closed(req), '2 quotes came in for "Trim the hedge", and 1 can still be booked. Accept it or counter it.');
  const [qa] = (await db.query(`select id from job_quotes where request_id='${req}' and quoter_id='${A}'`)).rows;
  await db.exec(`update job_quotes set last_offer_side='poster' where id='${qa.id}'`);
  await soon(req);
  await alerts();
  same("one waiting on the Helpr is said so, never too soon", await closed(req), '2 quotes came in for "Trim the hedge". A Helpr still has your counter-offer to answer.');
  await db.exec(`update job_quotes set last_offer_side='quoter' where id='${qa.id}'`);
  same("and it really can be accepted", (await call(P, `select public.respond_to_job_quote('${qa.id}', 'accept')`)).err, undefined);
  const dead = (await ask("Mow the lot")).rows?.[0]?.id;
  await send(X, dead);
  await soon(dead);
  await alerts();
  same("with only same-day quotes it is still too soon", await closed(dead), '1 quote came in for "Mow the lot", but the job starts too soon to agree on one now.');
  same("no notice failed", (await db.query(`select * from cron_defects`)).rows, []);
}
if (!OLD) {
  const fourth = (await ask("Sweep the porch")).rows?.[0]?.id;
  same("a day already gone is refused", (await send(A, fourth, `, '{}', '${day.y}', '13:00'`)).err, "suggestion_date_invalid");
  same("the poster's own time as another time is refused", (await send(A, fourth, `, '{}', '${day.d}', '09:00'`)).err, "suggestion_same_as_job");
  same("the Helpr's own list says the time", (await call(A, `select start_time::text t from public.get_my_job_quotes() where job_id='${j2}'`)).rows?.[0]?.t, "13:00:00");
  await db.exec(`update job_quote_requests set photos=array['${photo(P)}'], poster_id=null where id='${fourth}'`);
  same("the poster's photos leave with the account", (await one(`select photos p from job_quote_requests where id='${fourth}'`)).p, []);
  same("one function of each name", (await db.query(`select proname, count(*)::int n from pg_proc where proname in ('create_quote_request','submit_job_quote','list_open_quote_requests','get_my_job_quotes','get_quotes_for_request','get_my_quote_requests') group by 1 having count(*) > 1`)).rows, []);
  same("members cannot send alerts themselves", await one(`select has_function_privilege('authenticated','public.deliver_quote_request_alert(uuid,uuid)','execute') a, has_function_privilege('authenticated','public.quote_request_announceable_to(public.job_quote_requests,uuid)','execute') b,
    has_function_privilege('anon','public.submit_job_quote(uuid,integer,text,text,text[],date,time)','execute') c`), { a: false, b: false, c: false });
  same("a NULL request or member is never announceable", await one(`select public.quote_request_announceable_to(null, '${A}') a, public.quote_request_announceable_to(r, null) b from job_quote_requests r limit 1`), { a: false, b: false });
  same("no alert failed", (await db.query(`select message from error_logs`)).rows, []);
}
console.log(failures() ? `${failures()} FAILED` : "ALL PASS");
process.exit(failures() ? 1 : 0);

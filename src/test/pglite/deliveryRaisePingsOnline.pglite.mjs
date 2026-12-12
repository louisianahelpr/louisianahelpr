#!/usr/bin/env node
/**
 * PGlite proof for 20261210202012_delivery_raise_pings_online_helprs (FTU-1279, fix queue 12-3 Q4-23): a paid
 * "Raise the pay" now pings online Helprs in range, skipping anyone offered that delivery in the last hour.
 *
 *   node src/test/pglite/deliveryRaisePingsOnline.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/deliveryRaisePingsOnline.pglite.mjs    # before: must FAIL
 *   MUTANT=<name> node src/test/pglite/deliveryRaisePingsOnline.pglite.mjs         # a planted defect: must FAIL
 *
 * World: helpr_tasks with the columns the trigger reads (raised_cents included), profiles, notifications
 * (declutter_ref, created_at), helpr_delivery_online from 20261027203030 itself, the REAL helpr_task_distance_m,
 * helpr_payout_round_down_cents and declutter_notice_ref (newest definitions). Stubbed, and said so: declutter_notify
 * (an insert that stores declutter.notice_ref like declutter_notify_strict, then clears it, as declutter_notify does),
 * and every "could this Helpr take it" check as always-yes (helprGoOnline.pglite.mjs proves each refusal; this
 * migration restates them verbatim, pinned by src/test/helprGoOnline.test.ts).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261210202012_delivery_raise_pings_online_helprs.sql";
const BASE = "20261027203030_helpr_go_online_for_deliveries.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
// FTU-1283 (Q5-141): the notice link names the delivery. LINK_MIGRATION=skip is the red run for that one finding.
const LINK_MIG = "20261212010000_q5_141_delivery_notice_names_the_task.sql";
const SKIP_LINK = SKIP || process.env.LINK_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";

function newest(name, before = THIS) {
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
  // The raise pings again everyone who was just offered the delivery.
  window: ["       AND NOT (v_raise AND EXISTS (SELECT 1 FROM public.notifications n\n                                     WHERE n.user_id = h.user_id AND n.declutter_ref = NEW.id\n                                       AND n.created_at > now() - interval '1 hour'))\n", ""],
  // The offers no longer name the delivery, so the raise cannot tell who already heard.
  ref: ["      PERFORM public.declutter_notice_ref(NEW.id);\n", ""],
  // The raise reuses the buyer's money-receipt title.
  title: ["THEN 'Delivery near you pays more' ELSE", "THEN 'Delivery pay raised' ELSE"],
  // The trigger fires on any change of raised_cents, a refund-style decrease included.
  down: ["  IF v_raise AND NEW.raised_cents <= OLD.raised_cents THEN\n    RETURN NEW;\n  END IF;\n", ""],
  // A failing notice blocks the raise (both the per-Helpr and the outer handler are gone).
  swallow: ["    EXCEPTION WHEN OTHERS THEN\n      RAISE WARNING 'helpr_task_offer_online: offer of task % to % not sent: %', NEW.id, o.user_id, SQLERRM;\n    END;\n  END LOOP;\n  EXCEPTION WHEN OTHERS THEN\n    RAISE WARNING 'helpr_task_offer_online: offers for task % not sent: %', NEW.id, SQLERRM;\n  END;",
            "    END;\n  END LOOP;\n  END;"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
  if (MUTANT === "down") mig = mig.replace("FOR EACH ROW WHEN (NEW.raised_cents > OLD.raised_cents) EXECUTE", "FOR EACH ROW EXECUTE");
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const EARLY = U(1), OLDOFFER = U(2), LATE = U(3), FAR = U(4), OFFLINE = U(5), SELLER = U(11), BUYER = U(12);
const TASK = "aaaaaaaa-0000-0000-0000-000000000001";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.profiles (user_id uuid primary key, latitude double precision, longitude double precision,
    ban_status text default 'active', under_13_blocked_at timestamptz);
  create table public.notifications (id bigint generated always as identity, user_id uuid, type text, title text,
    declutter_ref uuid, message text, link text, created_at timestamptz not null default now());
  create table public.helpr_tasks (
    id uuid primary key, source_kind text not null default 'declutter_delivery', source_id uuid not null,
    status text not null, size text not null default 'small', title text not null,
    pickup_area text not null, dropoff_area text not null,
    pickup_address text not null, pickup_lat numeric not null, pickup_lng numeric not null,
    dropoff_address text not null, dropoff_lat numeric not null, dropoff_lng numeric not null,
    trip_miles integer not null default 7, pay_cents integer not null default 2500, fee_cents integer not null default 195,
    raised_cents integer not null default 0,
    customer_id uuid, pickup_contact_id uuid, helpr_id uuid, pickup_slot_start timestamptz,
    open_until timestamptz not null default now() + interval '2 days', latest_pickup_at timestamptz not null default now() + interval '5 days');
  create function public.feature_enabled_for_user(p_key text, p_user_id uuid) returns boolean language sql stable as $f$ select true $f$;
  create function public.helpr_task_source_require_feature(p_kind text) returns void language sql as $f$ select $f$;
  create function public.member_under_18(p uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_active_strike_count(p uuid) returns int language sql stable as $f$ select 0 $f$;
  create function public.helper_accept_missing(p uuid) returns text[] language sql stable as $f$ select '{}'::text[] $f$;
  create function public.helpr_task_assert_helpr() returns uuid language sql as $f$ select auth.uid() $f$;
  create function public.helpr_task_vehicle_fits(p_user uuid, p_size text) returns boolean language sql stable as $f$ select true $f$;
  create function public.are_users_blocked(p1 uuid, p2 uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.helpr_task_same_stripe_mode(p_a uuid, p_b uuid) returns boolean language sql stable as $f$ select true $f$;
  -- Stub (see header): stores the ref the way declutter_notify_strict does and clears it, as declutter_notify does.
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language plpgsql as $f$
  begin
    insert into public.notifications (user_id, type, title, declutter_ref, message, link)
    values (p_user, p_type, p_title, nullif(current_setting('declutter.notice_ref', true), '')::uuid, p_message, p_link);
    perform set_config('declutter.notice_ref', '', true);
  end $f$;
`);
for (const fn of ["helpr_task_distance_m", "helpr_payout_round_down_cents", "declutter_notice_ref"]) await db.exec(newest(fn));
await db.exec(readFileSync(MIG_DIR + BASE, "utf8"));
// Before: the newest offer trigger function as it stood (20261203210000), no raise trigger.
await db.exec(newest("helpr_task_offer_online"));
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(mig); // replay-safe: applied three times
if (!SKIP_LINK) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG_DIR + LINK_MIG, "utf8"));

const users = [EARLY, OLDOFFER, LATE, FAR, OFFLINE, SELLER, BUYER];
await db.exec(`insert into auth.users values ${users.map((u) => `('${u}')`).join(",")}`);
await db.exec(`insert into public.profiles (user_id) values ${users.map((u) => `('${u}')`).join(",")}`);
const online = (u, lat, lng, until = "now() + interval '3 hours'") =>
  db.exec(`insert into public.helpr_delivery_online (user_id, online_until, near_lat, near_lng, radius_miles)
    values ('${u}', ${until}, ${lat}, ${lng}, 15) on conflict (user_id) do update set online_until = excluded.online_until,
    near_lat = excluded.near_lat, near_lng = excluded.near_lng`);
await online(EARLY, 30.45, -91.15);
await online(OLDOFFER, 30.45, -91.15);
await online(FAR, 32.5, -93.75);

// The delivery is created: EARLY and OLDOFFER get the first offer.
await db.query(`insert into public.helpr_tasks (id, source_id, status, title, pickup_area, dropoff_area, pickup_address, pickup_lat, pickup_lng,
    dropoff_address, dropoff_lat, dropoff_lng, customer_id, pickup_contact_id)
  values ($1, 'bbbbbbbb-0000-0000-0000-000000000001', 'open', 'Oak dresser', 'Mid City', 'Shenandoah',
    '1450 Government St', 30.452211, -91.148877, '22 Buyer Ln', 30.401111, -91.051111, $2, $3)`, [TASK, BUYER, SELLER]);
const first = (await db.query(`select user_id::text as u, title, link from public.notifications`)).rows;
check(first.length === 2 && first.every((n) => n.title === "New delivery near you"), `[before raise] the new delivery is offered as before (${first.length})`);
check(first.every((n) => n.link === `/declutter?view=deliver&task=${TASK}`), `FTU-1283 [offer] the new-delivery notice links the delivery itself (${first[0]?.link})`);
// OLDOFFER heard about it 2 hours ago; LATE went online after it was created; OFFLINE was online and timed out.
await db.exec(`update public.notifications set created_at = now() - interval '2 hours' where user_id = '${OLDOFFER}'`);
await online(LATE, 30.46, -91.14);
await online(OFFLINE, 30.45, -91.15, "now() - interval '1 minute'");

// The paid raise (declutter_delivery_raise_paid's UPDATE: pay and raised_cents up by the raise).
const raise = (cents, where = "status = 'open'") =>
  db.query(`update public.helpr_tasks set pay_cents = pay_cents + $2, raised_cents = raised_cents + $2 where id = $1 and ${where}`, [TASK, cents]);
const pings = async () => (await db.query(`select user_id::text as u, type, title, message, link, declutter_ref::text as ref
  from public.notifications where title <> 'New delivery near you' order by id`)).rows;
await raise(500);
let got = await pings();
const who = new Set(got.map((n) => n.u));
check(who.has(LATE), "[raise] an online Helpr in range who was never offered it hears about the raise");
check(who.has(OLDOFFER), "[raise] a Helpr offered it more than an hour ago hears about the raise");
check(!who.has(EARLY), "[raise] a Helpr offered it in the last hour is not pinged again");
check(!who.has(FAR) && !who.has(OFFLINE), "[raise] never to a Helpr out of range or offline");
const m = got.find((n) => n.u === LATE);
check(m?.title === "Delivery near you pays more" && m?.message === "$28 for a 7-mile trip · pickup in Mid City" && m?.type === "job_match"
  && m?.link === `/declutter?view=deliver&task=${TASK}`, `[raise] "Delivery near you pays more" with the new take-home pay (${m?.title} / ${m?.message})`);
check(m?.ref === TASK, "[raise] the notice names the delivery (declutter_ref), so a second raise can tell who heard");
check(!got.some((n) => /Government|Buyer Ln|30\.4|91\.1/.test(`${n.title} ${n.message} ${n.link}`)), "[leak] no address and no point in the raise notice");

// A second raise within the hour pings nobody twice.
await raise(300);
got = await pings();
check(got.length === 2, `[raise] a second raise within the hour pings nobody again (${got.length} raise notices)`);

// Not a raise: another column changes, or raised_cents goes down. Nothing.
await db.query(`update public.helpr_tasks set title = 'Oak dresser, 4 drawers' where id = $1`, [TASK]);
await db.exec(`update public.notifications set created_at = now() - interval '2 hours'`);
await db.query(`update public.helpr_tasks set raised_cents = raised_cents - 300, pay_cents = pay_cents - 300 where id = $1`, [TASK]);
check((await pings()).length === 2, "[raise] an update that is not a raise (another column, or raised_cents down) pings nobody");

// A raise on a delivery that is no longer open pings nobody.
await db.query(`update public.helpr_tasks set status = 'accepted', helpr_id = $2 where id = $1`, [TASK, FAR]);
await raise(200, "true");
check((await pings()).length === 2, "[raise] a raise on a delivery that is no longer open pings nobody");

// A failing notice never blocks the raise itself.
await db.query(`update public.helpr_tasks set status = 'open', helpr_id = null where id = $1`, [TASK]);
await db.exec(`alter table public.notifications add constraint no_more check (false) not valid`);
let ok = true;
try { await raise(100); } catch (e) { ok = false; console.log(String(e.message)); }
const after = (await db.query(`select raised_cents from public.helpr_tasks where id = $1`, [TASK])).rows[0].raised_cents;
check(ok && after === 800, `[safety] the raise is saved even when its notices cannot be sent (raised_cents ${after})`);

const acl = (await db.query(`select coalesce(proacl::text, '') as a from pg_proc where proname = 'helpr_task_offer_online'`)).rows[0].a;
check(!/authenticated=X|anon=X|(^|[{,])=X/.test(acl), `[grants] the trigger function is not callable by members (${acl})`);

const tag = SKIP ? " (NEW_MIGRATION=skip: expected FAIL)" : MUTANT ? ` (MUTANT=${MUTANT}: expected FAIL)` : " (3x replay)";
console.log(failures === 0 ? `\nALL PASS${tag}` : `\n${failures} FAIL${tag}`);
process.exit(failures === 0 ? 0 : 1);
